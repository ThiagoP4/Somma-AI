const CARD_LIMITS_KEY = 'somma_card_limits_v1';

export type CardLimitMap = Record<string, number>;

export function getCardLimitsMap(): CardLimitMap {
    try {
        const raw = localStorage.getItem(CARD_LIMITS_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? (parsed as CardLimitMap) : {};
    } catch {
        return {};
    }
}

export function getCardLimit(card: any): number {
    const dbVal = Number(card?.credit_limit || card?.limit || 0);
    if (Number.isFinite(dbVal) && dbVal > 0) return Math.round(dbVal * 100) / 100;
    const id = card?.id_payment ?? card?.idPayment;
    if (id === undefined || id === null) return 0;
    const map = getCardLimitsMap();
    const localVal = Number(map[String(id)] || 0);
    return Number.isFinite(localVal) && localVal > 0 ? Math.round(localVal * 100) / 100 : 0;
}

export function setCardLimit(cardId: number | string, limitBrl: number): void {
    const map = getCardLimitsMap();
    const clean = Math.round(Math.max(0, Number(limitBrl) || 0) * 100) / 100;
    if (clean > 0) {
        map[String(cardId)] = clean;
    } else {
        delete map[String(cardId)];
    }
    try {
        localStorage.setItem(CARD_LIMITS_KEY, JSON.stringify(map));
    } catch {
        // Ignora erro de quota
    }
}
