import type { Piggybank } from '../stores/usePiggybankStore';
import type { VariableAsset, AssetClass } from '../stores/useAssetsStore';

export interface CategoryExpenseRatio {
    category: string;
    amountBrl: number;
    sharePct: number;
}

export interface MonthlyForecastPoint {
    monthLabel: string;
    committedAmountBrl: number;
    projectedTotalSpendBrl: number;
    projectedSavingsBrl: number;
    committedPctOfIncome: number;
    projectedTotalSpendPctOfIncome: number;
    projectedSavingsPct: number;
}

export interface CategoryAnomalyRatio {
    category: string;
    zScore: number;
    aboveHistoricalMedianPct: number;
}

export interface SubscriptionItemDiagnostic {
    planName: string;
    monthlyPriceBrl: number;
    billingDay: number;
    cardNickname: string | null;
    statusThisMonth: 'ja_cobrada' | 'a_vencer';
}

export interface SubscriptionsSummary {
    activeCount: number;
    monthlyTotalBrl: number;
    alreadyBilledThisMonthBrl: number;
    upcomingThisMonthBrl: number;
    upcomingPctOfIncome: number;
    items: SubscriptionItemDiagnostic[];
}

export interface AnonymizedFinancialProfile {
    privacyMode: 'anonymized-financial-values-no-pii';
    note: string;
    weight1_immediateCashAndCurrentMonth: {
        monthlyIncomesBrl: number;
        expectedMonthlyIncomeBrl: number;
        salaryLikelyPendingThisMonth: boolean;
        monthlyExpensesBrl: number;
        freeMonthlyCashFlowBrl: number;
        expectedFreeCashFlowThisMonthBrl: number;
        spendableNowFreeBrl: number;
        monthlyDirectExpensesBrl: number;
        monthlyCreditCardInvoiceBrl: number;
        monthlySubscriptionsBrl: number;
        upcomingSubscriptionsThisMonthBrl: number;
        remainingBudgetAfterProjectionBrl: number;
        monthProgressPct: number;
        expenseCommitmentPct: number;
        savingsRatePct: number;
        projectedSavingsRatePct: number;
        spendableNowCoversMonthExpenses: boolean;
        spendableNowFreeRatioOfIncomePct: number | null;
        directExpensesSharePct: number;
        creditCardInvoiceSharePct: number;
        creditCardToIncomePct: number;
        subscriptionsShareOfIncomePct: number;
        healthStatus: 'excelente' | 'saudavel' | 'atencao' | 'critico';
        lastMonthSummary: {
            monthLabel: string;
            incomesBrl: number;
            expensesBrl: number;
            freeCashFlowBrl: number;
        } | null;
    };
    subscriptionsSummary: SubscriptionsSummary;
    weight2_trendAndNext3MonthsForecast: {
        forecastEngine: 'postgres-statistical-ml' | 'local-3m-fallback';
        currentMonthProjectedSpendBrl: number;
        baselineMonthlyTotalSpendBrl: number;
        typicalMonthlyDiscretionarySpendBrl: number;
        linearSlopeBrlPerMonth: number;
        currentMonthProjectedCommitmentPct: number;
        vsLast3MonthsAvgSpendPct: number | null;
        spendingPaceStatus: 'abaixo_do_ritmo' | 'no_ritmo' | 'acelerado';
        linearTrendDirection: 'subindo' | 'estavel' | 'caindo';
        linearTrendSlopePctOfIncomePerMonth: number;
        typicalMonthlyDiscretionaryPctOfIncome: number;
        categoryAnomalies: CategoryAnomalyRatio[];
        next3MonthsForecast: MonthlyForecastPoint[];
    };
    weight3_wealthGoalsAndInvestments: {
        vaultConnected: boolean;
        totalWealthBrl: number | null;
        fixedIncomeTotalBrl: number | null;
        composingBalanceTotalBrl: number | null;
        isolatedReservesTotalBrl: number | null;
        lockedUntilMaturityTotalBrl: number | null;
        variableIncomeAndCryptoTotalBrl: number | null;
        composingBalanceShareOfFixedPct: number;
        isolatedReservesShareOfFixedPct: number;
        lockedUntilMaturityShareOfFixedPct: number;
        fixedIncomePct: number;
        variableIncomeAndCryptoPct: number;
        variableBreakdownPct: Partial<Record<AssetClass, number>>;
        cryptoShareOfWealthPct: number;
        averageCdiPct: number | null;
        estimatedMonthlyPassiveYieldBrl: number;
        activeGoalsAvgProgressPct: number | null;
    };
    weight4_safetyBufferContextOnly: {
        dailyLiquidReservesBrl: number | null;
        emergencyRunwayMonths: number | null;
        rule: string;
    };
    topExpenseCategoriesPct: CategoryExpenseRatio[];
}

