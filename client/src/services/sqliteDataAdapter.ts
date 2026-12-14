import type { Database } from 'sql.js';
import {
    getOrCreateSqliteDb,
    persistActiveSqliteDb,
    appendAuditEntry
} from './sqliteEngine';
import { uploadSqliteToGoogleDrive } from './googleDriveSync';

export const LOCAL_SQLITE_USER_ID = 'local-sqlite-user';
export const LOCAL_SESSION_FLAG_KEY = 'somma_local_session_active_v1';

let activeDriveAccessToken: string | null = null;
let driveAutoSyncTimer: ReturnType<typeof setTimeout> | null = null;

export const setActiveDriveAccessToken = (token: string | null) => {
    activeDriveAccessToken = token;
};

const scheduleDriveAutoSync = (bytes: Uint8Array) => {
    try {
        if (localStorage.getItem('somma_storage_mode_v1') !== 'gdrive') return;
        if (!activeDriveAccessToken) return;
        if (driveAutoSyncTimer) clearTimeout(driveAutoSyncTimer);
        const tokenSnapshot = activeDriveAccessToken;
        const folderId = localStorage.getItem('somma_gdrive_couple_folder_v1') || undefined;
        driveAutoSyncTimer = setTimeout(() => {
            uploadSqliteToGoogleDrive(tokenSnapshot, bytes, {
                filename: 'somma-vault.sqlite',
                folderId: folderId || undefined
            })
                .then(() => {
                    try {
                        localStorage.setItem('somma_last_backup_at_v1', new Date().toISOString());
                    } catch {
                        // ignora
                    }
                })
                .catch((err) => {
                    console.warn('[GoogleDriveAutoSync] Falha ao sincronizar:', err);
                });
        }, 1800);
    } catch {
        // ignora
    }
};

const persistAndMaybeSync = async () => {
    const bytes = await persistActiveSqliteDb();
    scheduleDriveAutoSync(bytes);
    return bytes;
};

type ActiveAuthUser = {
    id: string;
    email?: string;
    phone?: string;
    user_metadata?: Record<string, any>;
};

let authUserResolver: (() => Promise<ActiveAuthUser | null>) | null = null;

export const setActiveAuthUserResolver = (resolver: () => Promise<ActiveAuthUser | null>) => {
    authUserResolver = resolver;
};

const resolveActiveUser = async (): Promise<ActiveAuthUser> => {
    if (authUserResolver) {
        try {
            const realUser = await authUserResolver();
            if (realUser?.id) return realUser;
        } catch {
            // fallback abaixo
        }
    }
    return {
        id: LOCAL_SQLITE_USER_ID,
        email: '',
        phone: '',
        user_metadata: {}
    };
};

let syncedProfileUserId: string | null = null;

const execRows = (db: Database, sql: string, params: any[] = []): any[] => {
    const stmt = db.prepare(sql);
    try {
        if (params.length > 0) stmt.bind(params);
        const rows: any[] = [];
        while (stmt.step()) {
            rows.push(stmt.getAsObject());
        }
        return rows;
    } finally {
        stmt.free();
    }
};

