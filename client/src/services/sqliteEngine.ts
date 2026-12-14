import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { SOMMA_SQLITE_SCHEMA_SQL } from './sqliteSchema';
import type { LocalVaultSnapshot } from './localVaultDb';

const IDB_NAME = 'somma_sqlite_vault_v1';
const IDB_STORE = 'sqlite_files';
const IDB_KEY = 'primary_vault_db';

let sqlModulePromise: Promise<SqlJsStatic> | null = null;
let activeDb: Database | null = null;

const getSqlJs = async (): Promise<SqlJsStatic> => {
    if (!sqlModulePromise) {
        sqlModulePromise = initSqlJs({
            locateFile: () => sqlWasmUrl
        });
    }
    return sqlModulePromise;
};

const openIdb = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB não disponível neste navegador.'));
            return;
        }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
                db.createObjectStore(IDB_STORE);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Falha ao abrir IndexedDB do SQLite.'));
    });
};

const readSqliteBytesFromIdb = async (): Promise<Uint8Array | null> => {
    try {
        const db = await openIdb();
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
            req.onsuccess = () => {
                const raw = req.result;
                if (raw instanceof Uint8Array) resolve(raw);
                else if (raw instanceof ArrayBuffer) resolve(new Uint8Array(raw));
                else resolve(null);
            };
            req.onerror = () => reject(req.error);
        });
    } catch {
        return null;
    }
};

const writeSqliteBytesToIdb = async (bytes: Uint8Array): Promise<void> => {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const req = tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
};

const sha256Hex = async (input: string): Promise<string> => {
    const data = new TextEncoder().encode(input);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
};

export const getOrCreateSqliteDb = async (): Promise<Database> => {
    if (activeDb) return activeDb;

    const SQL = await getSqlJs();
    const savedBytes = await readSqliteBytesFromIdb();
    const db = savedBytes && savedBytes.byteLength > 0
        ? new SQL.Database(savedBytes)
        : new SQL.Database();

    db.run(SOMMA_SQLITE_SCHEMA_SQL);
    activeDb = db;
    if (!savedBytes) {
        await writeSqliteBytesToIdb(db.export());
    }
    return db;
};

export const persistActiveSqliteDb = async (): Promise<Uint8Array> => {
    const db = await getOrCreateSqliteDb();
    const bytes = db.export();
    await writeSqliteBytesToIdb(bytes);
    return bytes;
};