export interface FutureMonthCommittedInput {
    monthLabel: string;
    committedInstallments: number;
}

export interface PostgresStatisticalMlStats {
    medianMonthlyTotalSpend: number;
    medianMonthlyDiscretionarySpend: number;
    linearSlopeBrlPerMonth: number;
    linearNextMonthForecastBrl: number;
    categoryAnomalies: CategoryAnomalyRatio[];
}

export interface LocalDiagnosticInput {
    monthlyIncomes: number;
    lastMonthIncome?: number;
    lastMonthExpenses?: number;
    lastMonthLabel?: string;
    avgMonthlyIncomeLast3m?: number;
    monthlyExpenses: number;
    monthlyDirectExpenses: number;
    monthlyCreditCardInvoice: number;
    monthlySubscriptions: number;
    subscriptions?: Array<{
        plan_name: string;
        monthly_price: number;
        cycle?: 'monthly' | 'yearly';
        billing_day?: number;
        card_nickname?: string;
        active?: boolean;
    }>;
    currentDayOfMonth?: number;
    categoryTotals: Record<string, number>;
    last3MonthsAvgTotalSpend: number;
    last3MonthsAvgDiscretionarySpend: number;
    next3MonthsCommitted: FutureMonthCommittedInput[];
    monthDayProgressPct: number;
    postgresMlStats?: PostgresStatisticalMlStats | null;
    isVaultUnlocked: boolean;
    piggybanks: Piggybank[];
    variableAssets: VariableAsset[];
    financialGoals?: Array<{ target_amount?: number; current_amount?: number; status?: string }>;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildZeroKnowledgeDiagnostics(input: LocalDiagnosticInput): {
    anonymizedProfile: AnonymizedFinancialProfile;
    localInsights: string[];
} {
    const inc = Math.max(0, Number(input.monthlyIncomes) || 0);
    const lastInc = Math.max(0, Number(input.lastMonthIncome) || 0);
    const lastExp = Math.max(0, Number(input.lastMonthExpenses) || 0);
    const avgInc3m = Math.max(0, Number(input.avgMonthlyIncomeLast3m) || 0);
    const exp = Math.max(0, Number(input.monthlyExpenses) || 0);
    const directExp = Math.max(0, Number(input.monthlyDirectExpenses) || 0);
    const cardExp = Math.max(0, Number(input.monthlyCreditCardInvoice) || 0);
    const subs = Math.max(0, Number(input.monthlySubscriptions) || 0);
    const monthProgressPct = Math.max(1, Math.min(100, round1(input.monthDayProgressPct || 50)));
    const currentDay = typeof input.currentDayOfMonth === 'number'
        ? input.currentDayOfMonth
        : (monthProgressPct >= 100 ? 31 : monthProgressPct <= 5 ? 0 : new Date().getDate());

    // Resumo detalhado das assinaturas ativas: separa o que já caiu este mês do que ainda vai vencer
    const activeSubs = (input.subscriptions || []).filter(s => s.active !== false);
    const subItems: SubscriptionItemDiagnostic[] = activeSubs.map(s => {
        const monthlyPrice = s.cycle === 'yearly'
            ? round2((Number(s.monthly_price) || 0) / 12)
            : round2(Number(s.monthly_price) || 0);
        const billingDay = Math.max(1, Math.min(31, Number(s.billing_day) || 1));
        const statusThisMonth: 'ja_cobrada' | 'a_vencer' =
            monthProgressPct >= 100
                ? 'ja_cobrada'
                : currentDay >= billingDay
                    ? 'ja_cobrada'
                    : 'a_vencer';
        return {
            planName: s.plan_name || 'Assinatura',
            monthlyPriceBrl: monthlyPrice,
            billingDay,
            cardNickname: s.card_nickname || null,
            statusThisMonth
        };
    }).sort((a, b) => a.billingDay - b.billingDay);

    const alreadyBilledSubs = round2(
        subItems.filter(s => s.statusThisMonth === 'ja_cobrada').reduce((acc, s) => acc + s.monthlyPriceBrl, 0)
    );
    const upcomingSubs = subItems.length > 0
        ? round2(subItems.filter(s => s.statusThisMonth === 'a_vencer').reduce((acc, s) => acc + s.monthlyPriceBrl, 0))
        : (monthProgressPct >= 100 ? 0 : round2(subs));
    const totalSubsEffective = subItems.length > 0 ? round2(alreadyBilledSubs + upcomingSubs) : round2(subs);

    // No início do mês (ex.: dias 1 a 10, antes do 5º dia útil), o salário ainda pode não ter sido lançado.
    // Usamos a renda típica (média 3m ou mês passado) como referência para não distorcer projeções futuras.
    const typicalIncome = avgInc3m > 0 ? avgInc3m : lastInc;
    const salaryLikelyPendingThisMonth = monthProgressPct <= 35 && typicalIncome > 0 && inc < typicalIncome * 0.5;
    const refInc = salaryLikelyPendingThisMonth ? typicalIncome : (inc > 0 ? inc : typicalIncome);

    const expenseCommitmentPct = refInc > 0 ? round1((exp / refInc) * 100) : (exp > 0 ? 100 : 0);
    const savingsRatePct = refInc > 0 ? round1(((refInc - exp) / refInc) * 100) : 0;
    const directExpensesSharePct = exp > 0 ? round1((directExp / exp) * 100) : 0;
    const creditCardInvoiceSharePct = exp > 0 ? round1((cardExp / exp) * 100) : 0;
    const creditCardToIncomePct = refInc > 0 ? round1((cardExp / refInc) * 100) : 0;
    const subscriptionsShareOfIncomePct = refInc > 0 ? round1((subs / refInc) * 100) : 0;

    let healthStatus: 'excelente' | 'saudavel' | 'atencao' | 'critico' = 'saudavel';
    if (savingsRatePct >= 30) healthStatus = 'excelente';
    else if (savingsRatePct >= 15) healthStatus = 'saudavel';
    else if (savingsRatePct >= 0) healthStatus = 'atencao';
    else healthStatus = 'critico';

    // Top 5 categorias de despesa em R$ e %
    const totalCatSum = Object.values(input.categoryTotals).reduce((a, b) => a + b, 0);
    const topExpenseCategoriesPct: CategoryExpenseRatio[] = totalCatSum > 0
        ? Object.entries(input.categoryTotals)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([category, val]) => ({
                category,
                amountBrl: round2(val),
                sharePct: round1((val / totalCatSum) * 100)
            }))
        : [];

