<script setup lang="ts">
    import { ref, onMounted, computed } from 'vue';
    import { usePiggybankStore, type Piggybank } from '../stores/usePiggybankStore';
    import { useAssetsStore } from '../stores/useAssetsStore';
    import { useAlertStore } from '../stores/useAlertStore';
    import {
        PhWallet, PhTrendUp, PhPlus, PhTrash, PhPencilSimple, PhArrowDownLeft,
        PhArrowUpRight, PhLockKey, PhArrowsClockwise,
        PhBank, PhSparkle, PhTrophy, PhChartPieSlice, PhCalendarCheck
    } from '@phosphor-icons/vue';
    import PiggybankModal from '../components/Piggybank/PiggybankModal.vue';
    import PiggybankTransaction from '../components/Piggybank/PiggybankTransaction.vue';
    import VariableAssetsPanel from '../components/Investments/VariableAssetsPanel.vue';
    import ConfirmModal from '../components/ConfirmModal.vue';
    import { getBankLogoUrl, getBankBrandColor, findBankFromText } from '../utils/banks';

    const piggybankStore = usePiggybankStore();
    const assetsStore = useAssetsStore();
    const { showAlert } = useAlertStore();
    const isConfirmingDeletePiggy = ref(false);
    const piggyIdToDelete = ref<string | null>(null);

    const activeTab = ref<'cofrinhos' | 'rendimentos' | 'ativos'>('cofrinhos');
    const filterType = ref<'all' | 'liquid' | 'locked' | 'maturity'>('all');
    const expandedCardId = ref<string | null>(null);
    const selectedPiggyForDailyTab = ref<string>('ALL');

    const toggleCardExpand = (id: string) => {
        expandedCardId.value = expandedCardId.value === id ? null : id;
    };

    const openDailyYieldTabForPiggy = (piggyId: string) => {
        selectedPiggyForDailyTab.value = piggyId;
        activeTab.value = 'rendimentos';
    };

    const dailyTabPiggybanks = computed(() => {
        if (selectedPiggyForDailyTab.value === 'ALL') return piggybankStore.piggybanks;
        return piggybankStore.piggybanks.filter(p => p.id_piggybank === selectedPiggyForDailyTab.value);
    });

    const isCreateModalOpen = ref(false);
    const editingPiggybank = ref<Piggybank | null>(null);
    const isTransactionModalOpen = ref(false);
    const transactionData = ref({
        piggybank: null as Piggybank | null,
        type: 'deposit' as 'deposit' | 'withdraw'
    });

    const openCreateModal = () => {
        editingPiggybank.value = null;
        isCreateModalOpen.value = true;
    };

    const openEditModal = (piggy: Piggybank) => {
        editingPiggybank.value = piggy;
        isCreateModalOpen.value = true;
    };

    const closeModal = () => {
        isCreateModalOpen.value = false;
        editingPiggybank.value = null;
    };

    const openTransactionModal = (piggy: Piggybank, type: 'deposit' | 'withdraw') => {
        transactionData.value = { piggybank: piggy, type };
        isTransactionModalOpen.value = true;
    };

    const handleDelete = (id: string) => {
        piggyIdToDelete.value = id;
        isConfirmingDeletePiggy.value = true;
    };

    const executeDeletePiggy = async () => {
        if (piggyIdToDelete.value) {
            await piggybankStore.deletePiggybank(piggyIdToDelete.value);
        }
        isConfirmingDeletePiggy.value = false;
        piggyIdToDelete.value = null;
    };

    const calculateProgress = (current: number, target: number) => {
        if (!target || target <= 0) return 100;
        const calc = (Number(current) / Number(target)) * 100;
        return calc > 100 ? 100 : Math.round(calc);
    };

    // Estado simples de atualização manual do saldo real conforme o app do banco (zero alteração automática!)
    const reconcilingId = ref<string | null>(null);
    const reconcileInputAmount = ref<number>(0);
    const syncToMonthlyProventos = ref(true);

    // Edição rápida do rendimento de um dia específico (ex: "28/11 +R$ 2,57") para o sistema recalibrar a taxa sozinho
    const editingDailyYieldKey = ref<string | null>(null); // `${id_piggybank}|${dateLabel}`
    const editingDailyYieldDateLabel = ref<string>('');
    const dailyYieldInputBrl = ref<number>(0);

    const startEditDailyYield = (piggy: Piggybank, dateLabel = 'Hoje', currentVal?: number) => {
        editingDailyYieldKey.value = `${piggy.id_piggybank}|${dateLabel}`;
        editingDailyYieldDateLabel.value = dateLabel;
        dailyYieldInputBrl.value = currentVal !== undefined
            ? currentVal
            : Math.round(getAccountDailyYield(piggy, true) * 100) / 100;
    };

    const isEditingDailyForPiggy = (piggyId: string) => {
        return Boolean(editingDailyYieldKey.value && editingDailyYieldKey.value.startsWith(`${piggyId}|`));
    };

    const confirmEditDailyYield = async (piggy: Piggybank) => {
        if (dailyYieldInputBrl.value <= 0) {
            editingDailyYieldKey.value = null;
            return;
        }
        await piggybankStore.calibrateFromDailyNetYield(piggy.id_piggybank, dailyYieldInputBrl.value);
        editingDailyYieldKey.value = null;
        showAlert(`Rendimento de ${editingDailyYieldDateLabel.value} ajustado! Taxa da caixinha recalibrada.`, 'success');
    };

    const getPendingSuggestion = (piggy: Piggybank) => {
        const est = piggybankStore.getPendingYieldEstimate(piggy);
        if (est.businessDays <= 0 || est.netGain < 0.01) return null;
        return {
            businessDays: est.businessDays,
            netGain: est.netGain,
            expectedBalance: Math.round((Number(piggy.current_amount || 0) + est.netGain) * 100) / 100
        };
    };

    const acceptSuggestedBalance = async (piggy: Piggybank) => {
        const res = await piggybankStore.applyEstimatedYield(piggy.id_piggybank, 'net', true);
        if (res?.proventoSync) {
            showAlert(
                `Confirmado! +${formatCurrency(res.gain)} somados em "${res.proventoSync.title}" nas Entradas do mês.`,
                'success'
            );
        } else {
            showAlert('Saldo confirmado com sucesso!', 'success');
        }
    };

    const startReconcile = (piggy: Piggybank) => {
        reconcilingId.value = piggy.id_piggybank;
        // Mantém exatamente o saldo atual real (nunca sugere nem soma estimativa sozinho)
        reconcileInputAmount.value = Number(piggy.current_amount || 0);
        syncToMonthlyProventos.value = true;
    };

    const getReconcileAnalysis = (piggy: Piggybank) => {
        return piggybankStore.analyzeBalanceReconciliation(piggy, reconcileInputAmount.value);
    };

    const confirmReconcile = async (piggy: Piggybank) => {
        const res = await piggybankStore.reconcileRealBankBalance(
            piggy.id_piggybank,
            reconcileInputAmount.value,
            null,
            syncToMonthlyProventos.value
        );
        reconcilingId.value = null;

        if (res?.proventoSync) {
            const extraNote = res.reconciliationKind === 'deposit-detected'
                ? ` (Aporte de +${formatCurrency(res.capitalJumpBrl)} separado automaticamente da taxa)`
                : '';
            showAlert(
                `Saldo atualizado! +${formatCurrency(res.organicYieldBrl)} de juros lançados em "${res.proventoSync.title}"${extraNote}.`,
                'success'
            );
        } else {
            showAlert('Saldo real atualizado e ritmo calibrado!', 'success');
        }
    };

    // Calcula o rendimento por dia útil (Bruto e Líquido de IR, base 252 dias úteis do Banco Central)
    const getAccountDailyYield = (piggy: Piggybank, netOfIr = true): number => {
        const amt = Number(piggy.current_amount || 0);
        if (amt <= 0) return 0;
        const dailyRate = piggybankStore.getDailyBusinessYieldRate(piggy);
        const gross = amt * dailyRate;
        if (!netOfIr) return gross;
        const irPct = piggybankStore.getEstimatedIrRatePct(piggy);
        return gross * (1 - irPct / 100);
    };

    // Calcula o rendimento mensal real (~21 dias úteis compostos, Líquido de IR)
    const getAccountMonthlyYield = (piggy: Piggybank, netOfIr = true): number => {
        const amt = Number(piggy.current_amount || 0);
        if (amt <= 0) return 0;
        const dailyRate = piggybankStore.getDailyBusinessYieldRate(piggy);
        if (dailyRate <= 0) return 0;
        const monthlyFactor = Math.pow(1 + dailyRate, 21) - 1;
        const gross = amt * monthlyFactor;
        if (!netOfIr) return gross;
        const irPct = piggybankStore.getEstimatedIrRatePct(piggy);
        return gross * (1 - irPct / 100);
    };

    const formatRateBadge = (piggy: Piggybank): string => {
        const idx = piggy.indexer || 'CDI';
        const rate = piggy.rate_value !== undefined && piggy.rate_value !== null ? Number(piggy.rate_value) : 100;
        if (idx === 'NONE') return '0% (Conta s/ remuneração)';
        if (idx === 'CDI') return `${rate}% do CDI`;
        if (idx === 'SELIC') return `${rate}% da Selic`;
        if (idx === 'PREFIXADO') return `Prefixado ${rate}% a.a.`;
        if (idx === 'IPCA') return `IPCA + ${rate}% a.a.`;
        return `${rate}% do CDI`;
    };

    const isLockedUntilMaturity = (piggy: Piggybank): boolean => {
        if (piggy.liquidity !== 'maturity' || !piggy.maturity_date) return false;
        const today = new Date().toISOString().split('T')[0] || '';
        return piggy.maturity_date > today;
    };

    const formatMaturityDate = (dateStr?: string | null): string => {
        if (!dateStr) return 'Resgate Imediato (D+0)';
        const onlyDate = dateStr.split('T')[0] || '';
        const parts = onlyDate.split('-');
        if (parts.length === 3) {
            return `${parts[2]}/${parts[1]}/${parts[0]}`;
        }
        return dateStr;
    };

    const parseBankTitle = (piggy: Piggybank) => {
        const rawTitle = piggy.title || '';
        if (piggy.bank_name && piggy.bank_name !== 'Outro Banco') {
            const sub = rawTitle.includes('•')
                ? rawTitle.split('•').slice(1).join(' • ').trim()
                : (piggy.product_type || rawTitle);
            return {
                bankName: piggy.bank_name,
                productName: sub || piggy.product_type || 'Conta Digital'
            };
        }
        if (rawTitle.includes('•')) {
            const parts = rawTitle.split('•').map(s => s.trim());
            return {
                bankName: parts[0] || rawTitle,
                productName: parts.slice(1).join(' • ') || (piggy.product_type || 'Conta Digital')
            };
        }
        const detected = findBankFromText(rawTitle);
        if (detected) {
            return {
                bankName: detected.name,
                productName: piggy.product_type || rawTitle
            };
        }
        return {
            bankName: rawTitle,
            productName: piggy.product_type || 'Carteira Digital'
        };
    };

    onMounted(async () => {
        await Promise.all([
            piggybankStore.fetchPiggybanks(),
            assetsStore.fetchAssets()
        ]);
    });

    const totalGuardado = computed(() => {
        return piggybankStore.piggybanks
            .filter(p => p.composes_balance === true)
            .reduce((acc, curr) => acc + Number(curr.current_amount), 0);
    });

    const totalReservado = computed(() => {
        return piggybankStore.piggybanks
            .filter(p => p.composes_balance === false)
            .reduce((acc, curr) => acc + Number(curr.current_amount), 0);
    });

    const totalPatrimonio = computed(() => totalGuardado.value + totalReservado.value);

    const estimatedMonthlyPassiveIncome = computed(() => {
        return piggybankStore.piggybanks.reduce((acc, p) => acc + getAccountMonthlyYield(p), 0);
    });

    const estimatedDailyPassiveIncome = computed(() => {
        return piggybankStore.piggybanks.reduce((acc, p) => acc + getAccountDailyYield(p), 0);
    });

    const estimatedYearlyPassiveIncome = computed(() => {
        return estimatedMonthlyPassiveIncome.value * 12.55;
    });

    // === INFORMAÇÕES INTERESSANTES / INSIGHTS DA CARTEIRA ===
    const weightedCdiPct = computed(() => {
        let weightedSum = 0;
        let baseSum = 0;
        for (const p of piggybankStore.piggybanks) {
            const amt = Number(p.current_amount || 0);
            if (amt > 0 && (p.indexer || 'CDI') === 'CDI') {
                weightedSum += amt * Number(p.rate_value || 100);
                baseSum += amt;
            }
        }
        return baseSum > 0 ? Math.round((weightedSum / baseSum) * 10) / 10 : 100;
    });

    const topYieldingPiggybank = computed(() => {
        if (piggybankStore.piggybanks.length === 0) return null;
        return [...piggybankStore.piggybanks]
            .map(p => ({
                piggy: p,
                monthlyYield: getAccountMonthlyYield(p, true),
                rateLabel: formatRateBadge(p)
            }))
            .sort((a, b) => b.monthlyYield - a.monthlyYield)[0] || null;
    });

    const dailyLiquidAvailable = computed(() => {
        return piggybankStore.piggybanks
            .filter(p => !isLockedUntilMaturity(p))
            .reduce((acc, p) => acc + Number(p.current_amount || 0), 0);
    });

    const dailyLiquidSharePct = computed(() => {
        if (totalPatrimonio.value <= 0) return 100;
        return Math.round((dailyLiquidAvailable.value / totalPatrimonio.value) * 100);
    });

    const nextMaturityPiggybank = computed(() => {
        const locked = piggybankStore.piggybanks
            .filter(p => p.liquidity === 'maturity' && p.maturity_date);
        if (locked.length === 0) return null;
        return [...locked].sort((a, b) => String(a.maturity_date).localeCompare(String(b.maturity_date)))[0] || null;
    });

    const bankDistribution = computed(() => {
        const map = new Map<string, number>();
        for (const p of piggybankStore.piggybanks) {
            const name = parseBankTitle(p).bankName;
            map.set(name, (map.get(name) || 0) + Number(p.current_amount || 0));
        }
        const total = totalPatrimonio.value || 1;
        return Array.from(map.entries())
            .map(([bank, amount]) => ({
                bank,
                amount,
                pct: Math.round((amount / total) * 100),
                color: getBankBrandColor(bank)
            }))
            .sort((a, b) => b.amount - a.amount);
    });

    const filteredPiggybanks = computed(() => {
        if (filterType.value === 'liquid') {
            return piggybankStore.piggybanks.filter(p => p.composes_balance === true);
        }
        if (filterType.value === 'locked') {
            return piggybankStore.piggybanks.filter(p => p.composes_balance === false);
        }
        if (filterType.value === 'maturity') {
            return piggybankStore.piggybanks.filter(p => p.liquidity === 'maturity');
        }
        return piggybankStore.piggybanks;
    });

    const formatCurrency = (value: number) => {
        return new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'BRL'
        }).format(value || 0);
    };
