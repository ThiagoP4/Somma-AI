import { defineStore } from 'pinia';
import { ref } from 'vue';
import { supabase } from '../services/supabase';
import { useProfileStore } from './useProfileStore';
import { useCoupleStore } from './useCoupleStore';

export type YieldIndexer = 'CDI' | 'PREFIXADO' | 'IPCA' | 'SELIC' | 'NONE';
export type LiquidityType = 'daily' | 'maturity';

export interface DailyYieldEntry {
    isoDate: string; // YYYY-MM-DD
    dateLabel: string; // DD/MM
    weekdayShort: string; // Seg, Ter, Qua, Qui, Sex
    netYieldBrl: number;
    grossYieldBrl: number;
    isRecorded?: boolean;
    source?: 'estimated' | 'reconciled';
}

export interface YieldHistoryRow {
    id: string;
    piggybank_id: string;
    reference_date: string;
    previous_balance: number;
    new_balance: number;
    gross_yield: number;
    net_yield: number;
    effective_tax_rate: number | null;
    cdi_rate_pct: number | null;
    source: 'estimated' | 'reconciled';
    created_at: string;
}

export interface PiggybankMeta {
    bank_name?: string;
    product_type?: string; // Ex: 'Caixinha RDB', 'CDB', 'LCI / LCA', 'Conta Remunerada', 'Tesouro Selic', 'Saldo em Conta'
    indexer?: YieldIndexer; // Ex: 'CDI', 'PREFIXADO', 'IPCA', 'SELIC', 'NONE'
    rate_value?: number; // Ex: 100 (100% do CDI), 12.5 (12.5% a.a. Prefixado), 6.2 (IPCA + 6.2%)
    liquidity?: LiquidityType; // 'daily' (Liquidez Diária) ou 'maturity' (Travado até o Vencimento)
    maturity_date?: string | null; // YYYY-MM-DD
    last_yield_date?: string | null; // YYYY-MM-DD (último dia útil capitalizado automaticamente)
    total_yield_earned?: number; // Total acumulado em R$ gerado pelo motor automático de juros
    effective_tax_rate?: number | null; // Alíquota efetiva calibrada de IR + IOF (%) aprendida pelo Filtro de Kalman
    kalman_variance?: number | null; // Incerteza posterior (P_t) do Filtro de Kalman 1D para adaptação rápida de IR/IOF
}

export interface BcbMarketRates {
    cdiAnnualPct: number; // Ex: 11.15 (% a.a.)
    ipcaAnnualPct: number; // Ex: 4.76 (% a.a.)
    updatedAt: string;
    source: 'bcb-live' | 'fallback';
}

export interface Piggybank extends PiggybankMeta {
    id_piggybank: string;
    user_id: string;
    title: string;
    target_amount: number;
    current_amount: number;
    composes_balance: boolean;
    created_at: string;
}