    // Caixinhas separadas por papel: compõe saldo (disponível agora) vs. reserva isolada vs. travada
    let fixedIncomeTotal = 0;
    let composingBalanceTotal = 0;
    let isolatedReservesTotal = 0;
    let dailyLiquidTotal = 0;
    let lockedMaturityTotal = 0;
    let cdiWeightedSum = 0;
    let cdiWeightBase = 0;
    let goalProgressSum = 0;
    let goalProgressCount = 0;

    if (input.isVaultUnlocked) {
        for (const p of input.piggybanks) {
            const amt = Math.max(0, Number(p.current_amount) || 0);
            const target = Math.max(0, Number(p.target_amount) || 0);
            fixedIncomeTotal += amt;

            if (p.composes_balance) {
                composingBalanceTotal += amt;
            } else {
                isolatedReservesTotal += amt;
            }

            if (p.liquidity === 'maturity') {
                lockedMaturityTotal += amt;
            } else {
                dailyLiquidTotal += amt;
            }

            if ((p.indexer || 'CDI') === 'CDI' && amt > 0) {
                cdiWeightedSum += amt * Number(p.rate_value || 100);
                cdiWeightBase += amt;
            }

            if (target > 0) {
                goalProgressSum += Math.min(100, (amt / target) * 100);
                goalProgressCount += 1;
            }
        }
    }