</script>

<template>
    <div class="investments-container">
        <header class="page-header">
            <div>
                <div class="header-title-row">
                    <h1>Carteira Digital & Investimentos</h1>
                    <span
                        class="bcb-live-badge"
                        :title="piggybankStore.marketRates.source === 'bcb-live' ? 'Taxa de referência sincronizada ao vivo com o Banco Central do Brasil' : 'Taxa de referência CDI / IPCA'"
                    >
                        <PhBank size="13" weight="fill" />
                        BCB CDI {{ piggybankStore.marketRates.cdiAnnualPct.toFixed(2).replace('.', ',') }}% a.a.
                    </span>
                </div>
                <p class="subtitle">Saldos em bancos, caixinhas RDB, CDBs, LCI/LCA, indexadores (CDI / Prefixado / IPCA+) e vencimentos</p>
            </div>
            <div class="header-actions" v-if="activeTab === 'cofrinhos'">
                <button class="btn-primary" @click="openCreateModal">
                    <PhPlus size="16" weight="bold" />
                    Nova Conta / Aplicação
                </button>
            </div>
        </header>

        <!-- Barra Superior: Abas + Filtros Rápidos -->
        <div class="nav-toolbar">
            <div class="tabs-bar">
                <button
                    class="tab-btn"
                    :class="{ active: activeTab === 'cofrinhos' }"
                    @click="activeTab = 'cofrinhos'"
                >
                    <PhWallet size="18" :weight="activeTab === 'cofrinhos' ? 'fill' : 'regular'" />
                    <span>Contas & Caixinhas ({{ piggybankStore.piggybanks.length }})</span>
                </button>
                <button
                    class="tab-btn"
                    :class="{ active: activeTab === 'rendimentos' }"
                    @click="activeTab = 'rendimentos'"
                >
                    <PhCalendarCheck size="18" :weight="activeTab === 'rendimentos' ? 'fill' : 'regular'" />
                    <span>Rendimentos por Dia</span>
                </button>
                <button
                    class="tab-btn"
                    :class="{ active: activeTab === 'ativos' }"
                    @click="activeTab = 'ativos'"
                >
                    <PhTrendUp size="18" :weight="activeTab === 'ativos' ? 'bold' : 'regular'" />
                    <span>Renda Variável & Cripto ({{ assetsStore.assets.length }})</span>
                </button>
            </div>

            <div class="sub-filters" v-if="activeTab === 'cofrinhos' && piggybankStore.piggybanks.length > 0">
                <button
                    class="filter-chip"
                    :class="{ active: filterType === 'all' }"
                    @click="filterType = 'all'"
                >
                    Todas ({{ piggybankStore.piggybanks.length }})
                </button>
                <button
                    class="filter-chip"
                    :class="{ active: filterType === 'liquid' }"
                    @click="filterType = 'liquid'"
                >
                    Giro Mensal (Compõe Saldo)
                </button>
                <button
                    class="filter-chip"
                    :class="{ active: filterType === 'locked' }"
                    @click="filterType = 'locked'"
                >
                    Reservas & CDBs Isolados
                </button>
                <button
                    class="filter-chip"
                    :class="{ active: filterType === 'maturity' }"
                    @click="filterType = 'maturity'"
                >
                    Com Vencimento Travado
                </button>
            </div>
        </div>

        <div v-if="activeTab === 'cofrinhos'" class="tab-content">
            <template v-if="true">
                <!-- 1. RESUMO ENXUTO DO PATRIMÔNIO -->
                <section class="wealth-summary-bar">
                    <div class="ws-main">
                        <span class="ws-eyebrow">Patrimônio em Bancos</span>
                        <h2 class="ws-total">{{ formatCurrency(totalPatrimonio) }}</h2>
                    </div>

                    <div class="ws-stats-row">
                        <div class="ws-stat">
                            <span class="ws-lbl">Rendimento Estimado</span>
                            <strong class="ws-val text-success">+{{ formatCurrency(estimatedMonthlyPassiveIncome) }}/mês</strong>
                        </div>
                        <div class="ws-stat">
                            <span class="ws-lbl">Por Dia Útil</span>
                            <strong class="ws-val text-success">+{{ formatCurrency(estimatedDailyPassiveIncome) }}/dia</strong>
                        </div>
                        <div class="ws-stat">
                            <span class="ws-lbl">Em 12 Meses (Juros)</span>
                            <strong class="ws-val text-success">+{{ formatCurrency(estimatedYearlyPassiveIncome) }}/ano</strong>
                        </div>
                    </div>
                </section>

                <!-- 1.5. INFORMAÇÕES INTERESSANTES / INSIGHTS DA CARTEIRA -->
                <section v-if="piggybankStore.piggybanks.length > 0" class="insights-strip">
                    <div class="insight-tile">
                        <div class="it-icon icon-indigo">
                            <PhSparkle size="18" weight="fill" />
                        </div>
                        <div class="it-body">
                            <span class="it-label">Rentabilidade Média</span>
                            <strong class="it-value">{{ String(weightedCdiPct).replace('.', ',') }}% do CDI</strong>
                            <small class="it-sub">Equivale a ~{{ ((weightedCdiPct / 100) * piggybankStore.marketRates.cdiAnnualPct).toFixed(2).replace('.', ',') }}% ao ano</small>
                        </div>
                    </div>

                    <div class="insight-tile" v-if="topYieldingPiggybank">
                        <div class="it-icon icon-emerald">
                            <PhTrophy size="18" weight="fill" />
                        </div>
                        <div class="it-body">
                            <span class="it-label">Maior Gerador de Renda</span>
                            <strong class="it-value">{{ parseBankTitle(topYieldingPiggybank.piggy).productName }}</strong>
                            <small class="it-sub text-success">+{{ formatCurrency(topYieldingPiggybank.monthlyYield) }}/mês ({{ topYieldingPiggybank.rateLabel }})</small>
                        </div>
                    </div>

                    <div class="insight-tile">
                        <div class="it-icon icon-emerald">
                            <PhChartPieSlice size="18" weight="fill" />
                        </div>
                        <div class="it-body">
                            <span class="it-label">Liquidez Imediata (D+0)</span>
                            <strong class="it-value">{{ formatCurrency(dailyLiquidAvailable) }} ({{ dailyLiquidSharePct }}%)</strong>
                            <small class="it-sub">
                                {{
                                    bankDistribution.length > 0
                                        ? bankDistribution.slice(0, 2).map(b => `${b.bank} ${b.pct}%`).join(' • ')
                                        : 'Livre para resgate a qualquer momento'
                                }}
                            </small>
                        </div>
                    </div>

                    <div class="insight-tile" v-if="nextMaturityPiggybank">
                        <div class="it-icon icon-amber">
                            <PhCalendarCheck size="18" weight="fill" />
                        </div>
                        <div class="it-body">
                            <span class="it-label">Próximo Vencimento</span>
                            <strong class="it-value">{{ formatMaturityDate(nextMaturityPiggybank.maturity_date) }}</strong>
                            <small class="it-sub">{{ parseBankTitle(nextMaturityPiggybank).productName }} ({{ formatCurrency(nextMaturityPiggybank.current_amount) }})</small>
                        </div>
                    </div>
                </section>

                <!-- 2. GRID DE CONTAS & APLICAÇÕES BANCÁRIAS (RECOLHIDO POR PADRÃO, EXPANDE NO HOVER / TOQUE) -->
                <div v-if="piggybankStore.isLoading" class="loading-box">
                    Carregando sua carteira...
                </div>

                <div v-else-if="filteredPiggybanks.length > 0" class="piggybanks-grid">
                    <div
                        v-for="piggy in filteredPiggybanks"
                        :key="piggy.id_piggybank"
                        class="piggy-card"
                        :class="[
                            piggy.composes_balance ? 'card-liquid' : 'card-isolated',
                            { 'is-expanded': expandedCardId === piggy.id_piggybank || reconcilingId === piggy.id_piggybank }
                        ]"
                        :style="{ borderTop: `3px solid ${getBankBrandColor(piggy.bank_name || piggy.title)}` }"
                        @click="toggleCardExpand(piggy.id_piggybank)"
                    >
                        <!-- VISÃO COMPACTA SEMPRE VISÍVEL (Banco + Subtítulo + Saldo + Rendimento/mês) -->
                        <div class="piggy-compact-top">
                            <div class="piggy-title-area">
                                <img
                                    v-if="getBankLogoUrl(piggy.bank_name || piggy.title)"
                                    :src="getBankLogoUrl(piggy.bank_name || piggy.title) ?? undefined"
                                    :alt="piggy.title"
                                    class="bank-logo-box"
                                />
                                <div v-else class="piggy-icon" :class="piggy.composes_balance ? 'icon-emerald' : 'icon-indigo'">
                                    <PhBank weight="duotone" size="22" />
                                </div>

                                <div class="piggy-title-stack">
                                    <span class="piggy-title">{{ parseBankTitle(piggy).bankName }}</span>
                                    <span class="product-subtitle">{{ parseBankTitle(piggy).productName }}</span>
                                </div>
                            </div>

                            <div class="piggy-header-actions" @click.stop>
                                <button
                                    class="icon-btn sync-btn"
                                    @click="reconcilingId = reconcilingId === piggy.id_piggybank ? null : piggy.id_piggybank; if (reconcilingId) startReconcile(piggy)"
                                    title="Atualizar saldo conforme o app do banco"
                                >
                                    <PhArrowsClockwise size="16" />
                                </button>
                                <button class="icon-btn edit-btn" @click="openEditModal(piggy)" title="Editar conta/aplicação">
                                    <PhPencilSimple size="16" />
                                </button>
                                <button class="icon-btn delete-btn" @click="handleDelete(piggy.id_piggybank)" title="Excluir conta/aplicação">
                                    <PhTrash size="16" />
                                </button>
                            </div>
                        </div>

                        <div class="amount-row">
                            <h3 class="piggy-amount">{{ formatCurrency(piggy.current_amount) }}</h3>
                            <span
                                v-if="getAccountMonthlyYield(piggy, true) > 0"
                                class="yield-inline-badge"
                            >
                                +{{ formatCurrency(getAccountMonthlyYield(piggy, true)) }}/mês
                            </span>
                        </div>

                        <!-- AVISO AUTOMÁTICO E SIMPLES QUANDO PASSARAM DIAS ÚTEIS (ZERO ALTERAÇÃO SOZINHA!) -->
                        <div
                            v-if="getPendingSuggestion(piggy) && reconcilingId !== piggy.id_piggybank"
                            class="smart-yield-suggestion"
                            @click.stop
                        >
                            <div class="sys-text">
                                <span class="sys-dot"></span>
                                <span>
                                    Deve estar em <strong>{{ formatCurrency(getPendingSuggestion(piggy)!.expectedBalance) }}</strong> hoje
                                    <small class="text-success">(+{{ formatCurrency(getPendingSuggestion(piggy)!.netGain) }})</small>
                                </span>
                            </div>
                            <div class="sys-actions">
                                <button type="button" class="btn-sys-confirm" @click="acceptSuggestedBalance(piggy)">
                                    Confirmar
                                </button>
                                <button type="button" class="btn-sys-other" @click="startReconcile(piggy)">
                                    Outro valor
                                </button>
                            </div>
                        </div>

                        <!-- GAVETA EXPANSÍVEL (OCULTA POR PADRÃO — ABRE AO PASSAR O MOUSE OU CLICAR) -->
                        <div class="piggy-expand-drawer" @click.stop>
                            <div class="piggy-expand-inner">
                                <!-- Tags Essenciais + Atalho para a Aba de Rendimentos por Dia -->
                                <div class="financial-badges-row">
                                    <span class="fin-badge badge-rate">
                                        <PhTrendUp size="12" weight="bold" />
                                        {{ formatRateBadge(piggy) }}
                                    </span>

                                    <button
                                        v-if="getAccountDailyYield(piggy, true) > 0"
                                        type="button"
                                        class="fin-badge badge-daily clickable-daily-badge"
                                        title="Abrir extrato de rendimentos por dia desta caixinha"
                                        @click="openDailyYieldTabForPiggy(piggy.id_piggybank)"
                                    >
                                        +{{ formatCurrency(getAccountDailyYield(piggy, true)) }}/dia • Ver extrato →
                                    </button>

                                    <span
                                        v-if="piggy.liquidity === 'maturity'"
                                        class="fin-badge badge-locked-date"
                                    >
                                        <PhLockKey size="12" weight="fill" />
                                        Vence {{ formatMaturityDate(piggy.maturity_date) }}
                                    </span>

                                    <span v-if="piggy.composes_balance" class="fin-badge badge-composes">
                                        Compõe Saldo
                                    </span>
                                </div>

                                <!-- Barra de Meta (se tiver meta > 0) -->
                                <template v-if="Number(piggy.target_amount) > 0">
                                    <div class="progress-bar">
                                        <div
                                            class="progress-fill"
                                            :style="{
                                                width: calculateProgress(piggy.current_amount, piggy.target_amount) + '%',
                                                backgroundColor: getBankBrandColor(piggy.bank_name || piggy.title)
                                            }"
                                        ></div>
                                    </div>
                                    <div class="goal-caption-row">
                                        <span>Meta: {{ formatCurrency(piggy.target_amount) }}</span>
                                        <span>{{ calculateProgress(piggy.current_amount, piggy.target_amount) }}%</span>
                                    </div>
                                </template>

                                <!-- Edição Rápida do Saldo com Detecção Automática de Aporte vs. Juros (Filtro de Kalman) -->
                                <div v-if="reconcilingId === piggy.id_piggybank" class="reconcile-inline-box">
                                    <label>Saldo atual no app ({{ parseBankTitle(piggy).bankName }}):</label>
                                    <div class="reconcile-input-row">
                                        <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            v-model.number="reconcileInputAmount"
                                            @keyup.enter="confirmReconcile(piggy)"
                                        />
                                        <button class="btn-reconcile-confirm" @click="confirmReconcile(piggy)">
                                            Salvar
                                        </button>
                                        <button class="btn-reconcile-cancel" @click="reconcilingId = null">
                                            ✕
                                        </button>
                                    </div>

                                    <div
                                        v-if="getReconcileAnalysis(piggy).kind === 'deposit-detected'"
                                        class="calibration-learned-preview"
                                    >
                                        Aporte detectado: <strong>+{{ formatCurrency(getReconcileAnalysis(piggy).capitalJumpBrl) }}</strong>
                                        <template v-if="getReconcileAnalysis(piggy).organicYieldBrl > 0">
                                            • Juros do período: <strong>+{{ formatCurrency(getReconcileAnalysis(piggy).organicYieldBrl) }}</strong>
                                        </template>
                                    </div>

                                    <label v-if="getReconcileAnalysis(piggy).organicYieldBrl > 0" class="proventos-sync-checkbox">
                                        <input type="checkbox" v-model="syncToMonthlyProventos" />
                                        <span>Lançar <strong>+{{ formatCurrency(getReconcileAnalysis(piggy).organicYieldBrl) }}</strong> de juros em <strong>Proventos</strong></span>
                                    </label>
                                </div>

                                <!-- Botões Aportar / Resgatar -->
                                <div class="piggy-buttons">
                                    <button class="btn-action deposit" @click="openTransactionModal(piggy, 'deposit')">
                                        <PhArrowDownLeft size="16" weight="bold" />
                                        <span>Aportar</span>
                                    </button>
                                    <button
                                        class="btn-action withdraw"
                                        :class="{ 'is-locked-maturity': isLockedUntilMaturity(piggy) }"
                                        :disabled="isLockedUntilMaturity(piggy)"
                                        @click="openTransactionModal(piggy, 'withdraw')"
                                        :title="isLockedUntilMaturity(piggy) ? `Resgate travado até ${formatMaturityDate(piggy.maturity_date)}` : 'Resgatar valor'"
                                    >
                                        <PhLockKey v-if="isLockedUntilMaturity(piggy)" size="15" weight="fill" />
                                        <PhArrowUpRight v-else size="16" weight="bold" />
                                        <span>{{ isLockedUntilMaturity(piggy) ? `Até ${formatMaturityDate(piggy.maturity_date)}` : 'Resgatar' }}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Card Fantasma "+ Adicionar Conta / Aplicação" -->
                    <button type="button" class="add-piggy-ghost" @click="openCreateModal">
                        <div class="ghost-circle">
                            <PhPlus size="20" weight="bold" />
                        </div>
                        <strong>Nova Conta ou Caixinha</strong>
                    </button>
                </div>

                <div v-else class="empty-vault-card">
                    <div class="ghost-circle" style="margin-bottom: 0.5rem;">
                        <PhWallet size="26" weight="duotone" />
                    </div>
                    <h3>Sua Carteira Digital está pronta</h3>
                    <p>Adicione suas contas bancárias, caixinhas RDB ou CDBs com seus respectivos indexadores (CDI, Prefixado, IPCA+) e prazos de vencimento.</p>
                    <button class="btn-primary" @click="openCreateModal" style="margin-top: 0.5rem;">
                        <PhPlus size="16" weight="bold" /> Cadastrar Primeira Conta
                    </button>
                </div>
            </template>
        </div>

        <!-- ABA 2: RENDIMENTOS POR DIA (EXTRATO DEDICADO DE JUROS DIÁRIOS POR CAIXINHA) -->
        <div v-if="activeTab === 'rendimentos'" class="tab-content">
            <!-- Resumo Diário & Filtro por Caixinha -->
            <section class="wealth-summary-bar">
                <div class="ws-main">
                    <span class="ws-eyebrow">Extrato de Rendimentos por Dia Útil</span>
                    <h2 class="ws-total text-success">+{{ formatCurrency(estimatedDailyPassiveIncome) }}/dia útil</h2>
                </div>

                <div class="ws-stats-row">
                    <div class="ws-stat">
                        <span class="ws-lbl">Acumulado em 21 Dias Úteis</span>
                        <strong class="ws-val text-success">+{{ formatCurrency(estimatedMonthlyPassiveIncome) }}/mês</strong>
                    </div>
                    <div class="ws-stat">
                        <span class="ws-lbl">Rentabilidade Média</span>
                        <strong class="ws-val">{{ String(weightedCdiPct).replace('.', ',') }}% do CDI</strong>
                    </div>
                </div>
            </section>

            <!-- Chips para filtrar uma caixinha específica ou ver todas -->
            <div v-if="piggybankStore.piggybanks.length > 0" class="sub-filters">
                <button
                    type="button"
                    class="filter-chip"
                    :class="{ active: selectedPiggyForDailyTab === 'ALL' }"
                    @click="selectedPiggyForDailyTab = 'ALL'"
                >
                    Todas as Caixinhas ({{ piggybankStore.piggybanks.length }})
                </button>
                <button
                    v-for="p in piggybankStore.piggybanks"
                    :key="p.id_piggybank"
                    type="button"
                    class="filter-chip"
                    :class="{ active: selectedPiggyForDailyTab === p.id_piggybank }"
                    @click="selectedPiggyForDailyTab = p.id_piggybank"
                >
                    {{ parseBankTitle(p).bankName }} • {{ parseBankTitle(p).productName }}
                </button>
            </div>

            <!-- Lista de Extratos Diários de cada Caixinha -->
            <div v-if="dailyTabPiggybanks.length > 0" class="daily-statements-grid">
                <div
                    v-for="piggy in dailyTabPiggybanks"
                    :key="piggy.id_piggybank"
                    class="daily-statement-card"
                    :style="{ borderTop: `3px solid ${getBankBrandColor(piggy.bank_name || piggy.title)}` }"
                >
                    <div class="dsc-header">
                        <div class="piggy-title-area">
                            <img
                                v-if="getBankLogoUrl(piggy.bank_name || piggy.title)"
                                :src="getBankLogoUrl(piggy.bank_name || piggy.title) ?? undefined"
                                :alt="piggy.title"
                                class="bank-logo-box"
                            />
                            <div v-else class="piggy-icon icon-indigo">
                                <PhBank weight="duotone" size="22" />
                            </div>
                            <div class="piggy-title-stack">
                                <span class="piggy-title">{{ parseBankTitle(piggy).bankName }} • {{ parseBankTitle(piggy).productName }}</span>
                                <span class="product-subtitle">
                                    Saldo: <strong>{{ formatCurrency(piggy.current_amount) }}</strong> • {{ formatRateBadge(piggy) }}
                                </span>
                            </div>
                        </div>

                        <span class="yield-inline-badge">
                            +{{ formatCurrency(getAccountMonthlyYield(piggy, true)) }}/mês
                        </span>
                    </div>

                    <!-- Editor de Calibração quando o usuário clica em uma linha "DD/MM +R$ X,XX" -->
                    <div v-if="isEditingDailyForPiggy(piggy.id_piggybank)" class="reconcile-inline-box">
                        <label>
                            Quanto rendeu no dia <strong>{{ editingDailyYieldDateLabel }}</strong> no app do {{ parseBankTitle(piggy).bankName }} (R$)?
                        </label>
                        <div class="reconcile-input-row">
                            <input
                                type="number"
                                step="0.01"
                                min="0"
                                v-model.number="dailyYieldInputBrl"
                                @keyup.enter="confirmEditDailyYield(piggy)"
                            />
                            <button class="btn-reconcile-confirm" @click="confirmEditDailyYield(piggy)">
                                Recalcular Taxa
                            </button>
                            <button class="btn-reconcile-cancel" @click="editingDailyYieldKey = null">
                                ✕
                            </button>
                        </div>
                    </div>

                    <!-- Tabela/Lista de Extrato Dia a Dia ("30/11 + R$ 2,57") -->
                    <div class="dsc-days-list">
                        <div
                            v-for="dayItem in piggybankStore.getRecentDailyYieldTimeline(piggy, 12)"
                            :key="dayItem.isoDate"
                            class="dsc-day-row"
                            :class="{ active: editingDailyYieldKey === `${piggy.id_piggybank}|${dayItem.dateLabel}` }"
                            @click="startEditDailyYield(piggy, dayItem.dateLabel, dayItem.netYieldBrl)"
                            title="Clique se o rendimento deste dia no app do banco estiver diferente"
                        >
                            <div class="dsc-day-left">
                                <span class="dsc-date-badge">{{ dayItem.dateLabel }}</span>
                                <span class="dsc-weekday">{{ dayItem.weekdayShort }}</span>
                            </div>

                            <div class="dsc-day-right">
                                <small class="dsc-gross">Bruto +{{ formatCurrency(dayItem.grossYieldBrl) }}</small>
                                <strong class="dsc-net">+ {{ formatCurrency(dayItem.netYieldBrl) }}</strong>
                                <span class="dsc-edit-hint">Editar ✏️</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- ABA 3: RENDA VARIÁVEL & CRIPTO -->
        <div v-if="activeTab === 'ativos'" class="tab-content">
            <VariableAssetsPanel />
        </div>  
    </div>

    <PiggybankModal 
        v-if="isCreateModalOpen" 
        :piggybankToEdit="editingPiggybank"
        @close="closeModal" 
    />
    
    <PiggybankTransaction 
        v-if="isTransactionModalOpen && transactionData.piggybank" 
        :piggybank="transactionData.piggybank" 
        :type="transactionData.type" 
        @close="isTransactionModalOpen = false" 
    />

    <ConfirmModal
        :isOpen="isConfirmingDeletePiggy"
        title="Excluir Conta / Aplicação?"
        message="Tem certeza que deseja excluir esta conta ou aplicação da sua Carteira Digital?"
        @confirm="executeDeletePiggy"
        @cancel="isConfirmingDeletePiggy = false"
    />
