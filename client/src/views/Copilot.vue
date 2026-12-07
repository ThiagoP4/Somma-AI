<script setup lang="ts">
    import { ref, onMounted, nextTick, computed, watch } from 'vue';
    import { storeToRefs } from 'pinia';
    import {
        PhSparkle, PhPaperPlaneTilt, PhUser,
        PhShieldCheck, PhLightning, PhArrowsClockwise, PhTrendUp, PhCreditCard, PhWallet
    } from '@phosphor-icons/vue';
    import { supabase } from '../services/supabase';
    import { useProfileStore } from '../stores/useProfileStore';
    import { usePiggybankStore } from '../stores/usePiggybankStore';
    import { useAssetsStore } from '../stores/useAssetsStore';
    import { useFilterStore } from '../stores/useFilterStore';
    import { useFinanceStore } from '../stores/useFinanceStore';
    import { useCoupleStore } from '../stores/useCoupleStore';
    import {
        buildZeroKnowledgeDiagnostics,
        extractMentionedPurchaseImpact,
        type FutureMonthCommittedInput,
        type PostgresStatisticalMlStats
    } from '../utils/financialDiagnostics';

    const profileStore = useProfileStore();
    const piggybankStore = usePiggybankStore();
    const assetsStore = useAssetsStore();
    const filterStore = useFilterStore();
    const financeStore = useFinanceStore();
    const coupleStore = useCoupleStore();
    const { selectedMonth, selectedYear } = storeToRefs(filterStore);

    const categoryTotals = ref<Record<string, number>>({});

    const promptText = ref('');
    const { copilotMessages: messages, copilotSessionId } = storeToRefs(financeStore);
    const isTyping = ref(false);
    const chatContainer = ref<HTMLElement | null>(null);

    const handleResetChat = () => {
        financeStore.resetCopilotChat();
    };

    const firstName = computed(() => {
        const raw = (profileStore.userName || '').trim();
        return raw ? raw.split(' ')[0] : 'você';
    });

    const demoEmail = String(import.meta.env.VITE_DEMO_EMAIL || '').trim().toLowerCase();
    const isDemoAccount = computed(() => {
        const currentEmail = String(profileStore.userEmail || '').trim().toLowerCase();
        return Boolean(demoEmail && currentEmail && currentEmail === demoEmail);
    });

    const totalInvestedWealth = computed(() => {
        const fixed = piggybankStore.piggybanks.reduce((acc, p) => acc + Number(p.current_amount || 0), 0);
        const variable = assetsStore.assets.reduce(
            (acc, a) => acc + Number(a.quantity || 0) * Number(a.current_price || 0),
            0
        );
        return fixed + variable;
    });

    // Contexto Financeiro Real para alimentar o Motor Zero-Knowledge (calculado localmente)
    const monthlyIncomes = ref(0);
    const lastMonthIncome = ref(0);
    const lastMonthExpenses = ref(0);
    const lastMonthLabel = ref('');
    const avgMonthlyIncomeLast3m = ref(0);
    const monthlyExpenses = ref(0);
    const monthlyDirectExpenses = ref(0);
    const monthlyCreditCardInvoice = ref(0);
    const monthlySubscriptions = ref(0);
    const last3MonthsAvgTotalSpend = ref(0);
    const last3MonthsAvgDiscretionarySpend = ref(0);
    const next3MonthsCommitted = ref<FutureMonthCommittedInput[]>([]);
    const creditCardCycles = ref<Array<{
        cardName: string;
        closingDay: number;
        dueDay: number;
        daysUntilClosing: number;
        openCyclePeriod: string;
        openCycleInvoiceBrl: number;
    }>>([]);
    const monthDayProgressPct = ref(50);
    const postgresMlStats = ref<PostgresStatisticalMlStats | null>(null);

    const PT_MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

    const loadFinancialContext = async () => {
        try {
            const selY = selectedYear.value;
            const selM = selectedMonth.value;

            // Progresso do mês (ex: dia 01/31 = 3.2%; se for mês passado = 100%, se futuro = 5%)
            const now = new Date();
            const daysInSelMonth = new Date(selY, selM + 1, 0).getDate();
            if (selY < now.getFullYear() || (selY === now.getFullYear() && selM < now.getMonth())) {
                monthDayProgressPct.value = 100;
            } else if (selY > now.getFullYear() || (selY === now.getFullYear() && selM > now.getMonth())) {
                monthDayProgressPct.value = 5;
            } else {
                monthDayProgressPct.value = Math.round((now.getDate() / daysInSelMonth) * 1000) / 10;
            }

            // Busca entradas dos últimos 6 meses + mês atual em 1 única consulta (mediana de 6 meses evita distorção por 13º ou bônus!)
            const startIncomeWindow = new Date(selY, selM - 6, 1).toISOString().split('T')[0];
            const endOfMonth = new Date(selY, selM + 1, 0).toISOString().split('T')[0];

            let incQ = supabase
                .from('fin_income')
                .select('value, date, user_id, couple_id, include_in_personal')
                .gte('date', startIncomeWindow)
                .lte('date', endOfMonth);

            if (coupleStore.isCoupleMode && coupleStore.activeCoupleId) {
                incQ = incQ.eq('couple_id', coupleStore.activeCoupleId);
            } else {
                incQ = incQ.eq('user_id', profileStore.userId);
            }

            const { data: rawInc } = await incQ;
            const allInc = ((rawInc || []) as any[]).filter(row =>
                coupleStore.matchesCurrentWorkspace(row, profileStore.userId)
            );

            // Busca uma janela de 7 meses (3 anteriores + atual + 3 futuros) em 1 única consulta
            const startWindow = new Date(selY, selM - 3, 1).toISOString().split('T')[0];
            const endWindow = new Date(selY, selM + 4, 0).toISOString().split('T')[0];

            let expQ = supabase
                .from('fin_installment')
                .select('value, dueDate, installmentNumber, fin_purchase!inner( user_id, couple_id, include_in_personal, payment_id, total_installments, usr_payment ( id_payment, nickname, method_type, closing_day ), fin_category ( description ) )')
                .gte('dueDate', startWindow)
                .lte('dueDate', endWindow);

            if (coupleStore.isCoupleMode && coupleStore.activeCoupleId) {
                expQ = expQ.eq('fin_purchase.couple_id', coupleStore.activeCoupleId);
            }

            const { data: rawExp } = await expQ;
            const allExp = ((rawExp || []) as any[]).filter(item =>
                coupleStore.matchesCurrentWorkspace(item.fin_purchase, profileStore.userId)
            );

            let directTotal = 0;
            let creditCardTotal = 0;
            const catMap: Record<string, number> = {};

            // Mapas para os últimos 3 meses (tendência) e próximos 3 meses (compromissos futuros)
            const prevKeys: string[] = [];
            for (let offset = -3; offset <= -1; offset++) {
                const d = new Date(selY, selM + offset, 1);
                prevKeys.push(`${d.getFullYear()}-${d.getMonth()}`);
            }
            const lastMonthDate = new Date(selY, selM - 1, 1);
            const lastMonthKey = `${lastMonthDate.getFullYear()}-${lastMonthDate.getMonth()}`;
            lastMonthLabel.value = `${PT_MONTH_SHORT[lastMonthDate.getMonth()]}/${String(lastMonthDate.getFullYear()).slice(-2)}`;

            const parseYearMonthKey = (rawDate?: string | null): string | null => {
                if (!rawDate) return null;
                const iso = String(rawDate).split('T')[0] || '';
                const parts = iso.split('-');
                if (parts.length === 3) {
                    const y = Number(parts[0]);
                    const m = Number(parts[1]) - 1;
                    if (!Number.isNaN(y) && !Number.isNaN(m)) return `${y}-${m}`;
                }
                const d = new Date(rawDate);
                return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${d.getMonth()}`;
            };

            const prevIncomeKeys: string[] = [];
            for (let offset = -6; offset <= -1; offset++) {
                const d = new Date(selY, selM + offset, 1);
                prevIncomeKeys.push(`${d.getFullYear()}-${d.getMonth()}`);
            }

            const prevIncomeMap: Record<string, number> = {};
            const currentMonthKey = `${selY}-${selM}`;
            let curMonthInc = 0;
            for (const row of (allInc || []) as any[]) {
                const val = Number(row.value || 0);
                const key = parseYearMonthKey(row.date);
                if (!key) continue;
                if (key === currentMonthKey) {
                    curMonthInc += val;
                } else if (prevIncomeKeys.includes(key)) {
                    prevIncomeMap[key] = (prevIncomeMap[key] || 0) + val;
                }
            }
            monthlyIncomes.value = curMonthInc;
            lastMonthIncome.value = prevIncomeMap[lastMonthKey] || 0;
            const prevIncomeValues = prevIncomeKeys
                .map(k => prevIncomeMap[k] || 0)
                .filter(v => v > 0)
                .sort((a, b) => a - b);
            if (prevIncomeValues.length > 0) {
                const mid = Math.floor(prevIncomeValues.length / 2);
                avgMonthlyIncomeLast3m.value = prevIncomeValues.length % 2 === 1
                    ? prevIncomeValues[mid]!
                    : (prevIncomeValues[mid - 1]! + prevIncomeValues[mid]!) / 2;
            } else {
                avgMonthlyIncomeLast3m.value = 0;
            }

            const prevTotalMap: Record<string, number> = {};
            const prevDiscretionaryMap: Record<string, number> = {};

            const futureMonths: Array<{ key: string; label: string; total: number }> = [];
            for (let offset = 1; offset <= 3; offset++) {
                const d = new Date(selY, selM + offset, 1);
                const key = `${d.getFullYear()}-${d.getMonth()}`;
                const label = `${PT_MONTH_SHORT[d.getMonth()]}/${String(d.getFullYear()).slice(-2)}`;
                futureMonths.push({ key, label, total: 0 });
            }

            for (const item of (allExp || []) as any[]) {
                const val = Number(item.value || 0);
                const key = parseYearMonthKey(item.dueDate);
                if (!key) continue;

                if (key === currentMonthKey) {
                    const pmt = item?.fin_purchase?.usr_payment;
                    const mType = String(pmt?.method_type || '').trim().toLowerCase();
                    const nick = String(pmt?.nickname || '').trim().toLowerCase();
                    const isDirectMethod = mType === 'pix' || mType === 'débito' || mType === 'debito' || (!mType && (nick === 'pix' || nick.startsWith('pix ')));
                    const isCreditCard = Boolean((item?.fin_purchase?.payment_id || pmt) && !isDirectMethod);
                    if (isCreditCard) {
                        creditCardTotal += val;
                    } else {
                        directTotal += val;
                    }
                    const catName = item?.fin_purchase?.fin_category?.description || 'Outros';
                    catMap[catName] = (catMap[catName] || 0) + val;
                } else if (prevKeys.includes(key)) {
                    prevTotalMap[key] = (prevTotalMap[key] || 0) + val;
                    // Gastos avulsos/rotineiros (1x ou parcela 1) para estimar consumo típico sem duplicar parcelas antigas
                    const totalInst = Number(item?.fin_purchase?.total_installments || 1);
                    if (totalInst <= 1) {
                        prevDiscretionaryMap[key] = (prevDiscretionaryMap[key] || 0) + val;
                    }
                } else {
                    const fut = futureMonths.find(f => f.key === key);
                    if (fut) {
                        fut.total += val;
                    }
                }
            }

            monthlyDirectExpenses.value = directTotal;
            monthlyCreditCardInvoice.value = creditCardTotal;
            monthlyExpenses.value = directTotal + creditCardTotal;
            categoryTotals.value = catMap;
            lastMonthExpenses.value = prevTotalMap[lastMonthKey] || 0;

            const activePrevMonths = prevKeys.filter(k => (prevTotalMap[k] || 0) > 0);
            const denom = activePrevMonths.length || 1;
            last3MonthsAvgTotalSpend.value = activePrevMonths.length > 0
                ? activePrevMonths.reduce((acc, k) => acc + (prevTotalMap[k] || 0), 0) / denom
                : 0;
            last3MonthsAvgDiscretionarySpend.value = activePrevMonths.length > 0
                ? activePrevMonths.reduce((acc, k) => acc + (prevDiscretionaryMap[k] || 0), 0) / denom
                : 0;

            next3MonthsCommitted.value = futureMonths.map(f => ({
                monthLabel: f.label,
                committedInstallments: Math.round(f.total * 100) / 100
            }));

            // Calcula o ciclo real de fatura de cada cartão de crédito (fechamento -> vencimento)
            const todayLocal = new Date();
            const fmtDayMonth = (dt: Date) =>
                `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;

            creditCardCycles.value = profileStore.creditCards.map((card: any) => {
                const closingDay = Number(card.closing_day) || 1;
                const dueDay = Number(card.due_day) || Math.min(28, closingDay + 7);

                // Se hoje já passou do dia de fechamento, a fatura aberta fecha no mês seguinte
                const targetMonthOffset = todayLocal.getDate() > closingDay ? 1 : 0;
                const closeDate = new Date(todayLocal.getFullYear(), todayLocal.getMonth() + targetMonthOffset, closingDay, 23, 59, 59);
                const startCycle = new Date(closeDate.getFullYear(), closeDate.getMonth() - 1, closingDay + 1, 0, 0, 0);
                const daysUntilClosing = Math.max(0, Math.ceil((closeDate.getTime() - todayLocal.getTime()) / (1000 * 60 * 60 * 24)));

                const openCycleSum = ((allExp || []) as any[])
                    .filter(item => Number(item?.fin_purchase?.payment_id) === Number(card.id_payment))
                    .filter(item => {
                        const iso = String(item.dueDate || '').split('T')[0] || '';
                        const p = iso.split('-');
                        if (p.length !== 3) return false;
                        const dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12, 0, 0);
                        return dt >= startCycle && dt <= closeDate;
                    })
                    .reduce((acc, item) => acc + Number(item.value || 0), 0);

                return {
                    cardName: card.nickname || 'Cartão',
                    closingDay,
                    dueDay,
                    daysUntilClosing,
                    openCyclePeriod: `${fmtDayMonth(startCycle)} a ${fmtDayMonth(closeDate)}`,
                    openCycleInvoiceBrl: Math.round(openCycleSum * 100) / 100
                };
            });

            // Lê assinaturas ativas via useFinanceStore (opt_subscription)
            await financeStore.fetchSubscriptions();
            monthlySubscriptions.value = financeStore.activeMonthlySubscriptionsTotal;

            // Tenta carregar estatística ML nativa do PostgreSQL (Mediana + Regressão Linear regr_slope + Z-Score)
            try {
                const { data: mlData, error: mlErr } = await supabase.rpc('get_user_spending_ml_stats', {
                    p_year: selY,
                    p_month: selM + 1
                });
                if (!mlErr && mlData) {
                    postgresMlStats.value = mlData as PostgresStatisticalMlStats;
                } else {
                    postgresMlStats.value = null;
                }
            } catch {
                postgresMlStats.value = null;
            }

            await Promise.all([
                piggybankStore.fetchPiggybanks(),
                assetsStore.fetchAssets()
            ]);
        } catch (e) {
            console.error('Erro ao carregar contexto do Copilot:', e);
        }
    };

    watch([selectedMonth, selectedYear, () => coupleStore.workspaceVersion], async () => {
        if (profileStore.userId) {
            await loadFinancialContext();
        }
    });

    const freeMonthlyCashFlow = computed(() => {
        return monthlyIncomes.value - monthlyExpenses.value;
    });

    const composingVaultBalance = computed(() => {
        return piggybankStore.piggybanks
            .filter(p => p.composes_balance)
            .reduce((acc, p) => acc + Number(p.current_amount || 0), 0);
    });

    const isolatedLiquidReserves = computed(() => {
        return piggybankStore.piggybanks
            .filter(p => !p.composes_balance && p.liquidity !== 'maturity')
            .reduce((acc, p) => acc + Number(p.current_amount || 0), 0);
    });

    const spendableNowFree = computed(() => {
        return freeMonthlyCashFlow.value + composingVaultBalance.value;
    });

    onMounted(async () => {
        if (!profileStore.userId) {
            await profileStore.fetchProfileData();
        }
        await loadFinancialContext();

        // Remove a mensagem genérica antiga se era a única mensagem salva na sessão
        if (messages.value.length === 1 && messages.value[0]?.role === 'ai' && messages.value[0].content.startsWith('Olá! Sou o Somma Copilot.')) {
            messages.value = [];
        }

        await nextTick();
        if (chatContainer.value) {
            chatContainer.value.scrollTop = chatContainer.value.scrollHeight;
        }
    });

    // Motor de Diagnóstico Local (100% Zero-Knowledge com 4 níveis de peso + tendência de consumo)
    const localDiagnostics = computed(() =>
        buildZeroKnowledgeDiagnostics({
            monthlyIncomes: monthlyIncomes.value,
            lastMonthIncome: lastMonthIncome.value,
            lastMonthExpenses: lastMonthExpenses.value,
            lastMonthLabel: lastMonthLabel.value,
            avgMonthlyIncomeLast3m: avgMonthlyIncomeLast3m.value,
            monthlyExpenses: monthlyExpenses.value,
            monthlyDirectExpenses: monthlyDirectExpenses.value,
            monthlyCreditCardInvoice: monthlyCreditCardInvoice.value,
            monthlySubscriptions: monthlySubscriptions.value,
            subscriptions: financeStore.subscriptions,
            currentDayOfMonth: (() => {
                const now = new Date();
                if (selectedYear.value < now.getFullYear() || (selectedYear.value === now.getFullYear() && selectedMonth.value < now.getMonth())) {
                    return 31;
                }
                if (selectedYear.value > now.getFullYear() || (selectedYear.value === now.getFullYear() && selectedMonth.value > now.getMonth())) {
                    return 0;
                }
                return now.getDate();
            })(),
            categoryTotals: categoryTotals.value,
            last3MonthsAvgTotalSpend: last3MonthsAvgTotalSpend.value,
            last3MonthsAvgDiscretionarySpend: last3MonthsAvgDiscretionarySpend.value,
            next3MonthsCommitted: next3MonthsCommitted.value,
            monthDayProgressPct: monthDayProgressPct.value,
            postgresMlStats: postgresMlStats.value,
            isVaultUnlocked: true,
            piggybanks: piggybankStore.piggybanks,
            variableAssets: assetsStore.assets,
            financialGoals: profileStore.financialGoals
        })
    );

    const buildFinancialSnapshotPayload = (userMessageText = '') => {
        const w1 = localDiagnostics.value.anonymizedProfile.weight1_immediateCashAndCurrentMonth;
        const mentionedPurchaseImpact = extractMentionedPurchaseImpact(userMessageText, {
            monthlyIncomes: monthlyIncomes.value,
            freeMonthlyCashFlow: freeMonthlyCashFlow.value,
            remainingBudgetAfterProjection: w1.remainingBudgetAfterProjectionBrl,
            spendableNowFree: spendableNowFree.value,
            isolatedReserves: isolatedLiquidReserves.value
        });

        return {
            ...localDiagnostics.value.anonymizedProfile,
            creditCardCycles: creditCardCycles.value,
            ...(mentionedPurchaseImpact ? { mentionedPurchaseImpact } : {})
        };
    };

    const formatBrl = (val: number) =>
        new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

    const runOfflineDiagnosticInChat = async () => {
        const diag = localDiagnostics.value;
        const p = diag.anonymizedProfile;
        const w1 = p.weight1_immediateCashAndCurrentMonth;
        const w2 = p.weight2_trendAndNext3MonthsForecast;
        const w3 = p.weight3_wealthGoalsAndInvestments;
        const w4 = p.weight4_safetyBufferContextOnly;

        const forecastLines = w2.next3MonthsForecast.length > 0
            ? w2.next3MonthsForecast.map(m =>
                `- **${m.monthLabel}:** ${formatBrl(m.committedAmountBrl)} já comprometido (${m.committedPctOfIncome}%) • **tendência total: ${formatBrl(m.projectedTotalSpendBrl)}** (${m.projectedTotalSpendPctOfIncome}% da renda)`
            ).join('\n')
            : '- Sem dados futuros cadastrados ainda.';

        const topCats = p.topExpenseCategoriesPct.length > 0
            ? p.topExpenseCategoriesPct.map(c => `- **${c.category}:** ${formatBrl(c.amountBrl)} (${c.sharePct}%)`).join('\n')
            : '- Sem despesas categorizadas neste mês.';
        const tips = diag.localInsights.length > 0
            ? diag.localInsights.map(t => `- ✅ ${t}`).join('\n')
            : '- ✅ Cadastre receitas, despesas e contas para gerar recomendações.';

        messages.value.push({
            id: Date.now(),
            role: 'ai',
            content: [
                `### 📊 Resumo Financeiro do Mês`,
                ``,
                `**1. Caixa & Mês Atual (Entradas × Despesas)**`,
                `- **Entradas:** ${formatBrl(w1.monthlyIncomesBrl)} | **Despesas:** ${formatBrl(w1.monthlyExpensesBrl)} | **Sobra do Mês:** ${formatBrl(w1.freeMonthlyCashFlowBrl)} (${w1.savingsRatePct}%)`,
                `- **Gastos Diretos:** ${formatBrl(w1.monthlyDirectExpensesBrl)} (${w1.directExpensesSharePct}%) | **Fatura de Cartão:** ${formatBrl(w1.monthlyCreditCardInvoiceBrl)} (${w1.creditCardToIncomePct}% da renda)`,
                ``,
                `**2. Tendência de Consumo & Próximos 3 Meses**`,
                `- **Projeção de fechamento deste mês:** ~${formatBrl(w2.currentMonthProjectedSpendBrl)} (${w2.currentMonthProjectedCommitmentPct}% da renda)` +
                    (w2.vsLast3MonthsAvgSpendPct !== null ? ` (${w2.vsLast3MonthsAvgSpendPct >= 0 ? '+' : ''}${w2.vsLast3MonthsAvgSpendPct}% vs. média dos últimos 3 meses)` : ''),
                forecastLines,
                ``,
                `**3. Patrimônio & Reserva**`,
                w3.vaultConnected && w3.totalWealthBrl !== null
                    ? `- **Patrimônio Total:** ${formatBrl(w3.totalWealthBrl)} (${w3.fixedIncomePct}% Renda Fixa / ${w3.variableIncomeAndCryptoPct}% Variável & Cripto)`
                    : `- Carteira privada protegida no momento.`,
                w4.emergencyRunwayMonths !== null
                    ? `- **Colchão de Emergência:** ${w4.emergencyRunwayMonths} meses de custo de vida (mantido separado de compras do mês)`
                    : ``,
                ``,
                `**📌 Maiores Categorias do Mês**`,
                topCats,
                ``,
                `**💡 Diagnóstico & Próximos Passos**`,
                tips
            ].filter(Boolean).join('\n')
        });

        await nextTick();
        if (chatContainer.value) {
            chatContainer.value.scrollTop = chatContainer.value.scrollHeight;
        }
    };

    const generateLocalCopilotAnswer = (userText = '') => {
        const diag = localDiagnostics.value;
        const p = diag.anonymizedProfile;
        const w1 = p.weight1_immediateCashAndCurrentMonth;
        const w2 = p.weight2_trendAndNext3MonthsForecast;
        const impact = extractMentionedPurchaseImpact(userText, {
            monthlyIncomes: monthlyIncomes.value,
            freeMonthlyCashFlow: freeMonthlyCashFlow.value,
            remainingBudgetAfterProjection: w1.remainingBudgetAfterProjectionBrl,
            spendableNowFree: spendableNowFree.value,
            isolatedReserves: isolatedLiquidReserves.value
        });

        const lines: string[] = [
            `### 📊 Análise do Somma Copilot`,
            ``
        ];

        if (impact) {
            lines.push(
                `**📌 Impacto da compra mencionada (${formatBrl(impact.detectedAmountBrl)} em ${impact.detectedInstallments}x):**`,
                `- **Na sobra projetada do mês (${formatBrl(w1.remainingBudgetAfterProjectionBrl)}):** ${impact.shareOfProjectedRemainingBudgetPct ?? 'N/A'}% → sobraria ${formatBrl(impact.projectedRemainingAfterPurchaseBrl)} (${impact.fitsInProjectedMonthBudget ? 'cabe na projeção mensal ✅' : 'ultrapassa sua folga projetada ⚠️'})`,
                `- **Assinaturas ainda a vencer no mês:** ${formatBrl(w1.upcomingSubscriptionsThisMonthBrl)}`
            );
        }

        lines.push(
            `- **Mês atual:** Entradas de ${formatBrl(w1.monthlyIncomesBrl)}, despesas de ${formatBrl(w1.monthlyExpensesBrl)} e sobra de ${formatBrl(w1.freeMonthlyCashFlowBrl)} (${w1.savingsRatePct}% de poupança • projeção de fechamento: ${formatBrl(w2.currentMonthProjectedSpendBrl)})`,
            ...diag.localInsights.map(t => `- ✅ ${t}`)
        );

        return lines.filter(Boolean).join('\n');
    };

    const escapeHtml = (raw: string): string =>
        raw
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');

    const formatInlineMarkdown = (escapedLine: string): string =>
        escapedLine
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');

    const renderMarkdown = (raw: string): string => {
        const lines = raw.replace(/\r\n/g, '\n').split('\n');
        const htmlParts: string[] = [];
        let listType: 'ul' | 'ol' | null = null;

        const closeList = () => {
            if (listType) {
                htmlParts.push(`</${listType}>`);
                listType = null;
            }
        };

        for (const rawLine of lines) {
            const trimmed = rawLine.trim();

            if (!trimmed) {
                closeList();
                continue;
            }

            const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
            if (headingMatch) {
                closeList();
                const level = headingMatch[1]!.length <= 2 ? 'h3' : 'h4';
                htmlParts.push(`<${level}>${formatInlineMarkdown(escapeHtml(headingMatch[2]!))}</${level}>`);
                continue;
            }

            const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
            if (ulMatch) {
                if (listType !== 'ul') {
                    closeList();
                    listType = 'ul';
                    htmlParts.push('<ul>');
                }
                htmlParts.push(`<li>${formatInlineMarkdown(escapeHtml(ulMatch[1]!))}</li>`);
                continue;
            }

            const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
            if (olMatch) {
                if (listType !== 'ol') {
                    closeList();
                    listType = 'ol';
                    htmlParts.push('<ol>');
                }
                htmlParts.push(`<li>${formatInlineMarkdown(escapeHtml(olMatch[1]!))}</li>`);
                continue;
            }

            closeList();
            htmlParts.push(`<p>${formatInlineMarkdown(escapeHtml(trimmed))}</p>`);
        }

        closeList();
        return htmlParts.join('');
    };

    const sendQuickPrompt = async (text: string) => {
        promptText.value = text;
        await sendMessage();
    };

    const sendMessage = async () => {
        const text = promptText.value.trim();
        if (!text) return;

        messages.value.push({
            id: Date.now(),
            role: 'user',
            content: text
        });

        promptText.value = '';
        isTyping.value = true;

        try {
            const { data: sessionData } = await supabase.auth.getSession();
            const token = sessionData.session?.access_token;
            const webhookUrl = import.meta.env.VITE_N8N_WEBHOOK_URL;

            if (isDemoAccount.value || !webhookUrl) {
                await new Promise(r => setTimeout(r, 450));
                const localReply = generateLocalCopilotAnswer(text);
                messages.value.push({
                    id: Date.now(),
                    role: 'ai',
                    content: isDemoAccount.value
                        ? `${localReply}\n\n*Modo Demo: resposta gerada pelo motor estatístico local (IA em nuvem exclusiva para contas pessoais).*`
                        : localReply
                });
                return;
            }

            const response = await fetch(webhookUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                },
                body: JSON.stringify({
                    sessionId: copilotSessionId.value,
                    message: text,
                    financialContext: buildFinancialSnapshotPayload(text)
                })
            });

            const textResponse = await response.text();
            let data: any = null;
            if (textResponse) {
                try {
                    data = JSON.parse(textResponse);
                } catch {
                    data = { output: textResponse };
                }
            }

            if (!response.ok) {
                const serverMsg = data?.output || data?.message;
                if (serverMsg) {
                    messages.value.push({
                        id: Date.now(),
                        role: 'ai',
                        content: `⚠️ **Serviço de IA temporariamente indisponível.** ${serverMsg}`
                    });
                    return;
                }
                throw new Error(`HTTP ${response.status} ao comunicar com N8N`);
            }

            if (!textResponse) throw new Error('N8N devolveu uma resposta vazia.');

            const aiResponse = data?.output || (typeof data === 'string' ? data : JSON.stringify(data, null, 2));
            
            messages.value.push({
                id: Date.now(),
                role: 'ai',
                content: aiResponse
            });

        } catch (error) {
            console.warn('Webhook n8n indisponível:', error);
            messages.value.push({
                id: Date.now(),
                role: 'ai',
                content: '⚠️ **Somma Copilot offline no momento.** Não consegui alcançar o servidor de IA — verifique se sua conexão está ativa e tente novamente em instantes.'
            });
        } finally {
            isTyping.value = false;
            await nextTick();
            if (chatContainer.value) {
                chatContainer.value.scrollTop = chatContainer.value.scrollHeight;
            }
        }
    };