    const varByClass: Record<AssetClass, number> = {
        ACAO: 0,
        FII: 0,
        ETF: 0,
        CRIPTO: 0,
        BDR: 0
    };
    let variableTotal = 0;
    if (input.isVaultUnlocked) {
        for (const a of input.variableAssets) {
            const pos = Math.max(0, Number(a.quantity || 0) * Number(a.current_price || 0));
            variableTotal += pos;
            const cls = a.asset_class || 'ACAO';
            varByClass[cls] = (varByClass[cls] || 0) + pos;
        }
    }

    const totalWealth = fixedIncomeTotal + variableTotal;
    const fixedIncomePct = totalWealth > 0 ? round1((fixedIncomeTotal / totalWealth) * 100) : 0;
    const variableIncomeAndCryptoPct = totalWealth > 0 ? round1((variableTotal / totalWealth) * 100) : 0;
    const cryptoShareOfWealthPct = totalWealth > 0 ? round1((varByClass.CRIPTO / totalWealth) * 100) : 0;

    const variableBreakdownPct: Partial<Record<AssetClass, number>> = {};
    if (totalWealth > 0) {
        (Object.keys(varByClass) as AssetClass[]).forEach(cls => {
            if (varByClass[cls] > 0) {
                variableBreakdownPct[cls] = round1((varByClass[cls] / totalWealth) * 100);
            }
        });
    }

    const composingBalanceShareOfFixedPct = fixedIncomeTotal > 0 ? round1((composingBalanceTotal / fixedIncomeTotal) * 100) : 0;
    const isolatedReservesShareOfFixedPct = fixedIncomeTotal > 0 ? round1((isolatedReservesTotal / fixedIncomeTotal) * 100) : 0;
    const lockedUntilMaturityShareOfFixedPct = fixedIncomeTotal > 0 ? round1((lockedMaturityTotal / fixedIncomeTotal) * 100) : 0;
    const averageCdiPct = cdiWeightBase > 0 ? round1(cdiWeightedSum / cdiWeightBase) : null;
    // Estimativa líquida mensal aproximada dos cofrinhos (~0.92% a.m. líquido para 100% CDI)
    const effectiveCdiMult = (averageCdiPct || 100) / 100;
    const estimatedMonthlyPassiveYieldBrl = round2(fixedIncomeTotal * 0.0085 * effectiveCdiMult);
    const activeGoalsAvgProgressPct = goalProgressCount > 0 ? round1(goalProgressSum / goalProgressCount) : null;

    // Peso 1: Saldo disponível esperado no mês (usa renda de referência no início do mês antes do 5º dia útil para não gerar falso "caixa negativo")
    const spendableNowFree = refInc + composingBalanceTotal - exp;
    const spendableNowCoversMonthExpenses = spendableNowFree >= 0;
    const spendableNowFreeRatioOfIncomePct = refInc > 0 ? round1((spendableNowFree / refInc) * 100) : null;

    // Peso 2: Tendência de consumo (prioriza motor estatístico do PostgreSQL: Mediana + Regressão Linear regr_slope + Z-Score)
    const pgMl = input.postgresMlStats || null;
    const forecastEngine: 'postgres-statistical-ml' | 'local-3m-fallback' = pgMl ? 'postgres-statistical-ml' : 'local-3m-fallback';

    const baselineTotalSpend = pgMl && pgMl.medianMonthlyTotalSpend > 0
        ? pgMl.medianMonthlyTotalSpend
        : Math.max(0, Number(input.last3MonthsAvgTotalSpend) || 0);

    const baselineDiscretionarySpend = pgMl && pgMl.medianMonthlyDiscretionarySpend > 0
        ? pgMl.medianMonthlyDiscretionarySpend
        : Math.max(0, Number(input.last3MonthsAvgDiscretionarySpend) || 0);

    const linearSlopeBrl = pgMl ? Number(pgMl.linearSlopeBrlPerMonth || 0) : 0;
    const linearTrendSlopePctOfIncomePerMonth = refInc > 0 ? round1((linearSlopeBrl / refInc) * 100) : 0;
    let linearTrendDirection: 'subindo' | 'estavel' | 'caindo' = 'estavel';
    if (linearTrendSlopePctOfIncomePerMonth >= 3) linearTrendDirection = 'subindo';
    else if (linearTrendSlopePctOfIncomePerMonth <= -3) linearTrendDirection = 'caindo';