export const usePiggybankStore = defineStore('piggybank', () => {
    const piggybanks = ref<Piggybank[]>([]);
    const yieldHistoryByPiggy = ref<Record<string, YieldHistoryRow[]>>({});
    const isLoading = ref(false);
    const lastAutoYieldGain = ref(0);
    const marketRates = ref<BcbMarketRates>({
        cdiAnnualPct: 11.15,
        ipcaAnnualPct: 4.60,
        updatedAt: new Date().toISOString(),
        source: 'fallback'
    });
    
    const META_STORAGE_KEY = 'somma_piggybank_meta_v1';
    const BCB_CACHE_KEY = 'somma_bcb_rates_cache_v1';

    // Busca a taxa CDI (Série 4389) e IPCA 12m (Série 13522) direto da API Oficial do Banco Central do Brasil
    const fetchBcbMarketRates = async (): Promise<BcbMarketRates> => {
        try {
            const cachedRaw = localStorage.getItem(BCB_CACHE_KEY);
            if (cachedRaw) {
                const cached = JSON.parse(cachedRaw) as BcbMarketRates;
                const ageHours = (Date.now() - new Date(cached.updatedAt).getTime()) / (1000 * 60 * 60);
                if (ageHours < 12 && cached.cdiAnnualPct > 0) {
                    marketRates.value = cached;
                    return cached;
                }
            }
        } catch {
            // Ignora cache inválido
        }

        try {
            const [cdiRes, ipcaRes] = await Promise.allSettled([
                fetch('https://api.bcb.gov.br/dados/serie/bcdata.sgs.4389/dados/ultimos/1?formato=json'),
                fetch('https://api.bcb.gov.br/dados/serie/bcdata.sgs.13522/dados/ultimos/1?formato=json')
            ]);

            let cdiAnnual = marketRates.value.cdiAnnualPct;
            let ipcaAnnual = marketRates.value.ipcaAnnualPct;
            let gotLive = false;

            if (cdiRes.status === 'fulfilled' && cdiRes.value.ok) {
                const data = await cdiRes.value.json();
                const val = parseFloat(String(data?.[0]?.valor || '').replace(',', '.'));
                if (!Number.isNaN(val) && val > 0) {
                    cdiAnnual = val;
                    gotLive = true;
                }
            }

            if (ipcaRes.status === 'fulfilled' && ipcaRes.value.ok) {
                const data = await ipcaRes.value.json();
                const val = parseFloat(String(data?.[0]?.valor || '').replace(',', '.'));
                if (!Number.isNaN(val) && val > 0) {
                    ipcaAnnual = val;
                }
            }

            const fresh: BcbMarketRates = {
                cdiAnnualPct: cdiAnnual,
                ipcaAnnualPct: ipcaAnnual,
                updatedAt: new Date().toISOString(),
                source: gotLive ? 'bcb-live' : 'fallback'
            };
            marketRates.value = fresh;
            localStorage.setItem(BCB_CACHE_KEY, JSON.stringify(fresh));
            return fresh;
        } catch {
            return marketRates.value;
        }
    };

    // Calcula os feriados bancários nacionais (ANBIMA / FEBRABAN) para qualquer ano (fixos + móveis via algoritmo de Meeus/Butcher da Páscoa)
    const getBrazilianBankHolidays = (year: number): Set<string> => {
        const pad = (n: number) => String(n).padStart(2, '0');
        const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

        // 1. Feriados Nacionais Fixos (FEBRABAN / ANBIMA)
        const holidays = new Set<string>([
            `${year}-01-01`, // Confraternização Universal
            `${year}-04-21`, // Tiradentes
            `${year}-05-01`, // Dia do Trabalhador
            `${year}-09-07`, // Independência do Brasil
            `${year}-10-12`, // Nossa Senhora Aparecida
            `${year}-11-02`, // Finados
            `${year}-11-15`, // Proclamação da República
            `${year}-11-20`, // Dia Nacional de Zumbi e da Consciência Negra (Lei 14.759/2023)
            `${year}-12-25`  // Natal
        ]);

        // 2. Feriados Móveis Bancários baseados no Domingo de Páscoa (Algoritmo de Meeus/Jones/Butcher)
        const a = year % 19;
        const b = Math.floor(year / 100);
        const c = year % 100;
        const d = Math.floor(b / 4);
        const e = b % 4;
        const f = Math.floor((b + 8) / 25);
        const g = Math.floor((b - f + 1) / 3);
        const h = (19 * a + b - d - g + 15) % 30;
        const i = Math.floor(c / 4);
        const k = c % 4;
        const l = (32 + 2 * e + 2 * i - h - k) % 7;
        const m = Math.floor((a + 11 * h + 22 * l) / 451);
        const easterMonth = Math.floor((h + l - 7 * m + 114) / 31); // 3 = Março, 4 = Abril
        const easterDay = ((h + l - 7 * m + 114) % 31) + 1;

        const addDaysToEaster = (offsetDays: number) => {
            const dt = new Date(year, easterMonth - 1, easterDay, 12, 0, 0);
            dt.setDate(dt.getDate() + offsetDays);
            return fmt(dt);
        };

        holidays.add(addDaysToEaster(-48)); // Segunda-feira de Carnaval (não há expediente bancário)
        holidays.add(addDaysToEaster(-47)); // Terça-feira de Carnaval (não há expediente bancário)
        holidays.add(addDaysToEaster(-2));  // Sexta-feira da Paixão
        holidays.add(addDaysToEaster(60));  // Corpus Christi

        return holidays;
    };

    const isBrazilianBusinessDay = (dateObj: Date): boolean => {
        const dayOfWeek = dateObj.getDay();
        if (dayOfWeek === 0 || dayOfWeek === 6) return false;
        const year = dateObj.getFullYear();
        const pad = (n: number) => String(n).padStart(2, '0');
        const isoDate = `${year}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}`;
        const holidays = getBrazilianBankHolidays(year);
        return !holidays.has(isoDate);
    };

    // Conta quantos dias úteis bancários (Seg-Sex, excluindo feriados nacionais ANBIMA/FEBRABAN) se passaram entre startDate e endDate
    const countBusinessDaysBetween = (startDateStr: string, endDateStr: string): number => {
        const startClean = startDateStr.slice(0, 10);
        const endClean = endDateStr.slice(0, 10);
        if (!startClean || !endClean || startClean >= endClean) return 0;

        const cur = new Date(`${startClean}T12:00:00`);
        const end = new Date(`${endClean}T12:00:00`);
        if (Number.isNaN(cur.getTime()) || Number.isNaN(end.getTime())) return 0;

        let businessDays = 0;
        while (cur < end) {
            cur.setDate(cur.getDate() + 1);
            if (isBrazilianBusinessDay(cur)) {
                businessDays++;
            }
        }
        return businessDays;
    };

    // Calcula a taxa diária (base 252 dias úteis do Banco Central) para uma conta/caixinha
    const getDailyBusinessYieldRate = (piggy: Piggybank): number => {
        const idx = piggy.indexer || 'CDI';
        if (idx === 'NONE') return 0;

        const rate = piggy.rate_value !== undefined && piggy.rate_value !== null ? Number(piggy.rate_value) : 100;
        const cdiAnnualDecimal = marketRates.value.cdiAnnualPct / 100; // Ex: 0.1115 (11.15% a.a.)
        const ipcaAnnualDecimal = marketRates.value.ipcaAnnualPct / 100;

        if (idx === 'CDI' || idx === 'SELIC') {
            // Fator diário do CDI = (1 + CDI_anual)^(1/252) - 1, multiplicado pelo % do CDI (ex: 120% = 1.20)
            const baseDailyCdi = Math.pow(1 + cdiAnnualDecimal, 1 / 252) - 1;
            return baseDailyCdi * (rate / 100);
        }
        if (idx === 'PREFIXADO') {
            // Ex: 13.5% a.a. -> (1 + 0.135)^(1/252) - 1
            return Math.pow(1 + rate / 100, 1 / 252) - 1;
        }
        if (idx === 'IPCA') {
            // Ex: IPCA + 6% a.a. -> ((1 + IPCA) * (1 + spread))^(1/252) - 1
            const combinedAnnual = (1 + ipcaAnnualDecimal) * (1 + rate / 100) - 1;
            return Math.pow(1 + combinedAnnual, 1 / 252) - 1;
        }
        return 0;
    };

    // Verifica se o produto é isento de Imposto de Renda (LCI, LCA, Poupança)
    const isTaxExemptProduct = (piggy: Piggybank): boolean => {
        const prod = (piggy.product_type || piggy.title || '').toUpperCase();
        if (prod.includes('LCI') || prod.includes('LCA') || prod.includes('POUPAN')) return true;
        if (piggy.indexer === 'NONE') return true;
        return false;
    };

    // Verifica se a conta já possui uma alíquota de IR/IOF calibrada pelo aprendizado das conciliações
    const hasCalibratedTaxRate = (piggy: Piggybank): boolean => {
        if (isTaxExemptProduct(piggy)) return false;
        return piggy.effective_tax_rate !== undefined && piggy.effective_tax_rate !== null && !Number.isNaN(Number(piggy.effective_tax_rate));
    };

    const getLocalDateStr = (dt: Date = new Date()): string => {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    };

    const getPiggybankDaysOld = (piggy: Piggybank): number => {
        const createdStr = (piggy.created_at || '').slice(0, 10);
        if (!createdStr) return 0;
        const createdTime = new Date(`${createdStr}T12:00:00`).getTime();
        if (Number.isNaN(createdTime)) return 0;
        return Math.max(0, Math.floor((Date.now() - createdTime) / (1000 * 60 * 60 * 24)));
    };

    // Tabela Regressiva oficial de IR de Renda Fixa no Brasil (22.5% -> 20% -> 17.5% -> 15%)
    const getStatutoryIrRatePct = (piggy: Piggybank, extraDays = 0): number => {
        if (isTaxExemptProduct(piggy)) return 0;
        const daysOld = getPiggybankDaysOld(piggy) + Math.max(0, extraDays);
        if (daysOld <= 180) return 22.5;
        if (daysOld <= 360) return 20.0;
        if (daysOld <= 720) return 17.5;
        return 15.0;
    };

    // Diagnostica a faixa atual de IR/IOF e detecta quando uma alíquota calibrada antiga (ex: com IOF nos primeiros 30 dias
    // ou antes de cruzar 180/360/720 dias) ficou acima do degrau legal atual, destravando automaticamente.
    const getTaxBracketInfo = (piggy: Piggybank) => {
        const isExempt = isTaxExemptProduct(piggy);
        const daysOld = getPiggybankDaysOld(piggy);
        const statutoryPct = getStatutoryIrRatePct(piggy);
        const inIofWindow = !isExempt && daysOld > 0 && daysOld <= 30;

        if (isExempt) {
            return {
                effectivePct: 0,
                statutoryPct: 0,
                daysOld,
                inIofWindow: false,
                autoAdjustedFromCalibrated: false,
                reason: 'isento' as const
            };
        }

        if (hasCalibratedTaxRate(piggy)) {
            const calibrated = Math.min(95, Math.max(0, Number(piggy.effective_tax_rate)));
            // Se já passou da janela de 30 dias de IOF e a taxa calibrada ainda carrega IOF (> 24%)
            if (daysOld > 30 && calibrated > 24) {
                return {
                    effectivePct: statutoryPct,
                    statutoryPct,
                    daysOld,
                    inIofWindow: false,
                    autoAdjustedFromCalibrated: true,
                    reason: 'iof-ended' as const
                };
            }
            // Se cruzou degrau da tabela regressiva (180/360/720 dias) e a taxa calibrada ficou presa no degrau anterior
            if (daysOld > 180 && calibrated > statutoryPct + 1.5) {
                return {
                    effectivePct: statutoryPct,
                    statutoryPct,
                    daysOld,
                    inIofWindow: false,
                    autoAdjustedFromCalibrated: true,
                    reason: 'ir-step-down' as const
                };
            }
            return {
                effectivePct: calibrated,
                statutoryPct,
                daysOld,
                inIofWindow,
                autoAdjustedFromCalibrated: false,
                reason: 'calibrated' as const
            };
        }

        return {
            effectivePct: statutoryPct,
            statutoryPct,
            daysOld,
            inIofWindow,
            autoAdjustedFromCalibrated: false,
            reason: 'statutory' as const
        };
    };

    // Retorna a alíquota efetiva (calibrada com proteção anti-congelamento pós-IOF/IR) ou a Tabela Regressiva, ou 0% se LCI/LCA
    const getEstimatedIrRatePct = (piggy: Piggybank): number => {
        return getTaxBracketInfo(piggy).effectivePct;
    };

    // Simula a capitalização bancária dia útil por dia útil com quantização de centavos (2 casas decimais por madrugada),
    // reproduzindo exatamente o motor contábil de Nubank / Mercado Pago / Inter sem alterar o saldo real sozinho
    const getPendingYieldEstimate = (piggy: Piggybank) => {
        const todayStr = getLocalDateStr();
        const currentAmt = Number(piggy.current_amount || 0);
        const idx = piggy.indexer || 'CDI';
        const isExempt = isTaxExemptProduct(piggy);
        const irRatePct = getEstimatedIrRatePct(piggy);
        const refDate = (piggy.last_yield_date || piggy.created_at || todayStr).slice(0, 10);

        if (currentAmt <= 0 || idx === 'NONE') {
            return { businessDays: 0, grossGain: 0, netGain: 0, irRatePct, isExempt, refDate };
        }

        const businessDays = countBusinessDaysBetween(refDate, todayStr);
        if (businessDays <= 0) {
            return { businessDays: 0, grossGain: 0, netGain: 0, irRatePct, isExempt, refDate };
        }

        const dailyRate = getDailyBusinessYieldRate(piggy);
        if (dailyRate <= 0) {
            return { businessDays, grossGain: 0, netGain: 0, irRatePct, isExempt, refDate };
        }

        const netMultiplier = Math.max(0.05, 1 - irRatePct / 100);
        let simGrossBalance = currentAmt;
        let simNetBalance = currentAmt;

        // Simulação discreta dia útil por dia útil com quantização de centavos
        const steps = Math.min(businessDays, 504);
        for (let d = 0; d < steps; d++) {
            const dayGross = Math.round(simGrossBalance * dailyRate * 100) / 100;
            const dayNet = Math.round(simNetBalance * (dailyRate * netMultiplier) * 100) / 100;
            simGrossBalance = Math.round((simGrossBalance + (dayGross > 0 ? dayGross : simGrossBalance * dailyRate)) * 100) / 100;
            simNetBalance = Math.round((simNetBalance + (dayNet > 0 ? dayNet : simNetBalance * dailyRate * netMultiplier)) * 100) / 100;
        }

        const grossGain = Math.round((simGrossBalance - currentAmt) * 100) / 100;
        const netGain = Math.round((simNetBalance - currentAmt) * 100) / 100;

        return {
            businessDays,
            grossGain,
            netGain,
            irRatePct,
            isExempt,
            refDate
        };
    };

    // Analisa matematicamente a diferença entre o saldo digitado pelo usuário e o saldo anterior:
    // Separa se a variação foi 100% Rendimento Orgânico ou se inclui um Aporte / Resgate de capital não registrado!
    const analyzeBalanceReconciliation = (piggy: Piggybank, newBalanceInput: number) => {
        const cleanNew = Math.round(Math.max(0, Number(newBalanceInput) || 0) * 100) / 100;
        const prevAmt = Number(piggy.current_amount || 0);
        const rawDiff = Math.round((cleanNew - prevAmt) * 100) / 100;
        const pending = getPendingYieldEstimate(piggy);

        if (Math.abs(rawDiff) < 0.01) {
            return {
                kind: 'no-change' as const,
                rawDiff: 0,
                organicYieldBrl: 0,
                capitalJumpBrl: 0,
                businessDays: pending.businessDays
            };
        }

        // Limite superior físico de rendimento líquido no período (135% do ganho bruto do CDI + tolerância de R$ 0,50 para saldos pequenos)
        const maxPlausibleYield = Math.max(pending.grossGain * 1.35 + 0.50, pending.netGain * 1.65 + 0.50);

        // Caso 1: Saldo caiu (Resgate feito direto no banco)
        if (rawDiff < 0) {
            return {
                kind: 'withdrawal-detected' as const,
                rawDiff,
                organicYieldBrl: pending.netGain,
                capitalJumpBrl: Math.round((rawDiff - pending.netGain) * 100) / 100,
                businessDays: pending.businessDays
            };
        }

        // Caso 2: Saldo subiu muito acima do limite físico de juros do período -> Aporte direto no banco + Rendimento!
        if (pending.businessDays === 0 || rawDiff > maxPlausibleYield) {
            const estimatedOrganic = pending.businessDays > 0 ? pending.netGain : 0;
            const capitalDeposit = Math.round(Math.max(0, rawDiff - estimatedOrganic) * 100) / 100;
            return {
                kind: 'deposit-detected' as const,
                rawDiff,
                organicYieldBrl: estimatedOrganic,
                capitalJumpBrl: capitalDeposit,
                businessDays: pending.businessDays
            };
        }

        // Caso 3: Ganho 100% compatível com rendimento orgânico de juros bancários
        return {
            kind: 'organic-yield' as const,
            rawDiff,
            organicYieldBrl: rawDiff,
            capitalJumpBrl: 0,
            businessDays: pending.businessDays
        };
    };

    // Gera a lista dos últimos N dias úteis bancários (ANBIMA/FEBRABAN) com data ("01/11") e rendimento líquido daquele dia ("+R$ 3,03"),
    // simulando juros compostos reversos a partir do saldo atual para que o usuário possa conferir/editar igual ao extrato do banco
    const getRecentDailyYieldTimeline = (piggy: Piggybank, count = 5): DailyYieldEntry[] => {
        const amt = Number(piggy.current_amount || 0);
        const idx = piggy.indexer || 'CDI';
        if (amt <= 0 || idx === 'NONE') return [];

        const dailyGrossRate = getDailyBusinessYieldRate(piggy);
        if (dailyGrossRate <= 0) return [];

        const irPct = getEstimatedIrRatePct(piggy);
        const dailyNetRate = dailyGrossRate * Math.max(0.05, 1 - irPct / 100);

        const pad = (n: number) => String(n).padStart(2, '0');
        const weekdayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

        // Coleta os últimos `count` dias úteis até hoje
        const bDays: Date[] = [];
        const cursor = new Date();
        cursor.setHours(12, 0, 0, 0);
        let guard = 0;
        while (bDays.length < count && guard < 30) {
            if (isBrazilianBusinessDay(cursor)) {
                bDays.push(new Date(cursor));
            }
            cursor.setDate(cursor.getDate() - 1);
            guard++;
        }

        // Mapa de rendimentos reais já gravados no ledger fin_yield por data (YYYY-MM-DD)
        const recordedByDate = new Map<string, { net: number; gross: number; source: 'estimated' | 'reconciled' }>();
        const piggyHistory = yieldHistoryByPiggy.value[piggy.id_piggybank] || [];
        for (const row of piggyHistory) {
            const key = String(row.reference_date || '').slice(0, 10);
            if (!key) continue;
            const prev = recordedByDate.get(key) || { net: 0, gross: 0, source: row.source };
            prev.net = Math.round((prev.net + Number(row.net_yield || 0)) * 100) / 100;
            prev.gross = Math.round((prev.gross + Number(row.gross_yield || 0)) * 100) / 100;
            if (row.source === 'reconciled') prev.source = 'reconciled';
            recordedByDate.set(key, prev);
        }

        // Ordena do mais recente para o mais antigo (priorizando valor real gravado em fin_yield quando existir)
        let runningBalance = amt;
        const entries: DailyYieldEntry[] = [];

        for (const dt of bDays) {
            const isoDate = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
            const dateLabel = `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`;
            const weekdayShort = weekdayNames[dt.getDay()] || '';

            const recorded = recordedByDate.get(isoDate);
            const baseBeforeDay = runningBalance / (1 + dailyNetRate);
            const fallbackNet = Math.max(0.01, Math.round((runningBalance - baseBeforeDay) * 100) / 100);
            const fallbackGross = Math.max(fallbackNet, Math.round(baseBeforeDay * dailyGrossRate * 100) / 100);

            const hasRecorded = Boolean(recorded && (recorded.source === 'reconciled' || recorded.net > 0));
            const netYieldBrl = hasRecorded ? recorded!.net : fallbackNet;
            const grossYieldBrl = hasRecorded ? recorded!.gross : fallbackGross;

            entries.push({
                isoDate,
                dateLabel,
                weekdayShort,
                netYieldBrl,
                grossYieldBrl,
                isRecorded: hasRecorded,
                source: recorded?.source
            });

            runningBalance = Math.max(0, runningBalance - netYieldBrl);
        }

        return entries;
    };

    // Registra um evento IMUTÁVEL (append-only) no histórico de rendimentos (fin_yield)
    // Nunca sobrescreve dias anteriores. Retorna o total líquido acumulado do mês atual no ledger (ou null se a tabela ainda não existir).
    const recordYieldHistoryEntry = async (params: {
        piggy: Piggybank;
        previousBalance: number;
        newBalance: number;
        grossYield: number;
        netYield: number;
        effectiveTaxRate: number | null;
        source: 'estimated' | 'reconciled';
        referenceDate?: string;
    }): Promise<{ recorded: boolean; monthNetTotalFromLedger: number | null }> => {
        const cleanNet = Math.round(Number(params.netYield) * 100) / 100;
        const cleanGross = Math.round(Number(params.grossYield) * 100) / 100;
        if (params.source !== 'reconciled' && cleanNet < 0.01 && cleanGross < 0.01) {
            return { recorded: false, monthNetTotalFromLedger: null };
        }

        try {
            if (!profileStore.userId) await profileStore.fetchProfileData();
            const userId = profileStore.userId;
            if (!userId) return { recorded: false, monthNetTotalFromLedger: null };

            const now = new Date();
            const refDate = params.referenceDate || getLocalDateStr(now);
            const { error: insertErr } = await supabase
                .from('fin_yield')
                .insert({
                    user_id: userId,
                    piggybank_id: params.piggy.id_piggybank,
                    reference_date: refDate,
                    previous_balance: Math.round(Number(params.previousBalance) * 100) / 100,
                    new_balance: Math.round(Number(params.newBalance) * 100) / 100,
                    gross_yield: Math.max(0, cleanGross),
                    net_yield: Math.max(0, cleanNet),
                    effective_tax_rate: params.effectiveTaxRate !== null && !Number.isNaN(Number(params.effectiveTaxRate))
                        ? Math.round(Number(params.effectiveTaxRate) * 100) / 100
                        : null,
                    cdi_rate_pct: Number(marketRates.value.cdiAnnualPct || 0),
                    source: params.source
                });

            if (insertErr) {
                console.warn('[PiggybankStore] Tabela fin_yield indisponível (rode a migration SQL):', insertErr.message);
                return { recorded: false, monthNetTotalFromLedger: null };
            }

            // Soma o histórico imutável do mês atual para derivar a projeção mensal limpa em fin_income
            const year = now.getFullYear();
            const monthIndex = now.getMonth();
            const pad = (n: number) => String(n).padStart(2, '0');
            const firstDayOfMonth = `${year}-${pad(monthIndex + 1)}-01`;
            const nextMonthDate = new Date(year, monthIndex + 1, 1);
            const firstDayOfNextMonth = `${nextMonthDate.getFullYear()}-${pad(nextMonthDate.getMonth() + 1)}-01`;

            const { data: monthRows, error: sumErr } = await supabase
                .from('fin_yield')
                .select('net_yield')
                .eq('user_id', userId)
                .eq('piggybank_id', params.piggy.id_piggybank)
                .gte('reference_date', firstDayOfMonth)
                .lt('reference_date', firstDayOfNextMonth);

            if (sumErr || !monthRows) {
                return { recorded: true, monthNetTotalFromLedger: null };
            }

            const total = Math.round(
                monthRows.reduce((acc: number, row: any) => acc + Number(row.net_yield || 0), 0) * 100
            ) / 100;

            // Atualiza o cache local do histórico para refletir imediatamente na aba Investimentos
            await fetchRecentYieldHistory();

            return { recorded: true, monthNetTotalFromLedger: total };
        } catch (err) {
            console.warn('[PiggybankStore] Falha ao gravar histórico em fin_yield:', err);
            return { recorded: false, monthNetTotalFromLedger: null };
        }
    };

    // Projeção mensal limpa na aba Registros -> Entradas (fin_income) sob a categoria "Proventos" do mês atual.
    // Mantém 1 linha consolidada por caixinha/mês (derivada do ledger de histórico quando disponível, corrigindo duplicações por fuso/timestamp).
    const upsertMonthlyProventoIncome = async (
        piggy: Piggybank,
        gainAmount: number,
        ledgerMonthTotal?: number | null,
        onlyIfExists = false
    ) => {
        const cleanGain = Math.round(Number(gainAmount) * 100) / 100;
        if (cleanGain < 0.01 && (!ledgerMonthTotal || ledgerMonthTotal < 0.01)) return null;

        try {
            if (!profileStore.userId) await profileStore.fetchProfileData();
            const userId = profileStore.userId;
            if (!userId) return null;

            // 1. Localiza a categoria "Proventos" (ou "Rendimentos") do tipo receita; se não existir, cria automaticamente
            const { data: categories } = await supabase
                .from('fin_category')
                .select('*')
                .eq('type', 'receita');

            let proventosCat = (categories || []).find((c: any) =>
                /provento/i.test(String(c.description || ''))
            ) || (categories || []).find((c: any) =>
                /rendimento/i.test(String(c.description || ''))
            );

            if (!proventosCat) {
                const { data: createdCat } = await supabase
                    .from('fin_category')
                    .insert({
                        description: 'Proventos',
                        type: 'receita',
                        color: '#10B981',
                        user_id: userId
                    })
                    .select()
                    .single();
                proventosCat = createdCat;
            }

            const categoryId = proventosCat?.idCategory || null;
            const now = new Date();
            const year = now.getFullYear();
            const monthIndex = now.getMonth();
            const pad = (n: number) => String(n).padStart(2, '0');
            const todayStr = getLocalDateStr(now);
            const firstDayOfMonth = `${year}-${pad(monthIndex + 1)}-01`;
            const nextMonthDate = new Date(year, monthIndex + 1, 1);
            const firstDayOfNextMonth = `${nextMonthDate.getFullYear()}-${pad(nextMonthDate.getMonth() + 1)}-01`;

            const entryTitle = `Rendimento • ${piggy.title}`;
            const normalizeTitle = (s: string) =>
                String(s || '')
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .toLowerCase();

            // 2. Busca entradas do mês atual usando intervalo [1º dia do mês, 1º dia do próximo mês) — seguro para date e timestamp!
            const { data: existingIncomes } = await supabase
                .from('fin_income')
                .select('*')
                .eq('user_id', userId)
                .gte('date', firstDayOfMonth)
                .lt('date', firstDayOfNextMonth)
                .order('idIncome', { ascending: false });

            const normalizedTarget = normalizeTitle(entryTitle);
            const matches = (existingIncomes || []).filter((inc: any) =>
                (inc.piggybank_id && inc.piggybank_id === piggy.id_piggybank && /rendimento|provento/i.test(String(inc.title || '')))
                || normalizeTitle(inc.title) === normalizedTarget
            );

            const primaryExisting = matches[0];

            if (primaryExisting) {
                const existingSum = Math.round(
                    matches.reduce((acc: number, row: any) => acc + Number(row.value || 0), 0) * 100
                ) / 100;
                const incrementedTotal = Math.round((existingSum + cleanGain) * 100) / 100;
                const newMonthTotal = ledgerMonthTotal !== undefined && ledgerMonthTotal !== null && ledgerMonthTotal > 0
                    ? ledgerMonthTotal
                    : incrementedTotal;

                const updateFields: Record<string, any> = {
                    title: entryTitle,
                    value: newMonthTotal,
                    date: todayStr,
                    piggybank_id: piggy.id_piggybank,
                    ...(categoryId ? { categoryId } : {})
                };

                let { error } = await supabase
                    .from('fin_income')
                    .update(updateFields)
                    .eq('idIncome', primaryExisting.idIncome);

                // Fallback caso a migration de piggybank_id ainda não tenha sido aplicada
                if (error && /piggybank_id/i.test(error.message || '')) {
                    delete updateFields.piggybank_id;
                    const retry = await supabase
                        .from('fin_income')
                        .update(updateFields)
                        .eq('idIncome', primaryExisting.idIncome);
                    error = retry.error;
                }

                if (error) throw error;

                // Se havia linhas duplicadas antigas do mesmo mês (antes da correção), limpa para manter 1 consolidado por mês
                if (matches.length > 1) {
                    const dupIds = matches.slice(1).map((m: any) => m.idIncome).filter(Boolean);
                    if (dupIds.length > 0) {
                        await supabase.from('fin_income').delete().in('idIncome', dupIds);
                    }
                }

                return { action: 'updated' as const, title: entryTitle, totalMonthValue: newMonthTotal };
            } else {
                if (onlyIfExists) return null;
                const initialMonthValue = ledgerMonthTotal && ledgerMonthTotal > 0 ? ledgerMonthTotal : cleanGain;
                const insertFields: Record<string, any> = {
                    title: entryTitle,
                    value: initialMonthValue,
                    categoryId,
                    date: todayStr,
                    user_id: userId,
                    piggybank_id: piggy.id_piggybank
                };

                let { error } = await supabase
                    .from('fin_income')
                    .insert(insertFields);

                if (error && /piggybank_id/i.test(error.message || '')) {
                    delete insertFields.piggybank_id;
                    const retry = await supabase.from('fin_income').insert(insertFields);
                    error = retry.error;
                }

                if (error) throw error;
                return { action: 'created' as const, title: entryTitle, totalMonthValue: initialMonthValue };
            }
        } catch (err) {
            console.error('[PiggybankStore] Falha ao sincronizar Proventos em fin_income:', err);
            return null;
        }
    };

    // Ação de 1 Clique: Incorpora a estimativa líquida (ou bruta) ao saldo real, grava histórico imutável e atualiza o consolidado mensal
    const applyEstimatedYield = async (
        id_piggybank: string,
        mode: 'net' | 'gross' = 'net',
        syncToProventos = true
    ) => {
        const piggy = piggybanks.value.find(p => p.id_piggybank === id_piggybank);
        if (!piggy) return null;

        const todayStr = getLocalDateStr();
        const estimate = getPendingYieldEstimate(piggy);
        const taxInfo = getTaxBracketInfo(piggy);
        const gainToApply = mode === 'net' ? estimate.netGain : estimate.grossGain;
        if (gainToApply <= 0) {
            await updatePiggybank(id_piggybank, { last_yield_date: todayStr });
            return { gain: 0, proventoSync: null, taxAutoAdjusted: false };
        }

        const prevAmount = Number(piggy.current_amount);
        const newAmount = Math.round((prevAmount + gainToApply) * 100) / 100;
        const totalEarned = Math.round(((Number(piggy.total_yield_earned) || 0) + gainToApply) * 100) / 100;

        const updatePayload: Partial<Piggybank> = {
            current_amount: newAmount,
            last_yield_date: todayStr,
            total_yield_earned: totalEarned
        };

        // Se a faixa de IR caiu ou a janela de 30 dias do IOF acabou, atualiza a alíquota calibrada automaticamente
        if (taxInfo.autoAdjustedFromCalibrated) {
            updatePayload.effective_tax_rate = taxInfo.statutoryPct;
        }

        await updatePiggybank(id_piggybank, updatePayload);

        // 1. Grava no ledger imutável (modelo de histórico)
        const historyRes = await recordYieldHistoryEntry({
            piggy,
            previousBalance: prevAmount,
            newBalance: newAmount,
            grossYield: estimate.grossGain,
            netYield: gainToApply,
            effectiveTaxRate: taxInfo.effectivePct,
            source: 'estimated',
            referenceDate: todayStr
        });

        // 2. Atualiza a projeção mensal limpa em fin_income (1 linha por caixinha/mês)
        let proventoSync = null;
        if (syncToProventos) {
            proventoSync = await upsertMonthlyProventoIncome(
                piggy,
                gainToApply,
                historyRes.monthNetTotalFromLedger
            );
        }

        return {
            gain: gainToApply,
            proventoSync,
            historyRecorded: historyRes.recorded,
            taxAutoAdjusted: taxInfo.autoAdjustedFromCalibrated,
            newEffectiveTaxPct: taxInfo.effectivePct
        };
    };

    // Conciliação Inteligente com Filtro de Kalman Adaptativo 1D + Detector de Aporte/Resgate Invisível:
    // 1. Classifica via `analyzeBalanceReconciliation` se a diferença de saldo é Rendimento Orgânico ou Aporte/Saque externo.
    // 2. Se for Aporte/Saque externo, preserva a taxa aprendida e separa apenas o juro orgânico para lançar em "Proventos".
    // 3. Se for Rendimento Orgânico, executa a atualização Bayesiana do Filtro de Kalman 1D com Reset de Covariância (CUSUM)
    //    quando detecta mudança de degrau de IR (180/360/720 dias) ou queda de IOF.
    const reconcileRealBankBalance = async (
        id_piggybank: string,
        exactBankBalance: number,
        explicitTaxRatePct?: number | null,
        syncToProventos = true
    ) => {
        const piggy = piggybanks.value.find(p => p.id_piggybank === id_piggybank);
        if (!piggy) return null;

        const todayStr = getLocalDateStr();
        const prevAmount = Number(piggy.current_amount || 0);
        const cleanBalance = Math.round(Math.max(0, Number(exactBankBalance)) * 100) / 100;
        const pendingEstimate = getPendingYieldEstimate(piggy);
        const analysis = analyzeBalanceReconciliation(piggy, cleanBalance);
        const organicYield = analysis.organicYieldBrl;

        const prevEarned = Number(piggy.total_yield_earned || 0);
        const newTotalEarned = organicYield > 0
            ? Math.round((prevEarned + organicYield) * 100) / 100
            : prevEarned;

        let newEffectiveTaxRate: number | null | undefined = piggy.effective_tax_rate;
        let newKalmanVariance: number | null | undefined = piggy.kalman_variance ?? 25;
        let calibrationSource: 'manual' | 'kalman-1d' | 'outlier-guarded' | 'none' = 'none';

        if (!isTaxExemptProduct(piggy)) {
            if (explicitTaxRatePct !== undefined && explicitTaxRatePct !== null && !Number.isNaN(Number(explicitTaxRatePct))) {
                newEffectiveTaxRate = Math.round(Math.min(95, Math.max(0, Number(explicitTaxRatePct))) * 100) / 100;
                newKalmanVariance = 4; // Alta confiança após entrada explícita
                calibrationSource = 'manual';
            } else if (analysis.kind === 'organic-yield' && analysis.businessDays > 0) {
                const pending = getPendingYieldEstimate(piggy);
                if (pending.grossGain >= 0.03) {
                    const observedTaxPct = Math.min(92, Math.max(0, (1 - organicYield / pending.grossGain) * 100));
                    const priorTaxPct = getEstimatedIrRatePct(piggy);
                    const priorVar = Number(piggy.kalman_variance ?? (hasCalibratedTaxRate(piggy) ? 9 : 36));

                    // Ruído de quantização de centavos diminui quadraticamente com o ganho bruto acumulado nos dias úteis
                    const centQuantizationErrorPct = (0.015 / Math.max(0.05, pending.grossGain)) * 100;
                    const measurementNoiseR = Math.max(1.2, Math.min(64, Math.pow(centQuantizationErrorPct, 2)));

                    // Detector de Mudança de Regime (CUSUM / Innovation Shock): se a diferença passar de 3.2 pontos percentuais
                    // (ex: virada de faixa de IR 22.5% -> 20% -> 17.5% ou fim do IOF de 30 dias), abre a covariância Q para convergir rápido!
                    const innovationError = Math.abs(observedTaxPct - priorTaxPct);
                    const processNoiseQ = innovationError >= 3.2 ? 22.0 : 1.5;

                    const predictedVar = priorVar + processNoiseQ;
                    const kalmanGain = predictedVar / (predictedVar + measurementNoiseR);

                    newEffectiveTaxRate = Math.round((priorTaxPct + kalmanGain * (observedTaxPct - priorTaxPct)) * 100) / 100;
                    newKalmanVariance = Math.round((1 - kalmanGain) * predictedVar * 100) / 100;
                    calibrationSource = 'kalman-1d';
                }
            } else if (analysis.kind === 'deposit-detected' || analysis.kind === 'withdrawal-detected') {
                // Protege a taxa aprendida contra saltos de aporte/resgate
                calibrationSource = 'outlier-guarded';
            }
        }

        const payload: Partial<Piggybank> = {
            current_amount: cleanBalance,
            last_yield_date: todayStr,
            total_yield_earned: newTotalEarned
        };

        if (newEffectiveTaxRate !== undefined) {
            payload.effective_tax_rate = newEffectiveTaxRate;
        }
        if (newKalmanVariance !== undefined) {
            payload.kalman_variance = newKalmanVariance;
        }

        await updatePiggybank(id_piggybank, payload);

        // 1. Grava ou rateia proporcionalmente nos dias `estimated` abertos em fin_yield
        let historyRes: { recorded: boolean; monthNetTotalFromLedger: number | null } = {
            recorded: false,
            monthNetTotalFromLedger: null
        };

        const openEstimatedRows = (yieldHistoryByPiggy.value[id_piggybank] || [])
            .filter(r => r.source === 'estimated')
            .sort((a, b) => a.reference_date.localeCompare(b.reference_date));

        // Encontra apenas os dias `estimated` posteriores à última conciliação real
        const lastReconciledDate = (yieldHistoryByPiggy.value[id_piggybank] || [])
            .filter(r => r.source === 'reconciled')
            .map(r => r.reference_date)
            .sort()
            .pop() || '';

        const pendingEstSinceLastReconcile = openEstimatedRows.filter(
            r => !lastReconciledDate || r.reference_date > lastReconciledDate
        );

        const isProrateAdjustment =
            pendingEstSinceLastReconcile.length > 0
            && Math.abs(analysis.rawDiff) >= 0.01
            && Math.abs(analysis.rawDiff) <= Math.max(25, pendingEstSinceLastReconcile.reduce((s, r) => s + Number(r.net_yield || 0), 0) * 1.5);

        if (isProrateAdjustment) {
            const totalEstNet = pendingEstSinceLastReconcile.reduce((s, r) => s + Number(r.net_yield || 0), 0);
            const totalDeltaCents = Math.round(analysis.rawDiff * 100);
            let distributedCents = 0;
            let runningBal = Number(pendingEstSinceLastReconcile[0]!.previous_balance || 0);

            for (let i = 0; i < pendingEstSinceLastReconcile.length; i++) {
                const row = pendingEstSinceLastReconcile[i]!;
                const isLast = i === pendingEstSinceLastReconcile.length - 1;
                const weight = totalEstNet > 0
                    ? Number(row.net_yield || 0) / totalEstNet
                    : 1 / pendingEstSinceLastReconcile.length;
                const deltaCents = isLast
                    ? totalDeltaCents - distributedCents
                    : Math.round(totalDeltaCents * weight);
                distributedCents += deltaCents;

                const adjustedNet = Math.max(0, Math.round((Number(row.net_yield || 0) * 100 + deltaCents)) / 100);
                const prevBal = Math.round(runningBal * 100) / 100;
                const nextBal = isLast ? cleanBalance : Math.round((prevBal + adjustedNet) * 100) / 100;
                runningBal = nextBal;

                await supabase
                    .from('fin_yield')
                    .update({
                        previous_balance: prevBal,
                        new_balance: nextBal,
                        net_yield: adjustedNet,
                        effective_tax_rate: newEffectiveTaxRate ?? row.effective_tax_rate,
                        source: 'reconciled'
                    })
                    .eq('id', row.id);
            }

            await fetchRecentYieldHistory();
            const monthKey = todayStr.slice(0, 7);
            const monthTotal = Math.round(
                (yieldHistoryByPiggy.value[id_piggybank] || [])
                    .filter(r => String(r.reference_date || '').startsWith(monthKey))
                    .reduce((acc, r) => acc + Number(r.net_yield || 0), 0) * 100
            ) / 100;
            historyRes = { recorded: true, monthNetTotalFromLedger: monthTotal };
        } else if (organicYield >= 0.01) {
            historyRes = await recordYieldHistoryEntry({
                piggy,
                previousBalance: prevAmount,
                newBalance: cleanBalance,
                grossYield: pendingEstimate.grossGain > 0 ? pendingEstimate.grossGain : organicYield,
                netYield: organicYield,
                effectiveTaxRate: newEffectiveTaxRate ?? getEstimatedIrRatePct(piggy),
                source: 'reconciled',
                referenceDate: todayStr
            });
        }

        // 2. Atualiza a projeção mensal consolidada na fin_income (1 linha por caixinha/mês)
        let proventoSync = null;
        if (syncToProventos && (organicYield >= 0.01 || isProrateAdjustment)) {
            proventoSync = await upsertMonthlyProventoIncome(
                piggy,
                Math.max(0, organicYield),
                historyRes.monthNetTotalFromLedger
            );
        }

        return {
            diff: analysis.rawDiff,
            organicYieldBrl: organicYield,
            capitalJumpBrl: analysis.capitalJumpBrl,
            reconciliationKind: analysis.kind,
            calibratedTaxPct: newEffectiveTaxRate,
            calibrationSource,
            historyRecorded: historyRes.recorded,
            proventoSync
        };
    };

    // Permite que o usuário edite diretamente o ganho por dia útil (ex: "+R$ 2,70/dia") e recalibra o ritmo da caixinha na hora
    const calibrateFromDailyNetYield = async (id_piggybank: string, exactDailyNetBrl: number) => {
        const piggy = piggybanks.value.find(p => p.id_piggybank === id_piggybank);
        if (!piggy) return null;

        const amt = Number(piggy.current_amount || 0);
        const cleanDailyNet = Math.max(0, Number(exactDailyNetBrl) || 0);
        if (amt <= 0 || cleanDailyNet <= 0) return null;

        const dailyGrossRate = getDailyBusinessYieldRate(piggy);
        const dailyGrossBrl = amt * dailyGrossRate;

        if (!isTaxExemptProduct(piggy) && dailyGrossBrl >= cleanDailyNet && dailyGrossBrl > 0.01) {
            const impliedTaxPct = Math.round(Math.min(95, Math.max(0, (1 - cleanDailyNet / dailyGrossBrl) * 100)) * 100) / 100;
            await updatePiggybank(id_piggybank, { effective_tax_rate: impliedTaxPct });
            return { mode: 'tax-calibrated' as const, effective_tax_rate: impliedTaxPct };
        } else {
            // Se o ganho diário líquido informado for maior que o bruto na taxa atual (ou produto isento), ajusta o % do CDI equivalente
            const irPct = isTaxExemptProduct(piggy) ? 0 : getEstimatedIrRatePct(piggy);
            const targetDailyGrossRate = (cleanDailyNet / amt) / Math.max(0.1, 1 - irPct / 100);
            const cdiAnnualDecimal = marketRates.value.cdiAnnualPct / 100;
            const baseDailyCdi = Math.pow(1 + cdiAnnualDecimal, 1 / 252) - 1;
            if (baseDailyCdi > 0) {
                const newCdiRate = Math.round((targetDailyGrossRate / baseDailyCdi) * 100 * 10) / 10;
                await updatePiggybank(id_piggybank, { indexer: 'CDI', rate_value: newCdiRate });
                return { mode: 'rate-calibrated' as const, rate_value: newCdiRate };
            }
        }
        return null;
    };

    const getLocalMetaMap = (): Record<string, PiggybankMeta> => {
        try {
            return JSON.parse(localStorage.getItem(META_STORAGE_KEY) || '{}');
        } catch {
            return {};
        }
    };

    const saveLocalMeta = (id: string, meta: PiggybankMeta) => {
        const map = getLocalMetaMap();
        map[id] = { ...(map[id] || {}), ...meta };
        localStorage.setItem(META_STORAGE_KEY, JSON.stringify(map));
    };

    // Codifica metadados da aplicação no campo title da tabela fin_piggybank do Supabase
    // Ex: "Mercado Pago • Cofrinho da Virada | CDB Liquidez Diária • CDI:130% • VENC:2027-04-09"
    const encodeTitleWithMeta = (baseTitle: string, meta: PiggybankMeta): string => {
        const cleanBase = String(baseTitle || '').split('|')[0]?.trim() || 'Conta Digital';
        const tags: string[] = [];
        if (meta.product_type) tags.push(meta.product_type);
        const idx = meta.indexer || 'CDI';
        const rate = meta.rate_value !== undefined && meta.rate_value !== null ? Number(meta.rate_value) : 100;
        if (idx === 'NONE') {
            tags.push('NONE:0%');
        } else {
            tags.push(`${idx}:${rate}%`);
        }
        if (meta.liquidity === 'maturity' && meta.maturity_date) {
            tags.push(`VENC:${String(meta.maturity_date).slice(0, 10)}`);
        }
        if (meta.effective_tax_rate !== undefined && meta.effective_tax_rate !== null) {
            tags.push(`IR:${Number(meta.effective_tax_rate)}%`);
        }
        if (meta.kalman_variance !== undefined && meta.kalman_variance !== null) {
            tags.push(`KV:${Number(meta.kalman_variance)}`);
        }
        if (meta.last_yield_date) {
            tags.push(`SYNC:${String(meta.last_yield_date).slice(0, 10)}`);
        }
        return tags.length > 0 ? `${cleanBase} | ${tags.join(' • ')}` : cleanBase;
    };

    // Decodifica metadados embutidos no title do Supabase (compatível com qualquer dispositivo sem depender de localStorage)
    const decodeMetaFromRow = (row: any, localMeta: PiggybankMeta = {}): Piggybank => {
        const rawTitle = String(row.title || '');
        const [cleanTitlePart, metaPart] = rawTitle.split('|').map(s => s.trim());
        const cleanTitle = cleanTitlePart || rawTitle;

        const bankFromTitle = cleanTitle.includes('•') ? cleanTitle.split('•')[0]?.trim() : undefined;
        let parsedProduct = row.product_type || localMeta.product_type;
        let parsedIndexer: YieldIndexer = (row.indexer || localMeta.indexer || 'CDI') as YieldIndexer;
        let parsedRate: number = row.rate_value !== undefined && row.rate_value !== null
            ? Number(row.rate_value)
            : (localMeta.rate_value !== undefined ? Number(localMeta.rate_value) : 120);
        let parsedLiquidity: LiquidityType = (row.liquidity || localMeta.liquidity || 'daily') as LiquidityType;
        let parsedMaturity: string | null = row.maturity_date || localMeta.maturity_date || null;
        let parsedTaxRate: number | null | undefined = row.effective_tax_rate ?? localMeta.effective_tax_rate ?? null;
        let parsedKalmanVar: number | null | undefined = row.kalman_variance ?? localMeta.kalman_variance ?? null;
        let parsedLastYieldDate: string | null = row.last_yield_date || localMeta.last_yield_date || null;

        if (metaPart) {
            const segments = metaPart.split('•').map(s => s.trim()).filter(Boolean);
            for (const seg of segments) {
                const rateMatch = seg.match(/^(CDI|PREFIXADO|IPCA|SELIC|NONE)\s*:\s*([\d.,]+)%?$/i);
                const vencMatch = seg.match(/^VENC\s*:\s*(\d{4}-\d{2}-\d{2})/i);
                const irMatch = seg.match(/^IR\s*:\s*([\d.,]+)%?$/i);
                const kvMatch = seg.match(/^KV\s*:\s*([\d.,]+)$/i);
                const syncMatch = seg.match(/^SYNC\s*:\s*(\d{4}-\d{2}-\d{2})/i);
                if (rateMatch) {
                    parsedIndexer = rateMatch[1]!.toUpperCase() as YieldIndexer;
                    parsedRate = parseFloat(rateMatch[2]!.replace(',', '.')) || 0;
                } else if (vencMatch) {
                    parsedLiquidity = 'maturity';
                    parsedMaturity = vencMatch[1]!;
                } else if (irMatch) {
                    parsedTaxRate = parseFloat(irMatch[1]!.replace(',', '.'));
                } else if (kvMatch) {
                    parsedKalmanVar = parseFloat(kvMatch[1]!.replace(',', '.'));
                } else if (syncMatch) {
                    parsedLastYieldDate = syncMatch[1]!;
                } else if (!parsedProduct) {
                    parsedProduct = seg;
                }
            }
        }

        if (!parsedProduct) {
            parsedProduct = parsedLiquidity === 'maturity' ? 'CDB Vencimento Fixo' : 'CDB Liquidez Diária';
        }

        return {
            ...localMeta,
            ...row,
            title: cleanTitle,
            target_amount: Number(row.target_amount || 0),
            current_amount: Number(row.current_amount || 0),
            bank_name: row.bank_name || localMeta.bank_name || bankFromTitle,
            product_type: parsedProduct,
            indexer: parsedIndexer,
            rate_value: parsedRate,
            liquidity: parsedLiquidity,
            maturity_date: parsedMaturity,
            effective_tax_rate: parsedTaxRate,
            kalman_variance: parsedKalmanVar,
            last_yield_date: parsedLastYieldDate
        };
    };

    const enrichWithMeta = (items: any[]): Piggybank[] => {
        const metaMap = getLocalMetaMap();
        return items.map(item => decodeMetaFromRow(item, metaMap[item.id_piggybank] || {}));
    };

    const profileStore = useProfileStore();
    const coupleStore = useCoupleStore();

    const fetchRecentYieldHistory = async () => {
        try {
            if (!profileStore.userId) return;
            const { data, error } = await supabase
                .from('fin_yield')
                .select('*')
                .eq('user_id', profileStore.userId)
                .order('reference_date', { ascending: false })
                .limit(180);

            if (error || !data) return;

            const grouped: Record<string, YieldHistoryRow[]> = {};
            for (const row of data as YieldHistoryRow[]) {
                const pid = row.piggybank_id;
                if (!pid) continue;
                if (!grouped[pid]) grouped[pid] = [];
                grouped[pid]!.push(row);
            }
            yieldHistoryByPiggy.value = grouped;
        } catch {
            // Silencioso caso a tabela ainda não exista
        }
    };

    let hasAutoCapitalizedThisSession = false;

    const getMissedPastBusinessDates = (piggy: Piggybank): string[] => {
        const refDateRaw = String(piggy.last_yield_date || piggy.created_at || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(refDateRaw)) return [];

        const todayStr = getLocalDateStr();
        if (refDateRaw >= todayStr) return [];

        const [y, m, d] = refDateRaw.split('-').map(Number);
        const cursor = new Date(y!, m! - 1, d!, 12, 0, 0);
        cursor.setDate(cursor.getDate() + 1); // exclusivo da data de referência

        const dates: string[] = [];
        let guard = 0;
        while (guard < 90) {
            const iso = getLocalDateStr(cursor);
            if (iso >= todayStr) break; // apenas dias úteis anteriores a hoje
            if (isBrazilianBusinessDay(cursor)) {
                dates.push(iso);
            }
            cursor.setDate(cursor.getDate() + 1);
            guard++;
        }
        return dates;
    };

    // Auto-capitaliza silenciosamente dias úteis passados esquecidos (source = 'estimated'),
    // garantindo que o saldo nunca fique parado e que cada dia fique registrado separadamente em fin_yield.
    const autoCapitalizePendingYields = async () => {
        if (hasAutoCapitalizedThisSession || !profileStore.userId) return;
        hasAutoCapitalizedThisSession = true;

        let totalApplied = 0;
        for (const piggy of [...piggybanks.value]) {
            const amt = Number(piggy.current_amount || 0);
            if (amt <= 0 || (piggy.indexer || 'CDI') === 'NONE') continue;

            const missedDates = getMissedPastBusinessDates(piggy);
            if (missedDates.length === 0) continue;

            const dailyRate = getDailyBusinessYieldRate(piggy);
            if (dailyRate <= 0) continue;

            const taxInfo = getTaxBracketInfo(piggy);
            const netMult = Math.max(0.05, 1 - taxInfo.effectivePct / 100);
            const existingDates = new Set(
                (yieldHistoryByPiggy.value[piggy.id_piggybank] || []).map(r => String(r.reference_date || '').slice(0, 10))
            );

            let simBal = amt;
            let totalPiggyGain = 0;
            let lastMonthTotal: number | null = null;

            for (const isoDate of missedDates) {
                if (existingDates.has(isoDate)) continue;
                const dayGross = Math.round(simBal * dailyRate * 100) / 100;
                const dayNet = Math.round(simBal * (dailyRate * netMult) * 100) / 100;
                if (dayNet < 0.01) continue;

                const prevBal = Math.round(simBal * 100) / 100;
                const nextBal = Math.round((prevBal + dayNet) * 100) / 100;
                simBal = nextBal;
                totalPiggyGain = Math.round((totalPiggyGain + dayNet) * 100) / 100;

                const res = await recordYieldHistoryEntry({
                    piggy,
                    previousBalance: prevBal,
                    newBalance: nextBal,
                    grossYield: Math.max(dayNet, dayGross),
                    netYield: dayNet,
                    effectiveTaxRate: taxInfo.effectivePct,
                    source: 'estimated',
                    referenceDate: isoDate
                });
                if (res.monthNetTotalFromLedger !== null) {
                    lastMonthTotal = res.monthNetTotalFromLedger;
                }
            }

            if (totalPiggyGain >= 0.01) {
                const lastDate = missedDates[missedDates.length - 1]!;
                await updatePiggybank(piggy.id_piggybank, {
                    current_amount: Math.round(simBal * 100) / 100,
                    last_yield_date: lastDate,
                    total_yield_earned: Math.round(((Number(piggy.total_yield_earned) || 0) + totalPiggyGain) * 100) / 100
                });
                // Atualiza a linha de Proventos no mês atual apenas se o usuário já tiver esse lançamento no mês
                await upsertMonthlyProventoIncome(piggy, totalPiggyGain, lastMonthTotal, true);
                totalApplied = Math.round((totalApplied + totalPiggyGain) * 100) / 100;
            }
        }

        if (totalApplied > 0) {
            lastAutoYieldGain.value = totalApplied;
            await fetchRecentYieldHistory();
        }
    };

    // Edita o rendimento líquido exato de um dia específico em fin_yield (marca como 'reconciled',
    // ajusta o saldo da caixinha pela diferença e atualiza o consolidado mensal em fin_income).
    const updateYieldDayEntry = async (
        id_piggybank: string,
        referenceDate: string,
        exactNetYieldBrl: number
    ) => {
        const piggy = piggybanks.value.find(p => p.id_piggybank === id_piggybank);
        if (!piggy || !profileStore.userId) return null;

        const cleanNet = Math.round(Math.max(0, Number(exactNetYieldBrl) || 0) * 100) / 100;
        const rows = yieldHistoryByPiggy.value[id_piggybank] || [];
        const dayRows = rows.filter(r => String(r.reference_date || '').slice(0, 10) === referenceDate);

        if (dayRows.length > 0) {
            const primary = dayRows[0]!;
            const duplicates = dayRows.slice(1);
            const oldDayTotal = Math.round(
                dayRows.reduce((acc, r) => acc + Number(r.net_yield || 0), 0) * 100
            ) / 100;
            const delta = Math.round((cleanNet - oldDayTotal) * 100) / 100;
            const newDayBalance = Math.round((Number(primary.previous_balance || 0) + cleanNet) * 100) / 100;

            const { error } = await supabase
                .from('fin_yield')
                .update({
                    net_yield: cleanNet,
                    new_balance: newDayBalance,
                    source: 'reconciled'
                })
                .eq('id', primary.id);

            if (error) throw error;

            if (duplicates.length > 0) {
                const { error: delErr } = await supabase
                    .from('fin_yield')
                    .delete()
                    .in('id', duplicates.map(d => d.id));
                if (delErr) throw delErr;
            }

            if (Math.abs(delta) >= 0.01) {
                const updatedBal = Math.round(Math.max(0, Number(piggy.current_amount || 0) + delta) * 100) / 100;
                const updatedEarned = Math.round(Math.max(0, (Number(piggy.total_yield_earned) || 0) + delta) * 100) / 100;
                await updatePiggybank(id_piggybank, {
                    current_amount: updatedBal,
                    total_yield_earned: updatedEarned
                });
            }
        } else {
            const prevBal = Number(piggy.current_amount || 0);
            const nextBal = Math.round((prevBal + cleanNet) * 100) / 100;
            await recordYieldHistoryEntry({
                piggy,
                previousBalance: prevBal,
                newBalance: nextBal,
                grossYield: cleanNet,
                netYield: cleanNet,
                effectiveTaxRate: getEstimatedIrRatePct(piggy),
                source: 'reconciled',
                referenceDate
            });
            if (cleanNet >= 0.01) {
                await updatePiggybank(id_piggybank, {
                    current_amount: nextBal,
                    total_yield_earned: Math.round(((Number(piggy.total_yield_earned) || 0) + cleanNet) * 100) / 100
                });
            }
        }

        await fetchRecentYieldHistory();
        const refreshedPiggy = piggybanks.value.find(p => p.id_piggybank === id_piggybank) || piggy;
        const monthKey = referenceDate.slice(0, 7);
        const monthTotal = Math.round(
            (yieldHistoryByPiggy.value[id_piggybank] || [])
                .filter(r => String(r.reference_date || '').startsWith(monthKey))
                .reduce((acc, r) => acc + Number(r.net_yield || 0), 0) * 100
        ) / 100;

        if (monthKey === getLocalDateStr().slice(0, 7)) {
            await upsertMonthlyProventoIncome(refreshedPiggy, cleanNet, monthTotal, true);
        }

        return { referenceDate, netYield: cleanNet, monthTotal };
    };

    const fetchPiggybanks = async () => {
        isLoading.value = true;
        try {
            if (!profileStore.userId) await profileStore.fetchProfileData();

            await fetchBcbMarketRates();

            let query = supabase
                .from('fin_piggybank')
                .select('*')
                .order('created_at', { ascending: true });

            if (coupleStore.isCoupleMode && coupleStore.activeCoupleId) {
                query = query.eq('couple_id', coupleStore.activeCoupleId);
            } else {
                query = query.eq('user_id', profileStore.userId);
            }

            const { data, error } = await query;

            if (error) throw error;
            const onlyPiggybanks = (data || [])
                .filter((row: any) => coupleStore.matchesCurrentWorkspace(row, profileStore.userId))
                .filter((row: any) => {
                const rawTitle = String(row?.title || '').trim();
                if (rawTitle.startsWith('[ASSET]')) return false;
                // Caso haja um ativo de renda variável legado sem metadados '|' (ex: "MXRF11" ou "USDT"), deixa para useAssetsStore converter
                const plainUpper = rawTitle.toUpperCase();
                if (!rawTitle.includes('|') && (/^[A-Z]{4}(?:3|4|5|6|11)$/.test(plainUpper) || ['USDT', 'BTC', 'ETH', 'SOL', 'USDC'].includes(plainUpper))) {
                    return false;
                }
                return true;
            });
            piggybanks.value = enrichWithMeta(onlyPiggybanks);
            await fetchRecentYieldHistory();
            await autoCapitalizePendingYields();

        } catch (error) {
            console.error('[PiggybankStore] Error fetching piggybanks:', error);
            piggybanks.value = [];
        } finally {
            isLoading.value = false;
        }
    };

    const createPiggybank = async (
        title: string,
        target_amount: number,
        composes_balance: boolean,
        meta: PiggybankMeta = {},
        initial_amount = 0
    ) => {
        const todayStr = new Date().toISOString().slice(0, 10);
        const fullMeta: PiggybankMeta = {
            last_yield_date: todayStr,
            total_yield_earned: 0,
            ...meta
        };

        try {
            const dbTitle = encodeTitleWithMeta(title, fullMeta);
            const wsPayload = coupleStore.getInsertWorkspacePayload(false);
            const insertRow: Record<string, any> = {
                user_id: profileStore.userId,
                title: dbTitle,
                target_amount,
                composes_balance,
                current_amount: initial_amount,
                ...wsPayload
            };
            let { data, error } = await supabase
                .from('fin_piggybank')
                .insert([insertRow])
                .select()
                .single();

            if (error && coupleStore.isCoupleColumnMissingError(error)) {
                delete insertRow.couple_id;
                delete insertRow.include_in_personal;
                const retry = await supabase
                    .from('fin_piggybank')
                    .insert([insertRow])
                    .select()
                    .single();
                data = retry.data;
                error = retry.error;
            }

            if (error) throw error;
            if (data) {
                saveLocalMeta(data.id_piggybank, fullMeta);
                piggybanks.value.push(decodeMetaFromRow(data, fullMeta));
            }
        } catch (error) {
            console.error('[PiggybankStore] Error creating piggybank:', error);
            throw error;
        }
    };
    
    const updatePiggybank = async (id: string, updates: Partial<Piggybank>) => {
        try {
            const index = piggybanks.value.findIndex(p => p.id_piggybank === id);
            const current = index !== -1 ? piggybanks.value[index] : null;
            const mergedMeta: PiggybankMeta = {
                bank_name: updates.bank_name ?? current?.bank_name,
                product_type: updates.product_type ?? current?.product_type,
                indexer: updates.indexer ?? current?.indexer,
                rate_value: updates.rate_value ?? current?.rate_value,
                liquidity: updates.liquidity ?? current?.liquidity,
                maturity_date: updates.maturity_date !== undefined ? updates.maturity_date : current?.maturity_date,
                last_yield_date: updates.last_yield_date !== undefined ? updates.last_yield_date : current?.last_yield_date,
                total_yield_earned: updates.total_yield_earned ?? current?.total_yield_earned,
                effective_tax_rate: updates.effective_tax_rate !== undefined ? updates.effective_tax_rate : current?.effective_tax_rate,
                kalman_variance: updates.kalman_variance !== undefined ? updates.kalman_variance : current?.kalman_variance
            };

            const baseTitle = updates.title ?? current?.title ?? 'Conta Digital';
            const dbUpdates: Record<string, any> = {
                title: encodeTitleWithMeta(baseTitle, mergedMeta)
            };
            if (updates.target_amount !== undefined) dbUpdates.target_amount = updates.target_amount;
            if (updates.current_amount !== undefined) dbUpdates.current_amount = updates.current_amount;
            if (updates.composes_balance !== undefined) dbUpdates.composes_balance = updates.composes_balance;

            const { error } = await supabase
                .from('fin_piggybank')
                .update(dbUpdates)
                .eq('id_piggybank', id);

            if (error) throw error;

            saveLocalMeta(id, mergedMeta);
            if (index !== -1) {
                const cleanTitle = String(baseTitle).split('|')[0]?.trim() || baseTitle;
                piggybanks.value[index] = {
                    ...piggybanks.value[index],
                    ...updates,
                    ...mergedMeta,
                    title: cleanTitle
                } as Piggybank;
            }
        } catch (error) {
            console.error('Erro ao atualizar cofrinho:', error);
            throw error;
        }
    };

    const deletePiggybank = async (id: string) => {
        try {
            const { error } = await supabase
                .from('fin_piggybank')
                .delete()
                .eq('id_piggybank', id);
            
            if (error) throw error;

            piggybanks.value = piggybanks.value.filter(p => p.id_piggybank !== id);
        } catch (error) {
            console.error('Erro ao excluir cofrinho:', error);
            throw error;
        }
    };

    const getAvailableToDeposit = async () => {
        try {
            const { data: incomes } = await supabase
                .from('fin_income')
                .select('value')
                .eq('user_id', profileStore.userId);
            
            const totalIncomes = (incomes || []).reduce((acc: number, curr: any) => acc + Number(curr.value), 0);
            // Desconta apenas o capital aportado das receitas (exclui os juros bancários total_yield_earned)
            const totalPrincipalSaved = piggybanks.value.reduce(
                (acc: number, curr: Piggybank) => acc + Math.max(0, Number(curr.current_amount) - Number(curr.total_yield_earned || 0)),
                0
            );
            
            return totalIncomes - totalPrincipalSaved;
        } catch (error) {
            console.error('Erro ao buscar disponível:', error);
            return 0;
        }
    };

    const addTransaction = async (id_piggybank: string, type: 'deposit' | 'withdraw', amount: number) => {
        try {
            const piggybank = piggybanks.value.find(p => p.id_piggybank === id_piggybank);

            if (!piggybank) {
                throw new Error('Cofrinho não encontrado');
            }

            if (!amount || Number(amount) <= 0) {
                throw new Error('Informe um valor maior que zero.');
            }

            if (type === 'withdraw' && Number(amount) > Number(piggybank.current_amount || 0)) {
                throw new Error('Saldo insuficiente nesta caixinha para resgatar este valor.');
            }

            const { error: txError } = await supabase
                .from('fin_piggybank_transaction')
                .insert([{
                    piggybank_id: id_piggybank,
                    user_id: profileStore.userId,
                    transaction_type: type,
                    amount
                }]);
                
            if (txError) throw txError;

            const newAmount = type === 'deposit'
                ? Number(piggybank.current_amount) + Number(amount)
                : Number(piggybank.current_amount) - Number(amount);

            await updatePiggybank(id_piggybank, { current_amount: newAmount });

        } catch (error) {
            console.error('[PiggybankStore] Error adding transaction:', error);
            throw error;
        }
    };

    return {
        piggybanks,
        yieldHistoryByPiggy,
        isLoading,
        fetchRecentYieldHistory,
        marketRates,
        lastAutoYieldGain,
        fetchBcbMarketRates,
        getDailyBusinessYieldRate,
        isTaxExemptProduct,
        hasCalibratedTaxRate,
        getStatutoryIrRatePct,
        getTaxBracketInfo,
        getEstimatedIrRatePct,
        getPendingYieldEstimate,
        getRecentDailyYieldTimeline,
        analyzeBalanceReconciliation,
        applyEstimatedYield,
        reconcileRealBankBalance,
        calibrateFromDailyNetYield,
        updateYieldDayEntry,
        autoCapitalizePendingYields,
        fetchPiggybanks,
        createPiggybank,
        updatePiggybank,
        deletePiggybank,
        addTransaction,
        getAvailableToDeposit
    };
});
