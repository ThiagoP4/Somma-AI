const BUDGETS_STORAGE_KEY = 'somma_category_budgets_v1';

export type CategoryBudgetMap = Record<string, number>;

export function getCategoryBudgets(): CategoryBudgetMap {
    try {
        const raw = localStorage.getItem(BUDGETS_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return {};
        return parsed as CategoryBudgetMap;
    } catch {
        return {};
    }
}

export function getCategoryBudget(idCategory: number | string | null | undefined): number {
    if (idCategory === null || idCategory === undefined) return 0;
    const map = getCategoryBudgets();
    const val = Number(map[String(idCategory)] || 0);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : 0;
}

export function setCategoryBudget(idCategory: number | string, limitBrl: number): void {
    const map = getCategoryBudgets();
    const clean = Math.round(Math.max(0, Number(limitBrl) || 0) * 100) / 100;
    if (clean > 0) {
        map[String(idCategory)] = clean;
    } else {
        delete map[String(idCategory)];
    }
    try {
        localStorage.setItem(BUDGETS_STORAGE_KEY, JSON.stringify(map));
    } catch {
        // Ignora erro de quota
    }
}