    const categoryAnomalies: CategoryAnomalyRatio[] = pgMl?.categoryAnomalies || [];

    // Projeção de fechamento do mês atual:
    // Garante que nunca fique abaixo do já gasto + assinaturas que ainda vão vencer neste mês.
    const committedFloorThisMonth = exp + upcomingSubs;
    const rawProjectedMonthSpend = monthProgressPct >= 20
        ? Math.max(committedFloorThisMonth, exp / (monthProgressPct / 100))
        : (baselineTotalSpend > 0 ? Math.max(committedFloorThisMonth, baselineTotalSpend) : committedFloorThisMonth);
    const currentMonthProjectedCommitmentPct = refInc > 0 ? round1((rawProjectedMonthSpend / refInc) * 100) : expenseCommitmentPct;
    const projectedSavingsRatePct = refInc > 0 ? round1(((refInc - rawProjectedMonthSpend) / refInc) * 100) : 0;
    const upcomingSubsPctOfIncome = refInc > 0 ? round1((upcomingSubs / refInc) * 100) : 0;

    const vsLast3MonthsAvgSpendPct = baselineTotalSpend > 0
        ? round1(((rawProjectedMonthSpend - baselineTotalSpend) / baselineTotalSpend) * 100)
        : null;

    let spendingPaceStatus: 'abaixo_do_ritmo' | 'no_ritmo' | 'acelerado' = 'no_ritmo';
    if (expenseCommitmentPct > monthProgressPct + 12) spendingPaceStatus = 'acelerado';
    else if (expenseCommitmentPct < monthProgressPct - 15) spendingPaceStatus = 'abaixo_do_ritmo';

    const typicalMonthlyDiscretionaryPctOfIncome = refInc > 0 ? round1((baselineDiscretionarySpend / refInc) * 100) : 0;

    const next3MonthsForecast: MonthlyForecastPoint[] = (input.next3MonthsCommitted || []).map((m, idx) => {
        const committed = Math.max(0, Number(m.committedInstallments) || 0) + subs;
        // Aplica mediana de consumo avulso + ajuste suave da inclinação da regressão linear (regr_slope)
        const slopeAdj = Math.max(-baselineDiscretionarySpend * 0.3, Math.min(baselineDiscretionarySpend * 0.4, linearSlopeBrl * (idx + 1) * 0.35));
        const projectedTotal = committed + Math.max(0, baselineDiscretionarySpend + slopeAdj);
        const committedPctOfIncome = refInc > 0 ? round1((committed / refInc) * 100) : 0;
        const projectedTotalSpendPctOfIncome = refInc > 0 ? round1((projectedTotal / refInc) * 100) : 0;
        const projectedSavingsPct = refInc > 0 ? round1(((refInc - projectedTotal) / refInc) * 100) : 0;
        return {
            monthLabel: m.monthLabel,
            committedAmountBrl: round2(committed),
            projectedTotalSpendBrl: round2(projectedTotal),
            projectedSavingsBrl: round2(refInc - projectedTotal),
            committedPctOfIncome,
            projectedTotalSpendPctOfIncome,
            projectedSavingsPct
        };
    });

    // Peso 4: Colchão de reserva (calculado sobre a mediana/média de gastos para ser mais realista)
    const monthlyCostBase = baselineTotalSpend > 0 ? baselineTotalSpend : exp;
    const emergencyRunwayMonths = input.isVaultUnlocked && monthlyCostBase > 0
        ? round1(dailyLiquidTotal / monthlyCostBase)
        : null;

    const lastMonthSummary = (lastInc > 0 || lastExp > 0)
        ? {
            monthLabel: input.lastMonthLabel || 'Mês anterior',
            incomesBrl: round2(lastInc),
            expensesBrl: round2(lastExp),
            freeCashFlowBrl: round2(lastInc - lastExp)
        }
        : null;