export const appendAuditEntry = async (
    entity: string,
    entityId: string,
    action: 'INSERT' | 'UPDATE' | 'DELETE' | 'RECONCILE',
    payload: unknown
): Promise<string> => {
    const db = await getOrCreateSqliteDb();
    const lastRes = db.exec('SELECT entry_hash FROM audit_log ORDER BY id DESC LIMIT 1');
    const prevHash = String(lastRes[0]?.values?.[0]?.[0] || 'GENESIS');
    const payloadJson = JSON.stringify(payload ?? {});
    const entryHash = await sha256Hex(`${prevHash}|${entity}|${entityId}|${action}|${payloadJson}`);

    db.run(
        `INSERT INTO audit_log (entity, entity_id, action, payload_json, prev_hash, entry_hash)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [entity, String(entityId), action, payloadJson, prevHash, entryHash]
    );
    await persistActiveSqliteDb();
    return entryHash;
};

export const verifyAuditChain = async (): Promise<{
    valid: boolean;
    totalEntries: number;
    integrityOk: boolean;
    brokenAtId: number | null;
}> => {
    const db = await getOrCreateSqliteDb();

    const integrityRes = db.exec('PRAGMA integrity_check');
    const integrityOk = String(integrityRes[0]?.values?.[0]?.[0] || '').toLowerCase() === 'ok';

    const rowsRes = db.exec(
        'SELECT id, entity, entity_id, action, payload_json, prev_hash, entry_hash FROM audit_log ORDER BY id ASC'
    );
    const rows = rowsRes[0]?.values || [];
    let expectedPrev = 'GENESIS';

    for (const row of rows) {
        const id = Number(row[0]);
        const entity = String(row[1]);
        const entityId = String(row[2]);
        const action = String(row[3]);
        const payloadJson = String(row[4]);
        const prevHash = String(row[5]);
        const storedHash = String(row[6]);

        if (prevHash !== expectedPrev) {
            return { valid: false, totalEntries: rows.length, integrityOk, brokenAtId: id };
        }
        const computed = await sha256Hex(`${prevHash}|${entity}|${entityId}|${action}|${payloadJson}`);
        if (computed !== storedHash) {
            return { valid: false, totalEntries: rows.length, integrityOk, brokenAtId: id };
        }
        expectedPrev = storedHash;
    }

    return {
        valid: integrityOk,
        totalEntries: rows.length,
        integrityOk,
        brokenAtId: null
    };
};

export const hydrateSqliteFromSnapshot = async (
    snapshot: LocalVaultSnapshot
): Promise<{ totalRecords: number; bytes: Uint8Array }> => {
    const db = await getOrCreateSqliteDb();
    const t = snapshot.tables;

    db.run('PRAGMA foreign_keys = OFF;');
    db.run('BEGIN TRANSACTION;');
    try {
        db.run('DELETE FROM fin_yield;');
        db.run('DELETE FROM fin_installment;');
        db.run('DELETE FROM fin_purchase;');
        db.run('DELETE FROM fin_income;');
        db.run('DELETE FROM opt_subscription;');
        db.run('DELETE FROM fin_piggybank;');
        db.run('DELETE FROM usr_goal;');
        db.run('DELETE FROM usr_payment;');
        db.run('DELETE FROM fin_category;');
        db.run('DELETE FROM usr_profile;');

        for (const row of t.usr_profile) {
            db.run(
                `INSERT OR REPLACE INTO usr_profile (id_profile, first_name, last_name, avatar_url, updated_at)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    String(row.id_profile || ''),
                    String(row.first_name || 'Usuário'),
                    String(row.last_name || ''),
                    row.avatar_url || null,
                    String(row.updated_at || new Date().toISOString())
                ]
            );
        }

        for (const row of t.usr_payment) {
            const mType = ['crédito', 'pix', 'débito'].includes(String(row.method_type || '').toLowerCase())
                ? String(row.method_type).toLowerCase()
                : 'crédito';
            db.run(
                `INSERT OR REPLACE INTO usr_payment (id_payment, user_id, nickname, bank_name, method_type, closing_day, due_day)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    row.id_payment ?? null,
                    String(row.user_id || ''),
                    String(row.nickname || 'Cartão'),
                    String(row.bank_name || 'Banco'),
                    mType,
                    row.closing_day ? Number(row.closing_day) : null,
                    row.due_day ? Number(row.due_day) : null
                ]
            );
        }

        for (const row of t.fin_category) {
            const cType = row.type === 'receita' ? 'receita' : 'despesa';
            db.run(
                `INSERT OR REPLACE INTO fin_category (idCategory, user_id, description, type, color)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    row.idCategory ?? null,
                    String(row.user_id || ''),
                    String(row.description || 'Outros'),
                    cType,
                    String(row.color || '#6366F1')
                ]
            );
        }

        for (const row of t.fin_piggybank) {
            db.run(
                `INSERT OR REPLACE INTO fin_piggybank (id_piggybank, user_id, title, target_amount, current_amount, composes_balance, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    String(row.id_piggybank || ''),
                    String(row.user_id || ''),
                    String(row.title || 'Caixinha'),
                    Math.max(0, Number(row.target_amount || 0)),
                    Math.max(0, Number(row.current_amount || 0)),
                    row.composes_balance ? 1 : 0,
                    String(row.created_at || new Date().toISOString())
                ]
            );
        }

        for (const row of t.fin_income) {
            db.run(
                `INSERT OR REPLACE INTO fin_income (idIncome, user_id, title, value, categoryId, piggybank_id, date)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    row.idIncome ?? null,
                    String(row.user_id || ''),
                    String(row.title || 'Entrada'),
                    Math.max(0, Number(row.value || 0)),
                    row.categoryId ?? null,
                    row.piggybank_id ?? null,
                    String(row.date || new Date().toISOString().slice(0, 10))
                ]
            );
        }

        for (const row of t.fin_purchase) {
            db.run(
                `INSERT OR REPLACE INTO fin_purchase (idPurchase, user_id, title, value, categoryId, payment_id, total_installments, date)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    row.idPurchase ?? null,
                    String(row.user_id || ''),
                    String(row.title || 'Compra'),
                    Math.max(0, Number(row.value || 0)),
                    row.categoryId ?? null,
                    row.payment_id ?? null,
                    Math.max(1, Number(row.total_installments || 1)),
                    String(row.date || new Date().toISOString().slice(0, 10))
                ]
            );
        }

        for (const row of t.fin_installment) {
            db.run(
                `INSERT OR REPLACE INTO fin_installment (idInstallment, purchaseId, installmentNumber, value, dueDate, paid)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    row.idInstallment ?? null,
                    Number(row.purchaseId),
                    Math.max(1, Number(row.installmentNumber || 1)),
                    Math.max(0, Number(row.value || 0)),
                    String(row.dueDate || new Date().toISOString()),
                    row.paid ? 1 : 0
                ]
            );
        }

        for (const row of t.fin_yield) {
            const src = row.source === 'reconciled' ? 'reconciled' : 'estimated';
            db.run(
                `INSERT OR REPLACE INTO fin_yield (id, user_id, piggybank_id, reference_date, previous_balance, new_balance, gross_yield, net_yield, effective_tax_rate, cdi_rate_pct, source)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    String(row.id || ''),
                    String(row.user_id || ''),
                    String(row.piggybank_id || ''),
                    String(row.reference_date || new Date().toISOString().slice(0, 10)),
                    Number(row.previous_balance || 0),
                    Number(row.new_balance || 0),
                    Number(row.gross_yield || 0),
                    Number(row.net_yield || 0),
                    row.effective_tax_rate ?? null,
                    row.cdi_rate_pct ?? null,
                    src
                ]
            );
        }

        for (const row of t.opt_subscription) {
            db.run(
                `INSERT OR REPLACE INTO opt_subscription (idSubscription, user_id, plan_name, monthly_price, category, cycle, billing_day, card_nickname, color, active)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    row.idSubscription ?? null,
                    String(row.user_id || ''),
                    String(row.plan_name || 'Assinatura'),
                    Math.max(0, Number(row.monthly_price || 0)),
                    row.category || null,
                    row.cycle === 'yearly' ? 'yearly' : 'monthly',
                    Math.min(31, Math.max(1, Number(row.billing_day || 10))),
                    row.card_nickname || null,
                    row.color || '#6366F1',
                    row.active === false ? 0 : 1
                ]
            );
        }

        for (const row of t.usr_goal) {
            db.run(
                `INSERT OR REPLACE INTO usr_goal (id_goal, user_id, description, target_amount, deadline, status)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    String(row.id_goal || ''),
                    String(row.user_id || ''),
                    String(row.description || 'Meta'),
                    Math.max(0, Number(row.target_amount || 0)),
                    row.deadline || null,
                    String(row.status || 'em andamento')
                ]
            );
        }

        db.run('COMMIT;');
    } catch (err) {
        db.run('ROLLBACK;');
        throw err;
    } finally {
        db.run('PRAGMA foreign_keys = ON;');
    }

    const totalRecords =
        t.fin_purchase.length +
        t.fin_income.length +
        t.fin_piggybank.length +
        t.opt_subscription.length +
        t.fin_category.length +
        t.usr_payment.length +
        t.usr_goal.length;

    await appendAuditEntry('vault_sync', snapshot.ownerEmail || 'local', 'RECONCILE', {
        totalRecords,
        exportedAt: snapshot.exportedAt
    });

    const bytes = await persistActiveSqliteDb();
    return { totalRecords, bytes };
};

export const exportSqliteBytes = async (): Promise<Uint8Array> => {
    return await persistActiveSqliteDb();
};

export const importSqliteBytes = async (
    bytes: Uint8Array
): Promise<{ totalRecords: number; auditEntries: number; chainValid: boolean }> => {
    const SQL = await getSqlJs();
    const candidate = new SQL.Database(bytes);
    const check = candidate.exec('PRAGMA integrity_check');
    const isOk = String(check[0]?.values?.[0]?.[0] || '').toLowerCase() === 'ok';
    if (!isOk) {
        candidate.close();
        throw new Error('Arquivo SQLite corrompido ou inválido.');
    }

    candidate.run(SOMMA_SQLITE_SCHEMA_SQL);
    if (activeDb) {
        activeDb.close();
    }
    activeDb = candidate;
    await writeSqliteBytesToIdb(activeDb.export());

    const chain = await verifyAuditChain();
    const stats = await getSqliteStats();
    return {
        totalRecords: stats.totalRecords,
        auditEntries: chain.totalEntries,
        chainValid: chain.valid
    };
};

export const getSqliteStats = async (): Promise<{
    totalRecords: number;
    auditEntries: number;
    sizeKb: number;
}> => {
    const db = await getOrCreateSqliteDb();
    const countOf = (table: string): number => {
        try {
            const res = db.exec(`SELECT COUNT(*) FROM ${table}`);
            return Number(res[0]?.values?.[0]?.[0] || 0);
        } catch {
            return 0;
        }
    };

    const totalRecords =
        countOf('fin_purchase') +
        countOf('fin_income') +
        countOf('fin_piggybank') +
        countOf('opt_subscription') +
        countOf('fin_category') +
        countOf('usr_payment') +
        countOf('usr_goal');

    const auditEntries = countOf('audit_log');
    const bytes = db.export();
    const sizeKb = Math.max(1, Math.round(bytes.byteLength / 1024));

    return { totalRecords, auditEntries, sizeKb };
};