const ensureLocalProfile = async (db: Database): Promise<ActiveAuthUser> => {
    const user = await resolveActiveUser();
    if (syncedProfileUserId === user.id) return user;
    syncedProfileUserId = user.id;

    let changed = false;

    // Remove dados fictícios de versões anteriores caso ainda existam sem vínculo com lançamentos reais
    if (user.id !== LOCAL_SQLITE_USER_ID) {
        const legacyProfile = execRows(
            db,
            `SELECT id_profile FROM usr_profile WHERE id_profile = ? AND first_name = 'Modo' AND last_name = 'Privado'`,
            [LOCAL_SQLITE_USER_ID]
        );
        if (legacyProfile.length > 0) {
            db.run(`DELETE FROM usr_profile WHERE id_profile = ?`, [LOCAL_SQLITE_USER_ID]);
            changed = true;
        }

        const legacyPayments = execRows(
            db,
            `SELECT id_payment FROM usr_payment WHERE user_id = ? AND ((nickname = 'Pix' AND bank_name = 'Conta Principal') OR (nickname = 'Cartão Principal' AND bank_name = 'Nubank'))`,
            [LOCAL_SQLITE_USER_ID]
        );
        for (const p of legacyPayments) {
            const used = execRows(db, `SELECT idPurchase FROM fin_purchase WHERE payment_id = ? LIMIT 1`, [p.id_payment]);
            if (used.length === 0) {
                db.run(`DELETE FROM usr_payment WHERE id_payment = ?`, [p.id_payment]);
                changed = true;
            }
        }

        const legacyCats = execRows(db, `SELECT idCategory FROM fin_category WHERE user_id = ?`, [LOCAL_SQLITE_USER_ID]);
        for (const c of legacyCats) {
            const usedP = execRows(db, `SELECT idPurchase FROM fin_purchase WHERE categoryId = ? LIMIT 1`, [c.idCategory]);
            const usedI = execRows(db, `SELECT idIncome FROM fin_income WHERE categoryId = ? LIMIT 1`, [c.idCategory]);
            if (usedP.length === 0 && usedI.length === 0) {
                db.run(`DELETE FROM fin_category WHERE idCategory = ?`, [c.idCategory]);
                changed = true;
            }
        }
    }

    // Garante apenas o perfil real do usuário autenticado (sem criar cartões ou categorias fictícias)
    const prof = execRows(db, 'SELECT id_profile FROM usr_profile WHERE id_profile = ? LIMIT 1', [user.id]);
    if (prof.length === 0) {
        const meta = user.user_metadata || {};
        const firstName = String(meta.first_name || (user.email ? user.email.split('@')[0] : '') || 'Usuário').trim();
        const lastName = String(meta.last_name || '').trim();
        db.run(
            `INSERT INTO usr_profile (id_profile, first_name, last_name) VALUES (?, ?, ?)`,
            [user.id, firstName, lastName]
        );
        changed = true;
    }

    if (changed) {
        await persistActiveSqliteDb();
    }
    return user;
};

const normalizeSqlValue = (v: any): any => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
};

const getNestedValue = (obj: any, path: string): any => {
    const parts = path.split('.');
    let cur = obj;
    for (const p of parts) {
        if (cur == null) return undefined;
        cur = cur[p];
    }
    return cur;
};

const compareIsoOrVal = (a: any, b: any): number => {
    if (a == null && b == null) return 0;
    if (a == null) return -1;
    if (b == null) return 1;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    const sa = String(a);
    const sb = String(b);
    // Compara datas ISO (YYYY-MM-DD...) de forma consistente
    if (/^\d{4}-\d{2}-\d{2}/.test(sa) && /^\d{4}-\d{2}-\d{2}/.test(sb)) {
        return sa.slice(0, 10).localeCompare(sb.slice(0, 10));
    }
    return sa.localeCompare(sb);
};

const hydrateRow = (db: Database, table: string, row: any, selectStr: string): any => {
    const out: any = { ...row };
    // Converte flags inteiras SQLite (0/1) de volta para boolean
    if (table === 'fin_installment' && out.paid !== undefined) out.paid = Boolean(out.paid);
    if (table === 'fin_piggybank' && out.composes_balance !== undefined) out.composes_balance = Boolean(out.composes_balance);
    if (table === 'opt_subscription' && out.active !== undefined) out.active = Boolean(out.active);

    if (table === 'fin_income' && selectStr.includes('fin_category')) {
        if (out.categoryId) {
            const cat = execRows(db, 'SELECT idCategory, description, color, type FROM fin_category WHERE idCategory = ?', [out.categoryId])[0] || null;
            out.fin_category = cat;
        } else {
            out.fin_category = null;
        }
    }

    if (table === 'fin_installment' && selectStr.includes('fin_purchase')) {
        const purchase = execRows(db, 'SELECT * FROM fin_purchase WHERE idPurchase = ?', [out.purchaseId])[0] || null;
        if (purchase) {
            if (selectStr.includes('fin_category')) {
                purchase.fin_category = purchase.categoryId
                    ? (execRows(db, 'SELECT idCategory, description, color, type FROM fin_category WHERE idCategory = ?', [purchase.categoryId])[0] || null)
                    : null;
            }
            if (selectStr.includes('usr_payment')) {
                purchase.usr_payment = purchase.payment_id
                    ? (execRows(db, 'SELECT * FROM usr_payment WHERE id_payment = ?', [purchase.payment_id])[0] || null)
                    : null;
            }
        }
        out.fin_purchase = purchase;
    }

    return out;
};