</script>

<template>
    <div class="copilot-layout">
        <!-- Barra Superior Compacta com Pílulas de Contexto ao Vivo -->
        <header class="ai-topbar">
            <div class="topbar-context-pills">
                <span class="live-ctx-pill" :class="freeMonthlyCashFlow >= 0 ? 'pill-positive' : 'pill-danger'">
                    <PhWallet size="13" weight="fill" />
                    <span>Sobra do mês: <strong>{{ formatBrl(freeMonthlyCashFlow) }}</strong></span>
                </span>

                <span class="live-ctx-pill">
                    <PhCreditCard size="13" weight="fill" />
                    <span>Fatura: <strong>{{ formatBrl(monthlyCreditCardInvoice) }}</strong></span>
                </span>

                <span class="live-ctx-pill pill-wealth" v-if="totalInvestedWealth > 0">
                    <PhTrendUp size="13" weight="bold" />
                    <span>Guardado: <strong>{{ formatBrl(totalInvestedWealth) }}</strong></span>
                </span>

                <span
                    v-if="isDemoAccount"
                    class="live-ctx-pill pill-demo"
                    title="Na conta demo, o Copilot responde usando o motor estatístico local"
                >
                    <PhSparkle size="13" weight="fill" />
                    <span><strong>Modo Demo</strong> • Motor Local</span>
                </span>
            </div>

            <button
                v-if="messages.length > 0"
                type="button"
                class="btn-secondary reset-chat-btn"
                @click="handleResetChat"
                title="Iniciar uma nova conversa limpa"
                aria-label="Nova Conversa"
            >
                <PhArrowsClockwise size="14" weight="bold" />
                <span class="reset-btn-text">Nova Conversa</span>
            </button>
        </header>

        <!-- Área Principal de Conversa (Centralizada estilo Claude / ChatGPT) -->
        <main class="chat-viewport" ref="chatContainer" aria-live="polite">
            <div class="chat-center-track" :class="{ 'is-empty': messages.length === 0 && !isTyping }">
                <!-- TELA DE BOAS-VINDAS QUANDO A CONVERSA ESTÁ VAZIA -->
                <div v-if="messages.length === 0 && !isTyping" class="empty-hero-stage">
                    <div class="hero-orb">
                        <PhSparkle size="26" weight="fill" />
                    </div>
                    <h1 class="hero-greeting">Como posso ajudar seu bolso hoje, {{ firstName }}?</h1>
                    <p class="hero-subtitle">
                        Seu fluxo de {{ PT_MONTH_SHORT[selectedMonth] }}/{{ selectedYear }}, faturas e investimentos já estão sincronizados.
                    </p>

                    <div class="starter-cards-grid">
                        <button type="button" class="starter-card" @click="runOfflineDiagnosticInChat">
                            <div class="sc-icon emerald">
                                <PhShieldCheck size="18" weight="fill" />
                            </div>
                            <div class="sc-text">
                                <strong>Raio-X instantâneo do mês</strong>
                                <span>Entradas, gastos, projeção e próximos 3 meses</span>
                            </div>
                        </button>

                        <button
                            type="button"
                            class="starter-card"
                            @click="sendQuickPrompt('Quero fazer uma compra de R$ 600. Vale mais pagar à vista no Pix ou parcelar sem juros?')"
                        >
                            <div class="sc-icon indigo">
                                <PhLightning size="18" weight="fill" />
                            </div>
                            <div class="sc-text">
                                <strong>À vista no Pix ou parcelado?</strong>
                                <span>Simular compra de R$ 600 contra seu CDI atual</span>
                            </div>
                        </button>

                        <button
                            type="button"
                            class="starter-card"
                            @click="sendQuickPrompt('Analise minha fatura do cartão vs. gastos diretos neste mês. Onde consigo enxugar?')"
                        >
                            <div class="sc-icon purple">
                                <PhCreditCard size="18" weight="fill" />
                            </div>
                            <div class="sc-text">
                                <strong>Analisar fatura e categorias</strong>
                                <span>Onde estão os maiores pesos do orçamento</span>
                            </div>
                        </button>

                        <button
                            type="button"
                            class="starter-card"
                            @click="sendQuickPrompt('Com a sobra livre deste mês, quanto posso aportar com segurança nos meus investimentos?')"
                        >
                            <div class="sc-icon amber">
                                <PhTrendUp size="18" weight="bold" />
                            </div>
                            <div class="sc-text">
                                <strong>Planejar aporte do mês</strong>
                                <span>Quanto investir mantendo folga no caixa</span>
                            </div>
                        </button>
                    </div>
                </div>

                <!-- HISTÓRICO DE MENSAGENS QUANDO EM CONVERSA -->
                <div v-else class="messages-list">
                    <div
                        v-for="msg in messages"
                        :key="msg.id"
                        :class="['message-wrapper', msg.role === 'user' ? 'is-user' : 'is-ai']"
                    >
                        <div class="avatar" v-if="msg.role === 'ai'">
                            <PhSparkle size="16" weight="fill" />
                        </div>

                        <div v-if="msg.role === 'ai'" class="message-bubble markdown-body" v-html="renderMarkdown(msg.content)"></div>
                        <div v-else class="message-bubble">{{ msg.content }}</div>

                        <div class="avatar" v-if="msg.role === 'user'">
                            <img v-if="profileStore.avatarUrl" :src="profileStore.avatarUrl" class="user-avatar-img" alt="User" />
                            <PhUser v-else size="16" weight="bold"/>
                        </div>
                    </div>

                    <div class="message-wrapper is-ai" v-if="isTyping">
                        <div class="avatar">
                            <PhSparkle size="16" weight="fill"/>
                        </div>
                        <div class="message-bubble typing-indicator">
                            <span></span><span></span><span></span>
                        </div>
                    </div>
                </div>
            </div>
        </main>

        <!-- DOCK DE DIGITAÇÃO FLUTUANTE CENTRALIZADO -->
        <footer class="composer-dock">
            <div class="composer-center-track">
                <!-- Chips rápidos discretos quando já há conversa em andamento -->
                <div v-if="messages.length > 0" class="quick-prompts">
                    <button type="button" class="prompt-chip offline-chip" @click="runOfflineDiagnosticInChat">
                        <PhShieldCheck size="13" weight="fill" />
                        Resumo do Mês
                    </button>
                    <button type="button" class="prompt-chip" @click="sendQuickPrompt('Quero comprar algo de R$ 300 em 3x, vale a pena?')">
                        <PhLightning size="13" weight="fill" />
                        Simular R$ 300 em 3x
                    </button>
                    <button type="button" class="prompt-chip" @click="sendQuickPrompt('Quanto posso aportar este mês sem apertar meu caixa?')">
                        Quanto investir este mês?
                    </button>
                </div>

                <form class="composer-pill" @submit.prevent="sendMessage()">
                    <input
                        type="text"
                        v-model="promptText"
                        placeholder="Pergunte sobre uma compra, desconto à vista, fatura ou investimentos..."
                        class="composer-input"
                        enterkeyhint="send"
                        autocomplete="off"
                        :disabled="isTyping"
                    />
                    <button
                        type="submit"
                        class="composer-send-btn"
                        :disabled="!promptText.trim() || isTyping"
                        aria-label="Enviar mensagem"
                    >
                        <PhPaperPlaneTilt size="18" weight="fill" />
                    </button>
                </form>
            </div>
        </footer>
    </div>