    const anonymizedProfile: AnonymizedFinancialProfile = {
        privacyMode: 'anonymized-financial-values-no-pii',
        note: 'Sem dados pessoais identificáveis (sem CPF, e-mail, telefone ou credenciais). Valores em R$ e proporções financeiras reais incluídos para consultoria precisa.',
        weight1_immediateCashAndCurrentMonth: {
            monthlyIncomesBrl: round2(inc),
            expectedMonthlyIncomeBrl: round2(refInc),
            salaryLikelyPendingThisMonth,
            monthlyExpensesBrl: round2(exp),
            freeMonthlyCashFlowBrl: salaryLikelyPendingThisMonth ? round2(refInc - exp) : round2(inc - exp),
            expectedFreeCashFlowThisMonthBrl: round2(refInc - exp),
            spendableNowFreeBrl: round2(spendableNowFree),
            monthlyDirectExpensesBrl: round2(directExp),
            monthlyCreditCardInvoiceBrl: round2(cardExp),
            monthlySubscriptionsBrl: totalSubsEffective,
            upcomingSubscriptionsThisMonthBrl: upcomingSubs,
            remainingBudgetAfterProjectionBrl: round2(refInc - rawProjectedMonthSpend),
            monthProgressPct,
            expenseCommitmentPct,
            savingsRatePct,
            projectedSavingsRatePct,
            spendableNowCoversMonthExpenses,
            spendableNowFreeRatioOfIncomePct,
            directExpensesSharePct,
            creditCardInvoiceSharePct,
            creditCardToIncomePct,
            subscriptionsShareOfIncomePct,
            healthStatus,
            lastMonthSummary
        },
        subscriptionsSummary: {
            activeCount: subItems.length,
            monthlyTotalBrl: totalSubsEffective,
            alreadyBilledThisMonthBrl: alreadyBilledSubs,
            upcomingThisMonthBrl: upcomingSubs,
            upcomingPctOfIncome: upcomingSubsPctOfIncome,
            items: subItems
        },
        weight2_trendAndNext3MonthsForecast: {
            forecastEngine,
            currentMonthProjectedSpendBrl: round2(rawProjectedMonthSpend),
            baselineMonthlyTotalSpendBrl: round2(baselineTotalSpend),
            typicalMonthlyDiscretionarySpendBrl: round2(baselineDiscretionarySpend),
            linearSlopeBrlPerMonth: round2(linearSlopeBrl),
            currentMonthProjectedCommitmentPct,
            vsLast3MonthsAvgSpendPct,
            spendingPaceStatus,
            linearTrendDirection,
            linearTrendSlopePctOfIncomePerMonth,
            typicalMonthlyDiscretionaryPctOfIncome,
            categoryAnomalies,
            next3MonthsForecast
        },
        weight3_wealthGoalsAndInvestments: {
            vaultConnected: input.isVaultUnlocked,
            totalWealthBrl: input.isVaultUnlocked ? round2(totalWealth) : null,
            fixedIncomeTotalBrl: input.isVaultUnlocked ? round2(fixedIncomeTotal) : null,
            composingBalanceTotalBrl: input.isVaultUnlocked ? round2(composingBalanceTotal) : null,
            isolatedReservesTotalBrl: input.isVaultUnlocked ? round2(isolatedReservesTotal) : null,
            lockedUntilMaturityTotalBrl: input.isVaultUnlocked ? round2(lockedMaturityTotal) : null,
            variableIncomeAndCryptoTotalBrl: input.isVaultUnlocked ? round2(variableTotal) : null,
            composingBalanceShareOfFixedPct,
            isolatedReservesShareOfFixedPct,
            lockedUntilMaturityShareOfFixedPct,
            fixedIncomePct,
            variableIncomeAndCryptoPct,
            variableBreakdownPct,
            cryptoShareOfWealthPct,
            averageCdiPct,
            estimatedMonthlyPassiveYieldBrl,
            activeGoalsAvgProgressPct
        },
        weight4_safetyBufferContextOnly: {
            dailyLiquidReservesBrl: input.isVaultUnlocked ? round2(dailyLiquidTotal) : null,
            emergencyRunwayMonths,
            rule: 'NUNCA use a reserva isolada como justificativa para aprovar compras de consumo quando o Peso 1 ou Peso 2 estiverem apertados.'
        },
        topExpenseCategoriesPct
    };

    // Motor Determinístico Local de Insights (100% offline)
    const localInsights: string[] = [];

