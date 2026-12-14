/**
 * Somma AI — SQLite Local Schema (ACID + Foreign Keys + Append-Only Audit Ledger)
 * Base relacional para o Modo Privado (Dispositivo / Google Drive),
 * espelhando as tabelas do Supabase com integridade referencial e
 * trilha de auditoria imutável protegida por triggers no próprio SQLite.
 */

export const SOMMA_SQLITE_SCHEMA_VERSION = 1;

export const SOMMA_SQLITE_SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS usr_profile (
    id_profile TEXT PRIMARY KEY,
    first_name TEXT NOT NULL,
    last_name TEXT DEFAULT '',
    avatar_url TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS usr_payment (
    id_payment INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    nickname TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    method_type TEXT NOT NULL DEFAULT 'crédito' CHECK (method_type IN ('crédito', 'pix', 'débito')),
    closing_day INTEGER CHECK (closing_day IS NULL OR (closing_day BETWEEN 1 AND 31)),
    due_day INTEGER CHECK (due_day IS NULL OR (due_day BETWEEN 1 AND 31)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fin_category (
    idCategory INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    description TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('despesa', 'receita')),
    color TEXT NOT NULL DEFAULT '#6366F1',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fin_piggybank (
    id_piggybank TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    target_amount REAL NOT NULL DEFAULT 0 CHECK (target_amount >= 0),
    current_amount REAL NOT NULL DEFAULT 0 CHECK (current_amount >= 0),
    composes_balance INTEGER NOT NULL DEFAULT 0 CHECK (composes_balance IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fin_income (
    idIncome INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    value REAL NOT NULL CHECK (value >= 0),
    categoryId INTEGER REFERENCES fin_category(idCategory) ON DELETE SET NULL,
    piggybank_id TEXT REFERENCES fin_piggybank(id_piggybank) ON DELETE SET NULL,
    date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fin_purchase (
    idPurchase INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    value REAL NOT NULL CHECK (value >= 0),
    categoryId INTEGER REFERENCES fin_category(idCategory) ON DELETE SET NULL,
    payment_id INTEGER REFERENCES usr_payment(id_payment) ON DELETE SET NULL,
    total_installments INTEGER NOT NULL DEFAULT 1 CHECK (total_installments >= 1),
    date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fin_installment (
    idInstallment INTEGER PRIMARY KEY AUTOINCREMENT,
    purchaseId INTEGER NOT NULL REFERENCES fin_purchase(idPurchase) ON DELETE CASCADE,
    installmentNumber INTEGER NOT NULL CHECK (installmentNumber >= 1),
    value REAL NOT NULL CHECK (value >= 0),
    dueDate TEXT NOT NULL,
    paid INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0, 1))
);

CREATE TABLE IF NOT EXISTS fin_yield (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    piggybank_id TEXT NOT NULL REFERENCES fin_piggybank(id_piggybank) ON DELETE CASCADE,
    reference_date TEXT NOT NULL,
    previous_balance REAL NOT NULL,
    new_balance REAL NOT NULL,
    gross_yield REAL NOT NULL DEFAULT 0,
    net_yield REAL NOT NULL DEFAULT 0,
    effective_tax_rate REAL,
    cdi_rate_pct REAL,
    source TEXT NOT NULL DEFAULT 'estimated' CHECK (source IN ('estimated', 'reconciled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS opt_subscription (
    idSubscription INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    plan_name TEXT NOT NULL,
    monthly_price REAL NOT NULL CHECK (monthly_price >= 0),
    category TEXT,
    cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (cycle IN ('monthly', 'yearly')),
    billing_day INTEGER NOT NULL DEFAULT 10 CHECK (billing_day BETWEEN 1 AND 31),
    card_nickname TEXT,
    color TEXT DEFAULT '#6366F1',
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS usr_goal (
    id_goal TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    description TEXT NOT NULL,
    target_amount REAL NOT NULL CHECK (target_amount >= 0),
    deadline TEXT,
    status TEXT NOT NULL DEFAULT 'em andamento',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Trilha de auditoria imutável (append-only) com encadeamento de hash SHA-256
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE', 'RECONCILE')),
    payload_json TEXT NOT NULL,
    prev_hash TEXT NOT NULL DEFAULT 'GENESIS',
    entry_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TRIGGER IF NOT EXISTS trg_audit_log_no_update
BEFORE UPDATE ON audit_log
BEGIN
    SELECT RAISE(ABORT, 'audit_log é imutável e não pode ser alterado.');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_log_no_delete
BEFORE DELETE ON audit_log
BEGIN
    SELECT RAISE(ABORT, 'audit_log é imutável e não pode ser apagado.');
END;

CREATE INDEX IF NOT EXISTS idx_installment_due ON fin_installment (dueDate);
CREATE INDEX IF NOT EXISTS idx_income_date ON fin_income (date);
CREATE INDEX IF NOT EXISTS idx_yield_piggy_date ON fin_yield (piggybank_id, reference_date);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log (entity, created_at);
`;