type FilterOp =
    | { kind: 'eq' | 'neq' | 'gte' | 'lte' | 'lt' | 'gt'; col: string; val: any }
    | { kind: 'in'; col: string; vals: any[] };

const TABLE_PK: Record<string, string> = {
    usr_profile: 'id_profile',
    usr_payment: 'id_payment',
    fin_category: 'idCategory',
    fin_piggybank: 'id_piggybank',
    fin_income: 'idIncome',
    fin_purchase: 'idPurchase',
    fin_installment: 'idInstallment',
    fin_yield: 'id',
    opt_subscription: 'idSubscription',
    usr_goal: 'id_goal'
};

const KNOWN_COLUMNS: Record<string, Set<string>> = {
    usr_profile: new Set(['id_profile', 'first_name', 'last_name', 'avatar_url', 'updated_at']),
    usr_payment: new Set(['id_payment', 'user_id', 'nickname', 'bank_name', 'method_type', 'closing_day', 'due_day', 'created_at']),
    fin_category: new Set(['idCategory', 'user_id', 'description', 'type', 'color', 'created_at']),
    fin_piggybank: new Set(['id_piggybank', 'user_id', 'title', 'target_amount', 'current_amount', 'composes_balance', 'created_at']),
    fin_income: new Set(['idIncome', 'user_id', 'title', 'value', 'categoryId', 'piggybank_id', 'date', 'created_at']),
    fin_purchase: new Set(['idPurchase', 'user_id', 'title', 'value', 'categoryId', 'payment_id', 'total_installments', 'date', 'created_at']),
    fin_installment: new Set(['idInstallment', 'purchaseId', 'installmentNumber', 'value', 'dueDate', 'paid']),
    fin_yield: new Set(['id', 'user_id', 'piggybank_id', 'reference_date', 'previous_balance', 'new_balance', 'gross_yield', 'net_yield', 'effective_tax_rate', 'cdi_rate_pct', 'source', 'created_at']),
    opt_subscription: new Set(['idSubscription', 'user_id', 'plan_name', 'monthly_price', 'category', 'cycle', 'billing_day', 'card_nickname', 'color', 'active', 'created_at']),
    usr_goal: new Set(['id_goal', 'user_id', 'description', 'target_amount', 'deadline', 'status', 'created_at'])
};

class SqliteQueryBuilder {
    private table: string;
    private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    private selectStr = '*';
    private payload: any = null;
    private filters: FilterOp[] = [];
    private orderSpec: { col: string; ascending: boolean } | null = null;
    private limitVal: number | null = null;
    private expectSingle = false;

    constructor(table: string) {
        this.table = table;
    }

    select(columns = '*') {
        this.selectStr = columns;
        return this;
    }

    insert(rows: any) {
        this.op = 'insert';
        this.payload = Array.isArray(rows) ? rows : [rows];
        return this;
    }

    update(values: any) {
        this.op = 'update';
        this.payload = values;
        return this;
    }

    delete() {
        this.op = 'delete';
        return this;
    }

    eq(col: string, val: any) {
        this.filters.push({ kind: 'eq', col, val });
        return this;
    }

    neq(col: string, val: any) {
        this.filters.push({ kind: 'neq', col, val });
        return this;
    }

    gte(col: string, val: any) {
        this.filters.push({ kind: 'gte', col, val });
        return this;
    }