    if (inc > 0) {
        if (savingsRatePct >= 25) {
            localInsights.push(`Fluxo do mês saudável: você está poupando ${savingsRatePct}% da renda até aqui.`);
        } else if (savingsRatePct >= 10) {
            localInsights.push(`Você está poupando ${savingsRatePct}% da renda este mês (projeção de fechamento: ${currentMonthProjectedCommitmentPct}% comprometido).`);
        } else if (savingsRatePct >= 0) {
            localInsights.push(`Atenção no mês: gastos já consomem ${expenseCommitmentPct}% da renda (sobra atual de apenas ${savingsRatePct}%).`);
        } else {
            localInsights.push(`Alerta: saídas já superaram as entradas em ${Math.abs(savingsRatePct)}% neste mês.`);
        }

        if (creditCardToIncomePct >= 38) {
            localInsights.push(`Fatura do cartão já consome ${creditCardToIncomePct}% da sua renda mensal (${creditCardInvoiceSharePct}% das saídas). Evite empilhar novos parcelamentos.`);
        }

        const heaviestFuture = [...next3MonthsForecast].sort((a, b) => b.projectedTotalSpendPctOfIncome - a.projectedTotalSpendPctOfIncome)[0];
        if (heaviestFuture && heaviestFuture.projectedTotalSpendPctOfIncome >= 80) {
            localInsights.push(`Tendência futura apertada em ${heaviestFuture.monthLabel}: já há ${heaviestFuture.committedPctOfIncome}% comprometido e projeção total de ${heaviestFuture.projectedTotalSpendPctOfIncome}% da renda.`);
        }
    }

    if (topExpenseCategoriesPct.length > 0 && topExpenseCategoriesPct[0]!.sharePct >= 35) {
        localInsights.push(`Concentração alta: "${topExpenseCategoriesPct[0]!.category}" representa ${topExpenseCategoriesPct[0]!.sharePct}% das despesas do mês.`);
    }

    for (const anom of categoryAnomalies.slice(0, 2)) {
        localInsights.push(
            `Anomalia estatística (Z-score ${anom.zScore}σ): "${anom.category}" está +${anom.aboveHistoricalMedianPct}% acima da sua mediana histórica.`
        );
    }

    if (subscriptionsShareOfIncomePct >= 8) {
        localInsights.push(`Assinaturas ativas consomem ${subscriptionsShareOfIncomePct}% da renda mensal.`);
    }

    if (input.isVaultUnlocked && emergencyRunwayMonths !== null) {
        if (emergencyRunwayMonths < 6) {
            localInsights.push(`Reserva de emergência cobre ${emergencyRunwayMonths} meses do seu custo de vida — priorize chegar a 6 meses antes de aumentar risco.`);
        } else {
            localInsights.push(`Colchão de emergência sólido (${emergencyRunwayMonths} meses), mas mantenha compras do dia a dia dentro do orçamento mensal.`);
        }
    }

    return { anonymizedProfile, localInsights };
}

export interface MentionedPurchaseImpact {
    detectedAmountBrl: number;
    detectedItemsCount: number;
    detectedInstallments: number;
    fitsInProjectedMonthBudget: boolean;
    projectedRemainingAfterPurchaseBrl: number;
    shareOfProjectedRemainingBudgetPct: number | null;
    fitsInMonthlyFreeCashFlow: boolean;
    fitsInSpendableNow: boolean;
    shareOfMonthlyFreeCashFlowPct: number | null;
    shareOfSpendableNowPct: number | null;
    shareOfMonthlyIncomePct: number | null;
    shareOfIsolatedReservesPct: number | null;
}

const parseBrazilianNumber = (raw: string): number => {
    const clean = raw.trim().replace(/\s+/g, '');
    if (clean.includes(',') && clean.includes('.')) {
        return parseFloat(clean.replace(/\./g, '').replace(',', '.'));
    }
    if (clean.includes(',')) {
        return parseFloat(clean.replace(',', '.'));
    }
    if (/^\d{1,3}(\.\d{3})+$/.test(clean)) {
        return parseFloat(clean.replace(/\./g, ''));
    }
    return parseFloat(clean);
};