</template>

<style scoped>
    .text-success { color: var(--success-text); }
    .text-danger { color: var(--danger-text); }

    .copilot-layout {
        display: flex;
        flex-direction: column;
        height: calc(100dvh - 122px);
        margin-bottom: -4.5rem;
        position: relative;
        overflow: hidden;
    }

    /* === TOPO COM PÍLULAS DE CONTEXTO AO VIVO === */
    .ai-topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding-bottom: 0.75rem;
        flex-shrink: 0;
    }

    .topbar-context-pills {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        overflow-x: auto;
        scrollbar-width: none;
    }

    .topbar-context-pills::-webkit-scrollbar {
        display: none;
    }

    .live-ctx-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 0.36rem 0.8rem;
        border-radius: 99px;
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
        font-size: 0.76rem;
        font-weight: 500;
        white-space: nowrap;
        font-feature-settings: "tnum";
    }

    .live-ctx-pill strong {
        color: var(--text-primary);
        font-weight: 700;
    }

    .live-ctx-pill.pill-positive {
        border-color: rgba(16, 185, 129, 0.28);
        background: rgba(16, 185, 129, 0.08);
    }

    .live-ctx-pill.pill-demo {
        background: rgba(99, 102, 241, 0.12);
        border-color: rgba(99, 102, 241, 0.35);
        color: var(--primary-color);
    }

    .live-ctx-pill.pill-demo strong {
        color: var(--primary-color);
    }

    .live-ctx-pill.pill-positive strong {
        color: var(--success-text);
    }

    .live-ctx-pill.pill-danger {
        border-color: rgba(239, 68, 68, 0.3);
        background: rgba(239, 68, 68, 0.08);
    }

    .live-ctx-pill.pill-wealth {
        border-color: rgba(99, 102, 241, 0.28);
        background: rgba(99, 102, 241, 0.08);
    }

    .reset-chat-btn {
        padding: 0.4rem 0.8rem;
        font-size: 0.78rem;
        border-radius: 99px;
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        flex-shrink: 0;
    }

    /* === PALCO DE CONVERSA CENTRALIZADO (ESTILO CLAUDE / CHATGPT) === */
    .chat-viewport {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 1rem 0.5rem 1.25rem;
        scrollbar-width: thin;
        scrollbar-color: rgba(148, 163, 184, 0.2) transparent;
    }

    .chat-viewport::-webkit-scrollbar {
        width: 5px;
    }

    .chat-viewport::-webkit-scrollbar-thumb {
        background: rgba(148, 163, 184, 0.2);
        border-radius: 99px;
    }

    .chat-center-track {
        width: 100%;
        max-width: 780px;
        display: flex;
        flex-direction: column;
        flex: 1;
    }

    .chat-center-track.is-empty {
        justify-content: center;
    }

    /* === HERO DE BOAS-VINDAS (ESTADO VAZIO) === */
    .empty-hero-stage {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        padding: 1.5rem 0.5rem;
    }

    .hero-orb {
        width: 54px;
        height: 54px;
        border-radius: 16px;
        background: var(--primary-gradient);
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 10px 28px rgba(99, 102, 241, 0.4);
        margin-bottom: 1.15rem;
    }

    .hero-greeting {
        margin: 0 0 0.4rem 0;
        font-size: 1.65rem;
        font-weight: 800;
        letter-spacing: -0.025em;
        color: var(--text-primary);
    }

    .hero-subtitle {
        margin: 0 0 1.85rem 0;
        font-size: 0.9rem;
        color: var(--text-secondary);
        max-width: 480px;
    }

    .starter-cards-grid {
        width: 100%;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.75rem;
    }

    .starter-card {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 15px;
        padding: 0.95rem 1.05rem;
        display: flex;
        align-items: flex-start;
        gap: 0.8rem;
        text-align: left;
        cursor: pointer;
        font-family: inherit;
        transition: transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
    }

    .starter-card:hover {
        transform: translateY(-2px);
        border-color: rgba(99, 102, 241, 0.45);
        box-shadow: var(--shadow-md);
    }

    .sc-icon {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .sc-icon.emerald { background: rgba(16, 185, 129, 0.14); color: #10B981; }
    .sc-icon.indigo { background: rgba(99, 102, 241, 0.16); color: #818CF8; }
    .sc-icon.purple { background: rgba(168, 85, 247, 0.16); color: #C084FC; }
    .sc-icon.amber { background: rgba(245, 158, 11, 0.14); color: #F59E0B; }

    .sc-text {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
    }

    .sc-text strong {
        font-size: 0.85rem;
        font-weight: 700;
        color: var(--text-primary);
    }

    .sc-text span {
        font-size: 0.74rem;
        color: var(--text-secondary);
        line-height: 1.35;
    }

    /* === MENSAGENS === */
    .messages-list {
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
        width: 100%;
        padding-bottom: 0.5rem;
    }

    .message-wrapper {
        display: flex;
        gap: 11px;
        align-items: flex-start;
    }

    .message-wrapper.is-user {
        justify-content: flex-end;
    }

    .avatar {
        width: 32px;
        height: 32px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        margin-top: 2px;
    }

    .is-ai .avatar {
        background: var(--primary-gradient);
        color: white;
        box-shadow: 0 3px 10px rgba(99, 102, 241, 0.3);
    }

    .is-user .avatar {
        background-color: var(--bg-elevated);
        border: 1px solid var(--border-color);
        color: var(--text-primary);
        overflow: hidden;
    }

    .user-avatar-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    .message-bubble {
        padding: 0.95rem 1.2rem;
        border-radius: 16px;
        max-width: 84%;
        font-size: 0.92rem;
        line-height: 1.6;
        word-wrap: break-word;
    }

    .is-ai .message-bubble {
        background-color: var(--bg-card);
        color: var(--text-primary);
        border-top-left-radius: 5px;
        border: 1px solid var(--border-color);
        box-shadow: var(--shadow-sm);
    }

    .is-user .message-bubble {
        background: var(--primary-color);
        color: white;
        border-top-right-radius: 5px;
        white-space: pre-line;
    }

    .markdown-body :deep(p) {
        margin: 0 0 0.65rem 0;
    }

    .markdown-body :deep(p:last-child),
    .markdown-body :deep(ul:last-child),
    .markdown-body :deep(ol:last-child) {
        margin-bottom: 0;
    }

    .markdown-body :deep(h3),
    .markdown-body :deep(h4) {
        margin: 0.75rem 0 0.4rem 0;
        font-size: 0.96rem;
        font-weight: 700;
        color: var(--text-primary);
    }

    .markdown-body :deep(h3:first-child),
    .markdown-body :deep(h4:first-child) {
        margin-top: 0;
    }

    .markdown-body :deep(ul),
    .markdown-body :deep(ol) {
        margin: 0.35rem 0 0.65rem 0;
        padding-left: 1.25rem;
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
    }

    .markdown-body :deep(li) {
        line-height: 1.5;
    }

    .markdown-body :deep(strong) {
        color: var(--text-primary);
        font-weight: 700;
    }

    .markdown-body :deep(code) {
        background: rgba(99, 102, 241, 0.14);
        color: var(--primary-color);
        padding: 0.1rem 0.38rem;
        border-radius: 5px;
        font-size: 0.82rem;
    }

    /* === DOCK DE COMPOSIÇÃO FLUTUANTE === */
    .composer-dock {
        width: 100%;
        display: flex;
        justify-content: center;
        padding-top: 0.5rem;
        flex-shrink: 0;
    }

    .composer-center-track {
        width: 100%;
        max-width: 780px;
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
    }

    .quick-prompts {
        display: flex;
        gap: 0.45rem;
        overflow-x: auto;
        scrollbar-width: none;
    }

    .quick-prompts::-webkit-scrollbar {
        display: none;
    }

    .prompt-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.75rem;
        font-weight: 600;
        padding: 0.38rem 0.8rem;
        border-radius: 99px;
        cursor: pointer;
        white-space: nowrap;
        transition: all 0.15s ease;
    }

    .prompt-chip:hover {
        border-color: var(--primary-color);
        color: var(--primary-color);
        background: var(--primary-subtle);
    }

    .prompt-chip.offline-chip {
        background: rgba(16, 185, 129, 0.12);
        border-color: rgba(16, 185, 129, 0.35);
        color: #10B981;
    }

    .composer-pill {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        background: var(--bg-card);
        border: 1.5px solid var(--border-color);
        border-radius: 18px;
        padding: 0.45rem 0.55rem 0.45rem 1.15rem;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
        transition: border-color 0.18s ease, box-shadow 0.18s ease;
    }

    .composer-pill:focus-within {
        border-color: var(--primary-color);
        box-shadow: 0 10px 32px rgba(99, 102, 241, 0.18);
    }

    .composer-input {
        flex: 1;
        min-width: 0;
        border: none !important;
        background: transparent !important;
        color: var(--text-primary);
        font-size: 0.94rem;
        padding: 0.5rem 0 !important;
        outline: none !important;
        box-shadow: none !important;
    }

    .composer-send-btn {
        width: 40px;
        height: 40px;
        border-radius: 13px;
        border: none;
        background: var(--primary-color);
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: transform 0.15s ease, background-color 0.15s ease;
    }

    .composer-send-btn:hover:not(:disabled) {
        background: var(--primary-hover);
        transform: translateY(-1px);
    }

    .composer-send-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
    }

    .typing-indicator {
        display: flex;
        gap: 5px;
        align-items: center;
        padding: 0.9rem 1.15rem;
    }

    .typing-indicator span {
        width: 6px;
        height: 6px;
        background-color: var(--text-secondary);
        border-radius: 50%;
        animation: bounce 1.4s infinite ease-in-out both;
    }

    .typing-indicator span:nth-child(1) { animation-delay: -0.32s; }
    .typing-indicator span:nth-child(2) { animation-delay: -0.16s; }

    @keyframes bounce {
        0%, 80%, 100% { transform: scale(0); }
        40% { transform: scale(1); }
    }

    @media (max-width: 640px) {
        .copilot-layout {
            height: calc(100dvh - 64px - 1.1rem - env(safe-area-inset-bottom, 0px));
            margin: -0.5rem -0.25rem -4.8rem -0.25rem;
        }

        .hero-greeting {
            font-size: 1.3rem;
        }

        .hero-subtitle {
            font-size: 0.82rem;
            margin-bottom: 1.25rem;
        }

        .starter-cards-grid {
            grid-template-columns: 1fr;
            gap: 0.55rem;
        }

        .starter-card {
            padding: 0.8rem 0.9rem;
        }

        .reset-btn-text {
            display: none;
        }

        .reset-chat-btn {
            width: 34px;
            height: 34px;
            padding: 0;
            justify-content: center;
        }

        .message-bubble {
            max-width: 88%;
            padding: 0.8rem 1rem;
            font-size: 0.88rem;
        }

        .composer-dock {
            padding-bottom: env(safe-area-inset-bottom, 0px);
        }

        .composer-pill {
            padding: 0.35rem 0.45rem 0.35rem 0.9rem;
            border-radius: 15px;
        }

        /* 16px evita auto-zoom no iOS/Android */
        .composer-input {
            font-size: 16px;
        }

        .composer-send-btn {
            width: 42px;
            height: 42px;
        }
    }
</style>