    lte(col: string, val: any) {
        this.filters.push({ kind: 'lte', col, val });
        return this;
    }

    lt(col: string, val: any) {
        this.filters.push({ kind: 'lt', col, val });
        return this;
    }

    gt(col: string, val: any) {
        this.filters.push({ kind: 'gt', col, val });
        return this;
    }

    in(col: string, vals: any[]) {
        this.filters.push({ kind: 'in', col, vals });
        return this;
    }

    or(_expr: string) {
        return this;
    }

    order(col: string, opts?: { ascending?: boolean }) {
        this.orderSpec = { col, ascending: opts?.ascending !== false };
        return this;
    }

    limit(n: number) {
        this.limitVal = n;
        return this;
    }

    single() {
        this.expectSingle = true;
        return this;
    }

    maybeSingle() {
        this.expectSingle = true;
        return this;
    }

    private matchesFilters(row: any): boolean {
        for (const f of this.filters) {
            const actual = getNestedValue(row, f.col);
            if (f.kind === 'eq') {
                if (String(actual ?? '') !== String(f.val ?? '')) return false;
            } else if (f.kind === 'neq') {
                if (String(actual ?? '') === String(f.val ?? '')) return false;
            } else if (f.kind === 'in') {
                if (!f.vals.map(String).includes(String(actual ?? ''))) return false;
            } else if (f.kind === 'gte') {
                if (compareIsoOrVal(actual, f.val) < 0) return false;
            } else if (f.kind === 'lte') {
                if (compareIsoOrVal(actual, f.val) > 0) return false;
            } else if (f.kind === 'lt') {
                if (compareIsoOrVal(actual, f.val) >= 0) return false;
            } else if (f.kind === 'gt') {
                if (compareIsoOrVal(actual, f.val) <= 0) return false;
            }
        }
        return true;
    }