// Detecta UM OU VÁRIOS valores monetários na frase do usuário (ex: "beca de 300 reais e cartão sd de 300 reais" -> 600)
// e calcula localmente o impacto percentual sobre sobra do mês, saldo disponível agora e reserva isolada.
export function extractMentionedPurchaseImpact(
    text: string,
    context: {
        monthlyIncomes: number;
        freeMonthlyCashFlow: number;
        remainingBudgetAfterProjection?: number;
        spendableNowFree: number;
        isolatedReserves: number | null;
    }
): MentionedPurchaseImpact | null {
    if (!text || !text.trim()) return null;

    let installments = 1;
    const instMatch = text.match(/\b(\d{1,2})\s*(?:x|vezes|parcelas?)\b/i);
    if (instMatch?.[1]) {
        const parsedInst = parseInt(instMatch[1], 10);
        if (parsedInst >= 1 && parsedInst <= 48) {
            installments = parsedInst;
        }
    }

    // Formato "10x de 150"
    const perInstMatch = text.match(/\b\d{1,2}\s*(?:x|vezes|parcelas?)\s*(?:de\s*)?(?:R\$\s*)?(\d+(?:[.,]\d{1,3})*(?:,\d{1,2})?)/i);
    let totalAmount = 0;
    let itemsCount = 0;

    if (perInstMatch?.[1] && installments > 1) {
        const instVal = parseBrazilianNumber(perInstMatch[1]);
        if (!Number.isNaN(instVal) && instVal > 0) {
            totalAmount = Math.round(instVal * installments * 100) / 100;
            itemsCount = 1;
        }
    }

    // Soma TODAS as ocorrências de valores monetários mencionados na mensagem (ex: "300 reais ... 300 reais" = 600)
    if (totalAmount <= 0) {
        const combinedRx = /(?:R\$\s*(\d+(?:[.,]\d{1,3})*(?:,\d{1,2})?))|(?:(\d+(?:[.,]\d{1,3})*(?:,\d{1,2})?)\s*(?:reais|real|conto|pila)\b)|(?:(?:de|por|custa|custando|valor(?:\s+de)?)\s+(?:R\$\s*)?(\d+(?:[.,]\d{1,3})*(?:,\d{1,2})?)\b)/gi;
        const matches = [...text.matchAll(combinedRx)];
        for (const m of matches) {
            const rawNum = m[1] || m[2] || m[3];
            if (!rawNum) continue;
            const val = parseBrazilianNumber(rawNum);
            if (!Number.isNaN(val) && val > 0) {
                totalAmount += val;
                itemsCount += 1;
            }
        }
        totalAmount = Math.round(totalAmount * 100) / 100;
    }

    if (totalAmount <= 0) return null;

    const monthlyHit = totalAmount / installments;
    const freeFlow = Number(context.freeMonthlyCashFlow || 0);
    const projectedRemaining = typeof context.remainingBudgetAfterProjection === 'number'
        ? context.remainingBudgetAfterProjection
        : freeFlow;
    const spendable = Number(context.spendableNowFree || 0);
    const income = Number(context.monthlyIncomes || 0);
    const isolated = context.isolatedReserves;

    return {
        detectedAmountBrl: totalAmount,
        detectedItemsCount: Math.max(1, itemsCount),
        detectedInstallments: installments,
        fitsInProjectedMonthBudget: projectedRemaining >= monthlyHit,
        projectedRemainingAfterPurchaseBrl: round2(projectedRemaining - monthlyHit),
        shareOfProjectedRemainingBudgetPct: projectedRemaining > 0 ? round1((monthlyHit / projectedRemaining) * 100) : null,
        fitsInMonthlyFreeCashFlow: freeFlow >= monthlyHit,
        fitsInSpendableNow: spendable >= monthlyHit,
        shareOfMonthlyFreeCashFlowPct: freeFlow > 0 ? round1((monthlyHit / freeFlow) * 100) : null,
        shareOfSpendableNowPct: spendable > 0 ? round1((monthlyHit / spendable) * 100) : null,
        shareOfMonthlyIncomePct: income > 0 ? round1((monthlyHit / income) * 100) : null,
        shareOfIsolatedReservesPct: isolated !== null && isolated > 0 ? round1((totalAmount / isolated) * 100) : null
    };
}
