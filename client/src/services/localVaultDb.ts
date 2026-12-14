/**
 * Somma AI — Local Vault DB (IndexedDB + Snapshot JSON aberto)
 * Armazena os dados financeiros do usuário localmente no dispositivo
 * em formato JSON estruturado (leve, rápido, 100% auditável e pronto
 * para sincronizar como arquivo `.json` no Google Drive).
 */

export interface LocalVaultSnapshot {
    schemaVersion: 1;
    exportedAt: string;
    ownerEmail: string | null;
    tables: {
        usr_profile: any[];
        usr_payment: any[];
        usr_goal: any[];
        fin_category: any[];
        fin_income: any[];
        fin_purchase: any[];
        fin_installment: any[];
        fin_piggybank: any[];
        fin_yield: any[];
        opt_subscription: any[];
    };
}

const DB_NAME = 'somma_private_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const PRIMARY_KEY = 'main_vault';

const createEmptySnapshot = (ownerEmail: string | null = null): LocalVaultSnapshot => ({
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    ownerEmail,
    tables: {
        usr_profile: [],
        usr_payment: [],
        usr_goal: [],
        fin_category: [],
        fin_income: [],
        fin_purchase: [],
        fin_installment: [],
        fin_piggybank: [],
        fin_yield: [],
        opt_subscription: []
    }
});

const openVaultDb = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB não suportado neste navegador.'));
            return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Erro ao abrir banco local.'));
    });
};

export const readLocalVaultSnapshot = async (): Promise<LocalVaultSnapshot> => {
    try {
        const db = await openVaultDb();
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.get(PRIMARY_KEY);
            req.onsuccess = () => {
                const val = req.result as LocalVaultSnapshot | undefined;
                resolve(val && val.tables ? val : createEmptySnapshot());
            };
            req.onerror = () => reject(req.error);
        });
    } catch {
        return createEmptySnapshot();
    }
};

export const writeLocalVaultSnapshot = async (snapshot: LocalVaultSnapshot): Promise<void> => {
    const db = await openVaultDb();
    const payload: LocalVaultSnapshot = {
        ...snapshot,
        schemaVersion: 1,
        exportedAt: new Date().toISOString()
    };
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(payload, PRIMARY_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
};

export const clearLocalVaultSnapshot = async (): Promise<void> => {
    await writeLocalVaultSnapshot(createEmptySnapshot());
};

export const validateVaultSnapshotJson = (raw: any): LocalVaultSnapshot => {
    if (!raw || typeof raw !== 'object' || !raw.tables || typeof raw.tables !== 'object') {
        throw new Error('Arquivo de backup inválido. Selecione um arquivo .json exportado pelo Somma AI.');
    }
    const base = createEmptySnapshot(raw.ownerEmail || null);
    return {
        schemaVersion: 1,
        exportedAt: raw.exportedAt || new Date().toISOString(),
        ownerEmail: raw.ownerEmail || null,
        tables: {
            usr_profile: Array.isArray(raw.tables.usr_profile) ? raw.tables.usr_profile : base.tables.usr_profile,
            usr_payment: Array.isArray(raw.tables.usr_payment) ? raw.tables.usr_payment : base.tables.usr_payment,
            usr_goal: Array.isArray(raw.tables.usr_goal) ? raw.tables.usr_goal : base.tables.usr_goal,
            fin_category: Array.isArray(raw.tables.fin_category) ? raw.tables.fin_category : base.tables.fin_category,
            fin_income: Array.isArray(raw.tables.fin_income) ? raw.tables.fin_income : base.tables.fin_income,
            fin_purchase: Array.isArray(raw.tables.fin_purchase) ? raw.tables.fin_purchase : base.tables.fin_purchase,
            fin_installment: Array.isArray(raw.tables.fin_installment) ? raw.tables.fin_installment : base.tables.fin_installment,
            fin_piggybank: Array.isArray(raw.tables.fin_piggybank) ? raw.tables.fin_piggybank : base.tables.fin_piggybank,
            fin_yield: Array.isArray(raw.tables.fin_yield) ? raw.tables.fin_yield : base.tables.fin_yield,
            opt_subscription: Array.isArray(raw.tables.opt_subscription) ? raw.tables.opt_subscription : base.tables.opt_subscription
        }
    };
};

export const countSnapshotRecords = (snapshot: LocalVaultSnapshot): number => {
    const t = snapshot.tables;
    return (
        t.fin_purchase.length +
        t.fin_income.length +
        t.fin_piggybank.length +
        t.opt_subscription.length +
        t.fin_category.length +
        t.usr_payment.length +
        t.usr_goal.length
    );
};