    private async execute(): Promise<{ data: any; error: any }> {
        try {
            const db = await getOrCreateSqliteDb();
            const activeUser = await ensureLocalProfile(db);

            const allowedCols = KNOWN_COLUMNS[this.table];
            const pkCol = TABLE_PK[this.table] || 'id';

            // Tabelas auxiliares que não existem no SQLite local (ex: fin_piggybank_transaction)
            if (!allowedCols) {
                return { data: this.expectSingle ? null : [], error: null };
            }

            if (this.op === 'select') {
                const rawRows = execRows(db, `SELECT * FROM ${this.table}`);
                let rows = rawRows
                    .map(r => hydrateRow(db, this.table, r, this.selectStr))
                    .filter(r => this.matchesFilters(r));

                if (this.orderSpec) {
                    const { col, ascending } = this.orderSpec;
                    rows.sort((a, b) => {
                        const cmp = compareIsoOrVal(getNestedValue(a, col), getNestedValue(b, col));
                        return ascending ? cmp : -cmp;
                    });
                }

                if (this.limitVal !== null) {
                    rows = rows.slice(0, this.limitVal);
                }

                return {
                    data: this.expectSingle ? (rows[0] ?? null) : rows,
                    error: null
                };
            }

            if (this.op === 'insert') {
                const inserted: any[] = [];
                for (const rawItem of this.payload || []) {
                    const item: Record<string, any> = { ...rawItem };
                    if (allowedCols.has('user_id') && !item.user_id) {
                        item.user_id = activeUser.id;
                    }
                    if ((this.table === 'fin_piggybank' || this.table === 'fin_yield' || this.table === 'usr_goal') && !item[pkCol]) {
                        item[pkCol] = crypto.randomUUID ? crypto.randomUUID() : `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                    }

                    const cols = Object.keys(item).filter(k => allowedCols.has(k) && item[k] !== undefined);
                    const placeholders = cols.map(() => '?').join(', ');
                    const values = cols.map(k => normalizeSqlValue(item[k]));

                    db.run(`INSERT INTO ${this.table} (${cols.join(', ')}) VALUES (${placeholders})`, values);

                    let savedRow: any = null;
                    if (item[pkCol]) {
                        savedRow = execRows(db, `SELECT * FROM ${this.table} WHERE ${pkCol} = ?`, [item[pkCol]])[0] || item;
                    } else {
                        const idRes = db.exec('SELECT last_insert_rowid()');
                        const lastId = idRes[0]?.values?.[0]?.[0];
                        savedRow = execRows(db, `SELECT * FROM ${this.table} WHERE ${pkCol} = ?`, [lastId])[0] || { ...item, [pkCol]: lastId };
                    }
                    const hydrated = hydrateRow(db, this.table, savedRow, this.selectStr);
                    inserted.push(hydrated);
                    await appendAuditEntry(this.table, String(hydrated[pkCol] ?? ''), 'INSERT', hydrated);
                }
                await persistAndMaybeSync();
                return {
                    data: this.expectSingle ? (inserted[0] ?? null) : inserted,
                    error: null
                };
            }

            if (this.op === 'update') {
                const rawRows = execRows(db, `SELECT * FROM ${this.table}`);
                const targets = rawRows
                    .map(r => hydrateRow(db, this.table, r, '*'))
                    .filter(r => this.matchesFilters(r));

                const cols = Object.keys(this.payload || {}).filter(k => allowedCols.has(k) && k !== pkCol);
                const updated: any[] = [];

                if (cols.length > 0) {
                    const setClause = cols.map(k => `${k} = ?`).join(', ');
                    const values = cols.map(k => normalizeSqlValue(this.payload[k]));

                    for (const row of targets) {
                        const pkVal = row[pkCol];
                        db.run(`UPDATE ${this.table} SET ${setClause} WHERE ${pkCol} = ?`, [...values, pkVal]);
                        const fresh = execRows(db, `SELECT * FROM ${this.table} WHERE ${pkCol} = ?`, [pkVal])[0] || row;
                        const hydrated = hydrateRow(db, this.table, fresh, this.selectStr);
                        updated.push(hydrated);
                        await appendAuditEntry(this.table, String(pkVal), 'UPDATE', this.payload);
                    }
                    await persistAndMaybeSync();
                }

                return {
                    data: this.expectSingle ? (updated[0] ?? null) : updated,
                    error: null
                };
            }

            if (this.op === 'delete') {
                const rawRows = execRows(db, `SELECT * FROM ${this.table}`);
                const targets = rawRows
                    .map(r => hydrateRow(db, this.table, r, '*'))
                    .filter(r => this.matchesFilters(r));

                for (const row of targets) {
                    const pkVal = row[pkCol];
                    db.run(`DELETE FROM ${this.table} WHERE ${pkCol} = ?`, [pkVal]);
                    await appendAuditEntry(this.table, String(pkVal), 'DELETE', row);
                }
                await persistAndMaybeSync();
                return { data: targets, error: null };
            }

            return { data: null, error: null };
        } catch (err: any) {
            console.error(`[SqliteAdapter:${this.table}]`, err);
            return { data: null, error: { message: err?.message || String(err) } };
        }
    }

    then<TResult1 = { data: any; error: any }, TResult2 = never>(
        onfulfilled?: ((value: { data: any; error: any }) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
    ): Promise<TResult1 | TResult2> {
        return this.execute().then(onfulfilled, onrejected);
    }
}

const computeLocalDashboardData = async (params: { p_month: number; p_year: number; p_card_ids?: number[] }) => {
    const db = await getOrCreateSqliteDb();
    await ensureLocalProfile(db);

    const year = Number(params.p_year);
    const month = Number(params.p_month); // 1-12
    const pad = (n: number) => String(n).padStart(2, '0');
    const curPrefix = `${year}-${pad(month)}`;
    const prevDate = new Date(year, month - 2, 1);
    const prevPrefix = `${prevDate.getFullYear()}-${pad(prevDate.getMonth() + 1)}`;

    const allInst = execRows(db, 'SELECT * FROM fin_installment').map(r =>
        hydrateRow(db, 'fin_installment', r, 'fin_purchase(fin_category, usr_payment)')
    );

    const filterCard = (row: any) => {
        if (!params.p_card_ids || params.p_card_ids.length === 0) return true;
        return params.p_card_ids.map(String).includes(String(row.fin_purchase?.payment_id ?? ''));
    };

    const curRows = allInst.filter(r => String(r.dueDate || '').startsWith(curPrefix) && filterCard(r));
    const prevRows = allInst.filter(r => String(r.dueDate || '').startsWith(prevPrefix) && filterCard(r));

    const total = Math.round(curRows.reduce((s, r) => s + Number(r.value || 0), 0) * 100) / 100;
    const last = Math.round(prevRows.reduce((s, r) => s + Number(r.value || 0), 0) * 100) / 100;
    const count = curRows.length;
    const ticketMedio = count > 0 ? Math.round((total / count) * 100) / 100 : 0;

    const catMap = new Map<string, { value: number; color: string }>();
    for (const r of curRows) {
        const label = r.fin_purchase?.fin_category?.description || 'Outros';
        const color = r.fin_purchase?.fin_category?.color || '#6366F1';
        const prev = catMap.get(label);
        catMap.set(label, {
            value: Math.round(((prev?.value || 0) + Number(r.value || 0)) * 100) / 100,
            color: prev?.color || color
        });
    }
    const sorted = Array.from(catMap.entries()).sort((a, b) => b[1].value - a[1].value);

    return {
        total,
        count,
        ticketMedio,
        trend: { status: 'stable', text: '—', current: total, last },
        pieChart: {
            labels: sorted.map(([k]) => k),
            series: sorted.map(([, v]) => v.value),
            colors: sorted.map(([, v]) => v.color)
        },
        lineChart: { series: [], categories: [] }
    };
};

export const isLocalSqliteModeActive = (): boolean => {
    try {
        const mode = localStorage.getItem('somma_storage_mode_v1');
        const active = localStorage.getItem(LOCAL_SESSION_FLAG_KEY) === 'true';
        return active && (mode === 'local' || mode === 'gdrive');
    } catch {
        return false;
    }
};

export const activateLocalSqliteSession = (mode: 'local' | 'gdrive' = 'local') => {
    try {
        localStorage.setItem('somma_storage_mode_v1', mode);
        localStorage.setItem(LOCAL_SESSION_FLAG_KEY, 'true');
        localStorage.setItem('lastActivity', Date.now().toString());
    } catch {
        // ignora
    }
};

export const deactivateLocalSqliteSession = () => {
    syncedProfileUserId = null;
    activeDriveAccessToken = null;
    try {
        localStorage.removeItem(LOCAL_SESSION_FLAG_KEY);
        localStorage.setItem('somma_storage_mode_v1', 'cloud');
    } catch {
        // ignora
    }
};

export const sqliteDataAdapter: any = {
    auth: {
        async getSession() {
            const active = isLocalSqliteModeActive();
            const user = active ? await resolveActiveUser() : null;
            return {
                data: {
                    session: user ? { access_token: 'local-sqlite-token', refresh_token: 'local-sqlite-refresh', user } : null
                },
                error: null
            };
        },
        async getUser() {
            const active = isLocalSqliteModeActive();
            const user = active ? await resolveActiveUser() : null;
            return {
                data: { user },
                error: null
            };
        },
        async signOut() {
            deactivateLocalSqliteSession();
            if (typeof window !== 'undefined') {
                window.location.href = '/login';
            }
            return { error: null };
        },
        onAuthStateChange(_cb: any) {
            return { data: { subscription: { unsubscribe: () => {} } } };
        }
    },
    from(table: string) {
        return new SqliteQueryBuilder(table);
    },
    async rpc(fnName: string, params?: any) {
        if (fnName === 'get_dashboard_data') {
            return { data: await computeLocalDashboardData(params || {}), error: null };
        }
        return { data: null, error: null };
    }
};