</template>

<style scoped>
    .text-success { color: var(--success-text); }
    .text-primary { color: var(--primary-color); }

    .investments-container {
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
    }

    .page-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 1rem;
    }

    .header-title-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.75rem;
        margin-bottom: 0.25rem;
    }

    .page-header h1 {
        font-size: 1.75rem;
        font-weight: 700;
        letter-spacing: -0.02em;
        margin: 0;
        color: var(--text-primary);
    }

    .vault-status-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 0.75rem;
        font-weight: 600;
        padding: 3px 10px;
        border-radius: 99px;
    }

    .vault-status-badge.unlocked {
        background: var(--success-bg);
        color: var(--success-text);
        border: 1px solid rgba(16, 185, 129, 0.25);
    }

    .vault-status-badge.locked {
        background: rgba(245, 158, 11, 0.12);
        color: #F59E0B;
        border: 1px solid rgba(245, 158, 11, 0.25);
    }

    .bcb-live-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 0.74rem;
        font-weight: 600;
        padding: 3px 10px;
        border-radius: 99px;
        background: var(--primary-subtle);
        color: var(--primary-color);
        border: 1px solid rgba(99, 102, 241, 0.25);
        font-feature-settings: "tnum";
    }

    .yield-pills-stack {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 0.4rem;
    }

    .auto-credited-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 0.72rem;
        font-weight: 600;
        color: var(--success-text);
        opacity: 0.9;
    }

    .reconcile-section {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
    }

    .pending-yield-alert {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.4rem;
        background: var(--success-bg);
        border: 1px solid rgba(16, 185, 129, 0.28);
        color: var(--success-text);
        padding: 0.45rem 0.65rem;
        border-radius: 9px;
        font-size: 0.72rem;
    }

    .py-info {
        display: flex;
        align-items: center;
        gap: 5px;
    }

    .py-info small {
        opacity: 0.8;
    }

    .py-actions {
        display: flex;
        gap: 4px;
    }

    .btn-py-apply,
    .btn-py-sync {
        border: none;
        border-radius: 6px;
        padding: 3px 7px;
        font-size: 0.68rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
    }

    .btn-py-apply {
        background: #10B981;
        color: #052E16;
    }

    .btn-py-sync {
        background: rgba(255, 255, 255, 0.12);
        color: var(--text-primary);
    }

    .yield-footer-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.5rem;
        padding-top: 0.15rem;
    }

    .earned-tag {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 0.72rem;
        color: var(--success-text);
    }

    .earned-tag.muted {
        color: var(--text-muted);
    }

    .btn-quick-reconcile {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.68rem;
        font-weight: 600;
        padding: 3px 8px;
        border-radius: 6px;
        cursor: pointer;
        transition: all 0.15s ease;
    }

    .btn-quick-reconcile:hover {
        color: var(--primary-color);
        border-color: var(--primary-color);
        background: var(--primary-subtle);
    }

    .reconcile-inline-box {
        background: var(--bg-elevated);
        border: 1px solid var(--primary-color);
        border-radius: 10px;
        padding: 0.65rem 0.75rem;
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
    }

    .reconcile-inline-box label {
        font-size: 0.73rem;
        font-weight: 600;
        color: var(--text-primary);
    }

    .reconcile-inline-box small {
        font-size: 0.66rem;
        color: var(--text-muted);
        line-height: 1.35;
    }

    .reconcile-input-row {
        display: flex;
        gap: 0.4rem;
    }

    .reconcile-input-row input {
        flex: 1;
        min-width: 0;
        padding: 0.35rem 0.6rem;
        font-size: 0.85rem;
        font-weight: 700;
    }

    .btn-reconcile-confirm {
        background: var(--primary-color);
        color: white;
        border: none;
        border-radius: 7px;
        padding: 0 0.75rem;
        font-size: 0.75rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
    }

    .btn-reconcile-cancel {
        background: transparent;
        color: var(--text-muted);
        border: 1px solid var(--border-color);
        border-radius: 7px;
        padding: 0 0.5rem;
        font-size: 0.75rem;
        cursor: pointer;
    }

    .subtitle {
        margin: 0;
        color: var(--text-secondary);
        font-size: 0.925rem;
    }

    /* === BARRA DE NAVEGAÇÃO & FILTROS === */
    .nav-toolbar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 1rem;
    }

    .tabs-bar {
        display: inline-flex;
        background-color: var(--bg-card);
        border: 1px solid var(--border-color);
        padding: 4px;
        border-radius: 12px;
        gap: 4px;
    }

    .tab-btn { 
        background: transparent;
        border: none;
        color: var(--text-secondary);
        font-size: 0.875rem;
        font-weight: 500;
        font-family: inherit;
        display: flex;
        align-items: center;
        gap: 0.5rem;
        cursor: pointer;
        padding: 0.5rem 1rem;
        border-radius: 8px;
        transition: all 0.15s ease;
    }

    .tab-btn:hover {
        color: var(--text-primary);
        background-color: var(--bg-hover);
    }

    .tab-btn.active {
        background-color: var(--primary-subtle);
        color: var(--primary-color);
        font-weight: 600;
    }

    .sub-filters {
        display: flex;
        gap: 0.45rem;
        flex-wrap: wrap;
    }

    .filter-chip {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 600;
        padding: 0.4rem 0.85rem;
        border-radius: 99px;
        cursor: pointer;
        transition: all 0.15s ease;
    }

    .filter-chip:hover {
        color: var(--text-primary);
        border-color: var(--text-muted);
    }

    .filter-chip.active {
        background: var(--primary-color);
        border-color: var(--primary-color);
        color: white;
    }

    .tab-content {
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
    }

    /* === 1. BARRA ENXUTA DE RESUMO DO PATRIMÔNIO === */
    .wealth-summary-bar {
        background: var(--card-highlight-bg);
        border: 1px solid var(--card-highlight-border);
        border-radius: 16px;
        padding: 1.25rem 1.5rem;
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 1.25rem;
        box-shadow: var(--shadow-sm);
    }

    .ws-main {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
    }

    .ws-eyebrow {
        font-size: 0.75rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--card-highlight-title);
    }

    .ws-total {
        margin: 0;
        font-size: 2rem;
        font-weight: 800;
        letter-spacing: -0.03em;
        color: var(--card-highlight-text);
        font-feature-settings: "tnum";
    }

    .ws-stats-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 1.75rem;
    }

    .ws-stat {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .ws-lbl {
        font-size: 0.74rem;
        font-weight: 500;
        color: var(--text-secondary);
    }

    .ws-val {
        font-size: 1.1rem;
        font-weight: 700;
        color: var(--text-primary);
        font-feature-settings: "tnum";
    }

    .icon-emerald {
        background: var(--success-bg);
        color: var(--success-text);
    }

    .icon-indigo {
        background: var(--primary-subtle);
        color: var(--primary-color);
    }

    .icon-btn.sync-btn:hover {
        color: var(--success-text);
        background: var(--success-bg);
    }

    .yield-inline-badge {
        display: inline-flex;
        align-items: center;
        background: var(--success-bg);
        color: var(--success-text);
        border: 1px solid rgba(16, 185, 129, 0.25);
        font-weight: 700;
        font-size: 0.75rem;
        padding: 3px 9px;
        border-radius: 99px;
        font-feature-settings: "tnum";
    }

    .goal-caption-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 0.72rem;
        color: var(--text-secondary);
        font-weight: 500;
        font-feature-settings: "tnum";
    }

    /* === 1.5. INFORMAÇÕES INTERESSANTES / INSIGHTS DA CARTEIRA === */
    .insights-strip {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 1rem;
    }

    .insight-tile {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 14px;
        padding: 0.95rem 1.15rem;
        display: flex;
        align-items: center;
        gap: 0.85rem;
        box-shadow: var(--shadow-sm);
    }

    .it-icon {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .icon-amber {
        background: rgba(245, 158, 11, 0.14);
        color: #F59E0B;
    }

    .it-body {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
    }

    .it-label {
        font-size: 0.72rem;
        font-weight: 600;
        color: var(--text-secondary);
        text-transform: uppercase;
        letter-spacing: 0.03em;
    }

    .it-value {
        font-size: 0.98rem;
        font-weight: 800;
        color: var(--text-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-feature-settings: "tnum";
    }

    .it-sub {
        font-size: 0.73rem;
        color: var(--text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-feature-settings: "tnum";
    }

    /* === 2. GRID DE CONTAS & CAIXINHAS (MODO COMPACTO QUE EXPANDE NO HOVER) === */
    .piggybanks-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 310px), 1fr));
        gap: 1rem;
        align-items: start;
    }

    .piggy-card {
        background-color: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        padding: 1.15rem 1.35rem;
        box-shadow: var(--shadow-sm);
        display: flex;
        flex-direction: column;
        gap: 0.65rem;
        cursor: pointer;
        transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
    }

    .piggy-card:hover,
    .piggy-card.is-expanded {
        transform: translateY(-2px);
        box-shadow: var(--shadow-md);
        border-color: rgba(99, 102, 241, 0.35);
    }

    .piggy-compact-top {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
    }

    .piggy-card .piggy-header-actions {
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.18s ease;
    }

    .piggy-card:hover .piggy-header-actions,
    .piggy-card.is-expanded .piggy-header-actions {
        opacity: 1;
        pointer-events: auto;
    }

    .piggy-expand-drawer {
        display: grid;
        grid-template-rows: 0fr;
        opacity: 0;
        transition: grid-template-rows 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease, margin-top 0.2s ease;
        margin-top: -0.25rem;
    }

    .piggy-card:hover .piggy-expand-drawer,
    .piggy-card.is-expanded .piggy-expand-drawer {
        grid-template-rows: 1fr;
        opacity: 1;
        margin-top: 0.25rem;
    }

    .piggy-expand-inner {
        overflow: hidden;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .smart-yield-suggestion {
        background: rgba(16, 185, 129, 0.08);
        border: 1px solid rgba(16, 185, 129, 0.28);
        border-radius: 11px;
        padding: 0.55rem 0.75rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 0.5rem;
    }

    .sys-text {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 0.74rem;
        color: var(--text-secondary);
        font-feature-settings: "tnum";
    }

    .sys-text strong {
        color: var(--text-primary);
    }

    .sys-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #10B981;
        box-shadow: 0 0 8px #10B981;
        flex-shrink: 0;
    }

    .sys-actions {
        display: flex;
        align-items: center;
        gap: 5px;
    }

    .btn-sys-confirm {
        background: #10B981;
        color: #052E16;
        border: none;
        border-radius: 6px;
        padding: 3px 9px;
        font-size: 0.7rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
    }

    .btn-sys-other {
        background: var(--bg-elevated);
        color: var(--text-secondary);
        border: 1px solid var(--border-color);
        border-radius: 6px;
        padding: 3px 8px;
        font-size: 0.7rem;
        font-weight: 600;
        cursor: pointer;
        font-family: inherit;
    }

    .btn-sys-other:hover {
        color: var(--text-primary);
        border-color: var(--primary-color);
    }

    .clickable-daily-badge {
        cursor: pointer;
        font-family: inherit;
        transition: all 0.15s ease;
    }

    .clickable-daily-badge:hover {
        border-color: var(--primary-color);
        color: var(--primary-color);
    }

    /* === ABA DEDICADA: EXTRATO DE RENDIMENTOS POR DIA ÚTIL === */
    .daily-statements-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr));
        gap: 1.25rem;
        align-items: start;
    }

    .daily-statement-card {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        padding: 1.25rem 1.4rem;
        display: flex;
        flex-direction: column;
        gap: 1rem;
        box-shadow: var(--shadow-sm);
    }

    .dsc-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.75rem;
        flex-wrap: wrap;
        padding-bottom: 0.85rem;
        border-bottom: 1px solid var(--border-color);
    }

    .dsc-days-list {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
        max-height: 360px;
        overflow-y: auto;
        padding-right: 4px;
    }

    .dsc-day-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.55rem 0.75rem;
        border-radius: 10px;
        background: var(--bg-elevated);
        border: 1px solid transparent;
        cursor: pointer;
        transition: all 0.15s ease;
    }

    .dsc-day-row:hover,
    .dsc-day-row.active {
        border-color: #10B981;
        background: rgba(16, 185, 129, 0.08);
    }

    .dsc-day-left {
        display: flex;
        align-items: center;
        gap: 0.65rem;
    }

    .dsc-date-badge {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        color: var(--text-primary);
        font-weight: 700;
        font-size: 0.78rem;
        padding: 3px 8px;
        border-radius: 7px;
        font-feature-settings: "tnum";
    }

    .dsc-weekday {
        font-size: 0.76rem;
        color: var(--text-secondary);
        font-weight: 500;
    }

    .dsc-day-right {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        font-feature-settings: "tnum";
    }

    .dsc-gross {
        font-size: 0.7rem;
        color: var(--text-muted);
    }

    .dsc-net {
        font-size: 0.88rem;
        font-weight: 800;
        color: var(--success-text);
    }

    .dsc-edit-hint {
        font-size: 0.68rem;
        font-weight: 600;
        color: var(--primary-color);
        opacity: 0;
        transition: opacity 0.15s ease;
    }

    .dsc-day-row:hover .dsc-edit-hint,
    .dsc-day-row.active .dsc-edit-hint {
        opacity: 1;
    }

    .piggy-title-area {
        display: flex;
        align-items: center;
        gap: 0.85rem;
    }

    .piggy-icon {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .bank-logo-box {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        object-fit: contain;
        background: white;
        padding: 3px;
        flex-shrink: 0;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
    }

    .piggy-title-stack {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .piggy-title {
        font-weight: 700;
        color: var(--text-primary);
        font-size: 1.05rem;
    }

    .product-subtitle {
        font-size: 0.78rem;
        color: var(--text-secondary);
        font-weight: 500;
    }

    /* Badges Técnicas (Indexador + Liquidez + Saldo) */
    .financial-badges-row {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
    }

    .fin-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 0.68rem;
        font-weight: 700;
        padding: 3px 8px;
        border-radius: 6px;
        letter-spacing: 0.01em;
    }

    .badge-rate {
        background: var(--primary-subtle);
        color: var(--primary-color);
        border: 1px solid rgba(99, 102, 241, 0.22);
    }

    .badge-daily {
        background: var(--bg-elevated);
        color: var(--text-secondary);
        border: 1px solid var(--border-color);
    }

    .badge-calibrated {
        background: rgba(16, 185, 129, 0.14);
        color: var(--success-text);
        border: 1px solid rgba(16, 185, 129, 0.35);
    }

    .tax-calibration-panel {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        padding-top: 0.35rem;
        border-top: 1px dashed var(--border-color);
    }

    .tax-mode-pills {
        display: flex;
        gap: 4px;
        flex-wrap: wrap;
    }

    .tax-pill {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.66rem;
        font-weight: 600;
        padding: 3px 7px;
        border-radius: 6px;
        cursor: pointer;
    }

    .tax-pill.active {
        background: var(--primary-subtle);
        color: var(--primary-color);
        border-color: var(--primary-color);
    }

    .tax-brl-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.4rem;
    }

    .tax-brl-grid span,
    .tax-pct-row span {
        display: block;
        font-size: 0.66rem;
        color: var(--text-secondary);
        margin-bottom: 2px;
    }

    .tax-brl-grid input,
    .tax-pct-row input {
        width: 100%;
        padding: 0.3rem 0.5rem;
        font-size: 0.78rem;
    }

    .tax-pct-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .tax-pct-row input {
        max-width: 90px;
    }

    .calibration-learned-preview {
        background: var(--success-bg);
        color: var(--success-text);
        border: 1px solid rgba(16, 185, 129, 0.28);
        padding: 4px 8px;
        border-radius: 6px;
        font-size: 0.68rem;
        line-height: 1.35;
    }

    .proventos-sync-checkbox {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        padding-top: 0.4rem;
        margin-top: 0.15rem;
        border-top: 1px dashed var(--border-color);
        font-size: 0.7rem !important;
        font-weight: 500 !important;
        color: var(--text-secondary) !important;
        cursor: pointer;
    }

    .proventos-sync-checkbox input[type="checkbox"] {
        width: 15px;
        height: 15px;
        accent-color: #10B981;
        cursor: pointer;
        flex-shrink: 0;
    }

    .badge-locked-date {
        background: rgba(245, 158, 11, 0.14);
        color: #F59E0B;
        border: 1px solid rgba(245, 158, 11, 0.28);
    }

    .badge-composes {
        background: var(--success-bg);
        color: var(--success-text);
    }

    .badge-isolated {
        background: var(--bg-elevated);
        color: var(--text-muted);
    }

    .piggy-header-actions {
        display: flex;
        align-items: center;
        gap: 4px;
    }

    .icon-btn {
        background: transparent;
        border: none;
        color: var(--text-muted);
        width: 30px;
        height: 30px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: all 0.15s;
    }

    .icon-btn.edit-btn:hover {
        color: var(--primary-color);
        background: var(--primary-subtle);
    }

    .icon-btn.delete-btn:hover {
        color: var(--danger-color);
        background: var(--danger-bg);
    }

    .piggy-balance-area {
        display: flex;
        flex-direction: column;
        gap: 0.7rem;
    }

    .amount-row {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
    }

    .piggy-amount {
        font-size: 1.75rem;
        font-weight: 800;
        color: var(--text-primary);
        margin: 0;
        letter-spacing: -0.025em;
        font-feature-settings: "tnum";
    }

    .pct-ring {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        color: var(--text-primary);
        font-weight: 700;
        font-size: 0.74rem;
        padding: 3px 9px;
        border-radius: 99px;
        font-feature-settings: "tnum";
    }

    .pct-ring.completed {
        background: var(--success-bg);
        color: var(--success-text);
        border-color: rgba(16, 185, 129, 0.3);
    }

    .progress-bar {
        width: 100%;
        height: 7px;
        background-color: var(--bg-elevated);
        border-radius: 99px;
        overflow: hidden;
    }

    .progress-fill {
        height: 100%;
        border-radius: 99px;
        transition: width 0.35s ease;
    }

    .piggy-metrics-box {
        display: grid;
        grid-template-columns: 1fr 1fr 1fr;
        gap: 0.5rem;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        border-radius: 11px;
        padding: 0.65rem 0.8rem;
    }

    .pm-col {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .pm-col.align-right {
        text-align: right;
    }

    .pm-lbl {
        font-size: 0.68rem;
        color: var(--text-muted);
        font-weight: 500;
    }

    .pm-val {
        font-size: 0.78rem;
        font-weight: 700;
        color: var(--text-primary);
        font-feature-settings: "tnum";
    }

    .piggy-buttons {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.65rem;
    }

    .btn-action {
        height: 38px;
        border-radius: 10px;
        font-family: inherit;
        font-size: 0.825rem;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        cursor: pointer;
        transition: all 0.15s ease;
    }

    .btn-action.deposit {
        background: var(--primary-subtle);
        color: var(--primary-color);
        border: 1px solid rgba(99, 102, 241, 0.28);
    }

    .btn-action.deposit:hover {
        background: var(--primary-color);
        color: white;
    }

    .btn-action.withdraw {
        background: transparent;
        color: var(--text-secondary);
        border: 1px solid var(--border-color);
    }

    .btn-action.withdraw:hover:not(:disabled) {
        background: var(--bg-hover);
        color: var(--text-primary);
        border-color: var(--text-muted);
    }

    .btn-action.withdraw.is-locked-maturity {
        background: rgba(245, 158, 11, 0.08);
        border-color: rgba(245, 158, 11, 0.25);
        color: #F59E0B;
        cursor: not-allowed;
        font-size: 0.76rem;
    }

    /* Card Fantasma "+ Adicionar Conta / Aplicação" */
    .add-piggy-ghost {
        background: transparent;
        border: 1.5px dashed var(--border-color);
        border-radius: 16px;
        padding: 1.25rem;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.75rem;
        cursor: pointer;
        color: var(--text-secondary);
        font-family: inherit;
        min-height: 112px;
        transition: all 0.18s ease;
    }

    .add-piggy-ghost:hover {
        border-color: var(--primary-color);
        background: var(--primary-subtle);
        color: var(--text-primary);
    }

    .ghost-circle {
        width: 48px;
        height: 48px;
        border-radius: 50%;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        color: var(--primary-color);
        display: flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 0.25rem;
    }

    .add-piggy-ghost strong {
        font-size: 0.95rem;
        color: var(--text-primary);
    }

    .add-piggy-ghost span {
        font-size: 0.78rem;
        color: var(--text-secondary);
        max-width: 240px;
        line-height: 1.45;
    }

    .empty-vault-card {
        background: var(--bg-card);
        border: 1px dashed var(--border-color);
        border-radius: 18px;
        padding: 3.5rem 2rem;
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 0.5rem;
    }

    .empty-vault-card h3 {
        margin: 0;
        font-size: 1.2rem;
        color: var(--text-primary);
    }

    .empty-vault-card p {
        margin: 0;
        color: var(--text-secondary);
        max-width: 440px;
        font-size: 0.9rem;
    }

    /* === PAINEL COFRE BLOQUEADO (ZERO-TRUST) === */
    .vault-locked-panel {
        position: relative;
        overflow: hidden;
        background-color: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 18px;
        padding: 3.5rem 2rem;
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 1rem;
        box-shadow: var(--shadow-sm);
    }

    .vault-locked-glow {
        position: absolute;
        top: -80px;
        width: 320px;
        height: 220px;
        background: radial-gradient(circle, rgba(245, 158, 11, 0.12) 0%, transparent 70%);
        pointer-events: none;
    }

    .vault-locked-icon {
        width: 64px;
        height: 64px;
        border-radius: 16px;
        background: rgba(245, 158, 11, 0.12);
        border: 1px solid rgba(245, 158, 11, 0.25);
        color: #F59E0B;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .vault-locked-panel h2 {
        margin: 0.25rem 0 0 0;
        font-size: 1.35rem;
        font-weight: 700;
        color: var(--text-primary);
    }

    .vault-locked-panel p {
        margin: 0;
        max-width: 520px;
        font-size: 0.925rem;
        line-height: 1.55;
        color: var(--text-secondary);
    }

    .locked-masked-preview {
        display: flex;
        gap: 1rem;
        margin: 0.75rem 0;
        flex-wrap: wrap;
        justify-content: center;
    }

    .masked-box {
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        border-radius: 12px;
        padding: 0.85rem 1.5rem;
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        min-width: 180px;
    }

    .masked-box span {
        font-size: 0.75rem;
        color: var(--text-muted);
    }

    .masked-box strong {
        font-size: 1.25rem;
        color: var(--text-secondary);
        letter-spacing: 0.08em;
        filter: blur(1.5px);
        user-select: none;
    }

    /* === ABA CARTEIRA DE ATIVOS === */
    .assets-roadmap-card {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 18px;
        padding: 2rem;
        display: flex;
        flex-direction: column;
        gap: 1.75rem;
        box-shadow: var(--shadow-sm);
    }

    .roadmap-top {
        display: flex;
        align-items: center;
        gap: 1.25rem;
        flex-wrap: wrap;
    }

    .roadmap-top h3 {
        margin: 0 0 0.25rem 0;
        font-size: 1.25rem;
        color: var(--text-primary);
    }

    .roadmap-top p {
        margin: 0;
        font-size: 0.9rem;
        color: var(--text-secondary);
    }

    .asset-classes-preview {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 1rem;
    }

    .asset-preview-item {
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        border-radius: 12px;
        padding: 1.15rem;
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    .asset-preview-item strong {
        font-size: 0.925rem;
        color: var(--text-primary);
    }

    .asset-preview-item span {
        font-size: 0.78rem;
        color: var(--text-secondary);
    }

    @media (max-width: 960px) {
        .wealth-overview-grid,
        .asset-classes-preview {
            grid-template-columns: 1fr;
        }
    }

    @media (max-width: 640px) {
        .page-header h1 {
            font-size: 1.35rem;
        }
        .hero-total-val {
            font-size: 1.8rem;
        }
        .wealth-hero-card {
            padding: 1.2rem;
        }
        .hero-footer-stats {
            grid-template-columns: 1fr;
            gap: 0.75rem;
        }
        .yield-pill {
            white-space: normal;
            line-height: 1.35;
            border-radius: 12px;
        }
        .piggy-card {
            padding: 1.1rem;
        }
        .piggy-amount {
            font-size: 1.45rem;
        }
        .piggy-metrics-box {
            grid-template-columns: 1fr;
            gap: 0.55rem;
        }
        .pm-col {
            flex-direction: row;
            justify-content: space-between;
            align-items: center;
        }
        .pm-col.align-right {
            text-align: left;
        }
        .yield-footer-row {
            flex-direction: column;
            align-items: flex-start;
            gap: 0.5rem;
        }
        .btn-quick-reconcile {
            width: 100%;
            justify-content: center;
            padding: 0.45rem 0.75rem;
        }
        .tabs-bar {
            width: 100%;
            flex-wrap: wrap;
        }
        .tab-btn {
            flex: 1 1 auto;
            justify-content: center;
            font-size: 0.78rem;
            padding: 0.55rem 0.6rem;
        }
        .yield-pills-stack {
            align-items: flex-start;
        }
        .icon-btn {
            width: 36px;
            height: 36px;
        }
    }
</style>
