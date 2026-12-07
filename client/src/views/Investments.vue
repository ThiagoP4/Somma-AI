<script setup lang="ts">
    import { ref, onMounted, computed, watch } from 'vue';
    import { usePiggybankStore, type Piggybank } from '../stores/usePiggybankStore';
    import { useAssetsStore } from '../stores/useAssetsStore';
    import { useAlertStore } from '../stores/useAlertStore';
    import { useCoupleStore } from '../stores/useCoupleStore';
    import {
        PhWallet, PhTrendUp, PhPlus, PhTrash, PhPencilSimple, PhArrowDownLeft,
        PhArrowUpRight, PhLockKey, PhArrowsClockwise,
        PhBank, PhArrowLeft, PhCaretRight
    } from '@phosphor-icons/vue';
    import PiggybankModal from '../components/Piggybank/PiggybankModal.vue';
    import PiggybankTransaction from '../components/Piggybank/PiggybankTransaction.vue';
    import VariableAssetsPanel from '../components/Investments/VariableAssetsPanel.vue';
    import ConfirmModal from '../components/ConfirmModal.vue';
    import VueApexCharts from 'vue3-apexcharts';
    import type { ApexOptions } from 'apexcharts';
    import { getBankLogoUrl, getBankBrandColor, findBankFromText } from '../utils/banks';

    const piggybankStore = usePiggybankStore();
    const assetsStore = useAssetsStore();
    const coupleStore = useCoupleStore();
    const { showAlert } = useAlertStore();

    watch(() => coupleStore.workspaceVersion, async () => {
        await Promise.all([
            piggybankStore.fetchPiggybanks(),
            assetsStore.fetchAssets()
        ]);
        selectedPiggyId.value = piggybankStore.piggybanks[0]?.id_piggybank || null;
    });
    const isConfirmingDeletePiggy = ref(false);
    const piggyIdToDelete = ref<string | null>(null);

    const activeTab = ref<'cofrinhos' | 'ativos'>('cofrinhos');
    const selectedPiggyId = ref<string | null>(null);
    const mobileDetailOpen = ref(false);

    const selectPiggybank = (piggyId: string) => {
        if (selectedPiggyId.value !== piggyId) {
            reconcilingId.value = null;
            editingDailyYieldKey.value = null;
        }
        selectedPiggyId.value = piggyId;
        mobileDetailOpen.value = true;
    };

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
        const taxNote = res?.taxAutoAdjusted
            ? ` (IR ajustado automaticamente para ${res.newEffectiveTaxPct}%)`
            : '';
        if (res?.proventoSync) {
            showAlert(
                `Confirmado! +${formatCurrency(res.gain)} registrados no histórico e consolidados em "${res.proventoSync.title}"${taxNote}.`,
                'success'
            );
        } else {
            showAlert(`Saldo confirmado com sucesso!${taxNote}`, 'success');
        }
    };

    const startReconcile = (piggy: Piggybank) => {
        reconcilingId.value = piggy.id_piggybank;
        // Pré-preenche com o valor estimado do dia (ex: 101 em vez de 100) para facilitar o ajuste fino dos centavos
        const suggestion = getPendingSuggestion(piggy);
        reconcileInputAmount.value = suggestion
            ? suggestion.expectedBalance
            : Number(piggy.current_amount || 0);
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

    const sortedPiggybanks = computed(() => {
        return [...piggybankStore.piggybanks].sort((a, b) => Number(b.current_amount || 0) - Number(a.current_amount || 0));
    });

    const selectedPiggybank = computed<Piggybank | null>(() => {
        const list = sortedPiggybanks.value;
        if (list.length === 0) return null;
        if (selectedPiggyId.value) {
            const found = list.find(p => p.id_piggybank === selectedPiggyId.value);
            if (found) return found;
        }
        return list[0] || null;
    });

    const bankDistribution = computed(() => {
        const map = new Map<string, number>();
        for (const p of piggybankStore.piggybanks) {
            const name = parseBankTitle(p).bankName;
            map.set(name, (map.get(name) || 0) + Number(p.current_amount || 0));
        }
        const total = totalPatrimonio.value || 1;
        return Array.from(map.entries())
            .filter(([, amount]) => amount > 0)
            .map(([bank, amount]) => ({
                bank,
                amount: Number(amount.toFixed(2)),
                pct: Math.round((amount / total) * 100),
                color: getBankBrandColor(bank)
            }))
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 4);
    });

    const bankDonutSeries = computed(() => bankDistribution.value.map(b => b.amount));

    const bankDonutOptions = computed<ApexOptions>(() => ({
        labels: bankDistribution.value.map(b => b.bank),
        colors: bankDistribution.value.map(b => b.color),
        chart: {
            type: 'donut',
            fontFamily: 'Inter, sans-serif',
            background: 'transparent',
            sparkline: { enabled: true }
        },
        legend: { show: false },
        dataLabels: { enabled: false },
        stroke: { show: true, width: 2, colors: ['var(--bg-card)'] },
        tooltip: {
            theme: 'dark',
            y: {
                formatter: (val: number) => formatCurrency(val)
            }
        },
        plotOptions: {
            pie: {
                donut: {
                    size: '73%',
                    labels: { show: false }
                }
            }
        }
    }));

    // Curva de Projeção de 12 Meses para a Aplicação Selecionada (respeitando a queda regressiva do IR nos degraus de 180/360/720d)
    const selectedProjectionData = computed(() => {
        const piggy = selectedPiggybank.value;
        if (!piggy) return { labels: [] as string[], values: [] as number[], finalAmount: 0, gain12m: 0 };
        const base = Number(piggy.current_amount || 0);
        const dailyRate = piggybankStore.getDailyBusinessYieldRate(piggy);
        const grossMonthlyRate = Math.pow(1 + dailyRate, 21) - 1;
        const currentIrPct = piggybankStore.getEstimatedIrRatePct(piggy);
        const currentStatutoryPct = piggybankStore.getStatutoryIrRatePct(piggy, 0);

        const labels: string[] = [];
        const values: number[] = [];
        let running = base;

        for (let m = 0; m <= 12; m++) {
            labels.push(m === 0 ? 'Hoje' : `+${m}m`);
            if (m === 0) {
                values.push(Math.round(running * 100) / 100);
                continue;
            }
            const futureStatutoryPct = piggybankStore.getStatutoryIrRatePct(piggy, m * 30);
            // Se o futuro mês cruzar um degrau menor da tabela regressiva (ou sair do IOF), aplica a alíquota menor
            const monthIrPct = futureStatutoryPct < currentStatutoryPct
                ? Math.min(currentIrPct, futureStatutoryPct)
                : (m >= 1 && currentIrPct > 24 ? futureStatutoryPct : currentIrPct);
            const netMonthlyRate = Math.max(0, grossMonthlyRate * (1 - monthIrPct / 100));
            running = running * (1 + netMonthlyRate);
            values.push(Math.round(running * 100) / 100);
        }
        const finalAmount = values[values.length - 1] ?? base;
        return {
            labels,
            values,
            finalAmount,
            gain12m: Math.max(0, Math.round((finalAmount - base) * 100) / 100)
        };
    });

    const projectionChartSeries = computed(() => ([
        {
            name: 'Saldo projetado',
            data: selectedProjectionData.value.values
        }
    ]));

    const projectionChartOptions = computed<ApexOptions>(() => ({
        chart: {
            type: 'area',
            fontFamily: 'Inter, sans-serif',
            background: 'transparent',
            toolbar: { show: false },
            zoom: { enabled: false },
            sparkline: { enabled: false }
        },
        stroke: {
            curve: 'smooth',
            width: 2.5
        },
        colors: ['#10B981'],
        fill: {
            type: 'gradient',
            gradient: {
                shadeIntensity: 1,
                opacityFrom: 0.32,
                opacityTo: 0.02,
                stops: [0, 95, 100]
            }
        },
        dataLabels: { enabled: false },
        grid: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            strokeDashArray: 4,
            padding: { left: 4, right: 6, top: -6, bottom: -6 }
        },
        xaxis: {
            categories: selectedProjectionData.value.labels,
            axisBorder: { show: false },
            axisTicks: { show: false },
            tickAmount: 4,
            labels: {
                style: {
                    colors: '#64748B',
                    fontSize: '10px'
                }
            }
        },
        yaxis: {
            show: false
        },
        tooltip: {
            theme: 'dark',
            y: {
                formatter: (val: number) => formatCurrency(val)
            }
        }
    }));

    const formatCurrency = (value: number) => {
        return new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'BRL'
        }).format(value || 0);
    };
</script>

<template>
    <div class="investments-container" :class="{ 'lock-viewport': activeTab === 'cofrinhos' }">
        <!-- Cabeçalho Enxuto: Título + Abas + Botão -->
        <header class="page-header">
            <div class="header-left-group">
                <h1>Investimentos</h1>
                <div class="tabs-bar">
                    <button
                        class="tab-btn"
                        :class="{ active: activeTab === 'cofrinhos' }"
                        @click="activeTab = 'cofrinhos'"
                    >
                        <PhWallet size="17" :weight="activeTab === 'cofrinhos' ? 'fill' : 'regular'" />
                        <span>Renda Fixa ({{ piggybankStore.piggybanks.length }})</span>
                    </button>
                    <button
                        class="tab-btn"
                        :class="{ active: activeTab === 'ativos' }"
                        @click="activeTab = 'ativos'"
                    >
                        <PhTrendUp size="17" :weight="activeTab === 'ativos' ? 'bold' : 'regular'" />
                        <span>Renda Variável ({{ assetsStore.assets.length }})</span>
                    </button>
                </div>
            </div>

            <div class="header-actions" v-if="activeTab === 'cofrinhos'">
                <button class="btn-primary" @click="openCreateModal">
                    <PhPlus size="16" weight="bold" />
                    Nova Aplicação
                </button>
            </div>
        </header>

        <div v-if="activeTab === 'cofrinhos'" class="tab-content">
            <div v-if="piggybankStore.isLoading" class="loading-box">
                Carregando sua carteira...
            </div>

            <!-- SHELL ÚNICO UNIFICADO (SEM BANNER ESTICADO SOLTO E SEM VAZIOS DE 800PX) -->
            <div
                v-else-if="sortedPiggybanks.length > 0"
                class="wealth-shell"
                :class="{ 'mobile-detail-active': mobileDetailOpen }"
            >
                <!-- COLUNA ESQUERDA INTEGRADA: PATRIMÔNIO NO TOPO + LISTA DE APLICAÇÕES -->
                <aside class="wealth-rail">
                    <div class="rail-hero">
                        <span class="rail-badge">Patrimônio Renda Fixa</span>
                        <h2 class="rail-total">{{ formatCurrency(totalPatrimonio) }}</h2>
                        <div class="rail-yield-row">
                            <strong class="text-success">+{{ formatCurrency(estimatedMonthlyPassiveIncome) }}/mês</strong>
                            <span class="rail-sep">•</span>
                            <span>+{{ formatCurrency(estimatedDailyPassiveIncome) }}/dia</span>
                        </div>
                    </div>

                    <div class="rail-list">
                        <button
                            v-for="piggy in sortedPiggybanks"
                            :key="piggy.id_piggybank"
                            type="button"
                            class="pos-item"
                            :class="{ active: selectedPiggybank?.id_piggybank === piggy.id_piggybank }"
                            @click="selectPiggybank(piggy.id_piggybank)"
                        >
                            <div class="pos-left">
                                <img
                                    v-if="getBankLogoUrl(piggy.bank_name || piggy.title)"
                                    :src="getBankLogoUrl(piggy.bank_name || piggy.title) ?? undefined"
                                    :alt="piggy.title"
                                    class="pos-logo"
                                />
                                <div v-else class="pos-logo-fallback">
                                    <PhBank weight="duotone" size="20" />
                                </div>

                                <div class="pos-info">
                                    <div class="pos-name-row">
                                        <strong class="pos-name">{{ parseBankTitle(piggy).productName }}</strong>
                                        <span v-if="getPendingSuggestion(piggy)" class="pos-pending-dot"></span>
                                    </div>
                                    <span class="pos-sub">{{ parseBankTitle(piggy).bankName }}</span>
                                </div>
                            </div>

                            <strong class="pos-balance">{{ formatCurrency(piggy.current_amount) }}</strong>
                            <PhCaretRight size="14" weight="bold" class="pos-mobile-chevron" />
                        </button>
                    </div>
                </aside>

                <!-- COLUNA DIREITA: BENTO PROPORCIONAL (POSIÇÃO À ESQUERDA + RENDIMENTOS DIÁRIOS À DIREITA) -->
                <section v-if="selectedPiggybank" class="wealth-detail">
                    <button type="button" class="btn-mobile-back" @click="mobileDetailOpen = false">
                        <PhArrowLeft size="15" weight="bold" />
                        <span>Voltar</span>
                    </button>

                    <!-- Cabeçalho Limpo da Aplicação -->
                    <header class="wd-header">
                        <div class="wd-brand">
                            <img
                                v-if="getBankLogoUrl(selectedPiggybank.bank_name || selectedPiggybank.title)"
                                :src="getBankLogoUrl(selectedPiggybank.bank_name || selectedPiggybank.title) ?? undefined"
                                :alt="selectedPiggybank.title"
                                class="wd-logo"
                            />
                            <div v-else class="wd-logo-fallback">
                                <PhBank weight="duotone" size="24" />
                            </div>

                            <div class="wd-title-stack">
                                <h3>{{ parseBankTitle(selectedPiggybank).productName }}</h3>
                                <p>
                                    {{ parseBankTitle(selectedPiggybank).bankName }} • {{ formatRateBadge(selectedPiggybank) }}
                                    <template v-if="selectedPiggybank.liquidity === 'maturity'">
                                        • Vence {{ formatMaturityDate(selectedPiggybank.maturity_date) }}
                                    </template>
                                </p>
                            </div>
                        </div>

                        <div class="wd-actions">
                            <button
                                type="button"
                                class="wd-action-btn sync-btn"
                                :class="{ active: reconcilingId === selectedPiggybank.id_piggybank }"
                                title="Atualizar saldo real do banco"
                                @click="reconcilingId === selectedPiggybank.id_piggybank ? (reconcilingId = null) : startReconcile(selectedPiggybank)"
                            >
                                <PhArrowsClockwise size="15" weight="bold" />
                                <span>Atualizar</span>
                            </button>
                            <button
                                type="button"
                                class="wd-action-btn edit-btn"
                                @click="openEditModal(selectedPiggybank)"
                                title="Editar aplicação"
                            >
                                <PhPencilSimple size="15" weight="bold" />
                                <span>Editar</span>
                            </button>
                            <button
                                type="button"
                                class="wd-action-btn delete-btn"
                                @click="handleDelete(selectedPiggybank.id_piggybank)"
                                title="Excluir aplicação"
                            >
                                <PhTrash size="15" weight="bold" />
                                <span>Excluir</span>
                            </button>
                        </div>
                    </header>

                    <!-- Grid Interno 2 Colunas (Mesma proporção visual da Home — zero linhas esticadas!) -->
                    <div class="detail-bento">
                        <!-- Coluna A: Card Principal de Saldo, Meta e Operações -->
                        <div class="detail-left-col">
                            <div class="position-hero-card">
                                <div class="phc-top">
                                    <span class="phc-label">Saldo aplicado</span>
                                    <span
                                        v-if="getAccountMonthlyYield(selectedPiggybank, true) > 0"
                                        class="phc-yield-pill"
                                    >
                                        +{{ formatCurrency(getAccountMonthlyYield(selectedPiggybank, true)) }}/mês
                                    </span>
                                </div>

                                <div class="phc-amount">{{ formatCurrency(selectedPiggybank.current_amount) }}</div>

                                <div v-if="Number(selectedPiggybank.target_amount) > 0" class="phc-goal">
                                    <div class="goal-caption-row">
                                        <span>Meta {{ formatCurrency(Number(selectedPiggybank.target_amount)) }}</span>
                                        <strong>{{ calculateProgress(selectedPiggybank.current_amount, Number(selectedPiggybank.target_amount)) }}%</strong>
                                    </div>
                                    <div class="progress-bar">
                                        <div
                                            class="progress-fill"
                                            :style="{ width: `${calculateProgress(selectedPiggybank.current_amount, Number(selectedPiggybank.target_amount))}%` }"
                                        ></div>
                                    </div>
                                </div>

                                <div class="phc-buttons">
                                    <button
                                        type="button"
                                        class="btn-action deposit"
                                        @click="openTransactionModal(selectedPiggybank, 'deposit')"
                                    >
                                        <PhArrowDownLeft size="16" weight="bold" />
                                        <span>Aportar</span>
                                    </button>
                                    <button
                                        type="button"
                                        class="btn-action withdraw"
                                        :class="{ 'is-locked-maturity': isLockedUntilMaturity(selectedPiggybank) }"
                                        :disabled="isLockedUntilMaturity(selectedPiggybank)"
                                        @click="openTransactionModal(selectedPiggybank, 'withdraw')"
                                    >
                                        <PhLockKey v-if="isLockedUntilMaturity(selectedPiggybank)" size="15" weight="fill" />
                                        <PhArrowUpRight v-else size="16" weight="bold" />
                                        <span>Resgatar</span>
                                    </button>
                                </div>
                            </div>

                            <!-- Confirmação proporcional de saldo do dia -->
                            <div
                                v-if="getPendingSuggestion(selectedPiggybank) && reconcilingId !== selectedPiggybank.id_piggybank"
                                class="pending-card-compact"
                            >
                                <div class="pcc-info">
                                    <span class="spb-dot"></span>
                                    <div>
                                        <span>Estimado hoje no banco</span>
                                        <strong>
                                            {{ formatCurrency(getPendingSuggestion(selectedPiggybank)!.expectedBalance) }}
                                            <em class="text-success">(+{{ formatCurrency(getPendingSuggestion(selectedPiggybank)!.netGain) }})</em>
                                        </strong>
                                    </div>
                                </div>
                                <div class="spb-actions">
                                    <button type="button" class="btn-spb-confirm" @click="acceptSuggestedBalance(selectedPiggybank)">
                                        Confirmar
                                    </button>
                                    <button type="button" class="btn-spb-other" @click="startReconcile(selectedPiggybank)">
                                        Outro
                                    </button>
                                </div>
                            </div>

                            <!-- Ajuste manual do saldo -->
                            <div v-if="reconcilingId === selectedPiggybank.id_piggybank" class="reconcile-inline-box">
                                <div class="reconcile-label-row">
                                    <label>Saldo atual no app do banco:</label>
                                    <span v-if="getPendingSuggestion(selectedPiggybank)" class="reconcile-hint">
                                        Antes: {{ formatCurrency(selectedPiggybank.current_amount) }} • Est.: {{ formatCurrency(getPendingSuggestion(selectedPiggybank)!.expectedBalance) }}
                                    </span>
                                </div>
                                <div class="reconcile-input-row">
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        v-model.number="reconcileInputAmount"
                                        @keyup.enter="confirmReconcile(selectedPiggybank)"
                                    />
                                    <button class="btn-reconcile-confirm" @click="confirmReconcile(selectedPiggybank)">
                                        Salvar
                                    </button>
                                    <button class="btn-reconcile-cancel" @click="reconcilingId = null">
                                        ✕
                                    </button>
                                </div>

                                <label v-if="getReconcileAnalysis(selectedPiggybank).organicYieldBrl > 0" class="proventos-sync-checkbox">
                                    <input type="checkbox" v-model="syncToMonthlyProventos" />
                                    <span>Lançar <strong>+{{ formatCurrency(getReconcileAnalysis(selectedPiggybank).organicYieldBrl) }}</strong> em Proventos</span>
                                </label>
                            </div>

                            <!-- Card Inferior da Coluna A: Divisão por Banco (Donut igual da Home, preenchendo o Bento com simetria!) -->
                            <div v-if="bankDistribution.length > 0" class="bank-donut-card">
                                <div class="rdf-chart">
                                    <VueApexCharts
                                        type="donut"
                                        width="110"
                                        height="110"
                                        :options="bankDonutOptions"
                                        :series="bankDonutSeries"
                                    />
                                </div>
                                <div class="rdf-legend">
                                    <span class="rdf-eyebrow">Divisão por Banco</span>
                                    <div class="rdf-item" v-for="item in bankDistribution" :key="item.bank">
                                        <div class="rdf-name">
                                            <i class="rdf-dot" :style="{ backgroundColor: item.color }"></i>
                                            <span>{{ item.bank }}</span>
                                        </div>
                                        <div class="rdf-vals">
                                            <small>{{ formatCurrency(item.amount) }}</small>
                                            <strong>{{ item.pct }}%</strong>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- Coluna B: Curva de Evolução 12 Meses + Grade Compacta de Dias com Edição In-Place -->
                        <div class="daily-yield-card">
                            <div class="dyc-header">
                                <div>
                                    <h4>Projeção em 12 Meses</h4>
                                    <span v-if="selectedProjectionData.gain12m > 0" class="dyc-sub-gain text-success">
                                        {{ formatCurrency(selectedProjectionData.finalAmount) }} (+{{ formatCurrency(selectedProjectionData.gain12m) }})
                                    </span>
                                </div>
                                <span v-if="getAccountDailyYield(selectedPiggybank, true) > 0" class="dyc-badge">
                                    +{{ formatCurrency(getAccountDailyYield(selectedPiggybank, true)) }}/dia
                                </span>
                            </div>

                            <!-- Curva Suave de Crescimento (Elimina o vazio morto e dá visual de carteira real) -->
                            <div v-if="getAccountDailyYield(selectedPiggybank, true) > 0" class="dyc-chart-box">
                                <VueApexCharts
                                    type="area"
                                    height="148"
                                    :options="projectionChartOptions"
                                    :series="projectionChartSeries"
                                />
                            </div>

                            <!-- Últimos 6 Dias Úteis com Edição Direta Dentro do Próprio Card -->
                            <template v-if="getAccountDailyYield(selectedPiggybank, true) > 0">
                                <div class="dyc-days-caption">
                                    <span>Últimos dias úteis</span>
                                    <small>Toque no card para editar</small>
                                </div>

                                <div class="dyc-grid">
                                    <div
                                        v-for="dayItem in piggybankStore.getRecentDailyYieldTimeline(selectedPiggybank, 6)"
                                        :key="dayItem.isoDate"
                                        class="dyc-tile"
                                        :class="{ active: editingDailyYieldKey === `${selectedPiggybank.id_piggybank}|${dayItem.dateLabel}` }"
                                        @click="editingDailyYieldKey !== `${selectedPiggybank.id_piggybank}|${dayItem.dateLabel}` && startEditDailyYield(selectedPiggybank, dayItem.dateLabel, dayItem.netYieldBrl)"
                                    >
                                        <!-- Modo Edição In-Place dentro do próprio card -->
                                        <div
                                            v-if="editingDailyYieldKey === `${selectedPiggybank.id_piggybank}|${dayItem.dateLabel}`"
                                            class="dyc-inline-edit"
                                            @click.stop
                                        >
                                            <span class="die-date">{{ dayItem.dateLabel }}</span>
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                v-model.number="dailyYieldInputBrl"
                                                @keyup.enter="confirmEditDailyYield(selectedPiggybank)"
                                                @keyup.esc="editingDailyYieldKey = null"
                                                autofocus
                                            />
                                            <button type="button" class="btn-tile-ok" @click="confirmEditDailyYield(selectedPiggybank)" title="Salvar">✓</button>
                                            <button type="button" class="btn-tile-cancel" @click="editingDailyYieldKey = null" title="Cancelar">✕</button>
                                        </div>

                                        <!-- Modo Leitura Limpo -->
                                        <template v-else>
                                            <div class="dyc-tile-date">
                                                <strong>
                                                    {{ dayItem.dateLabel }}
                                                    <i
                                                        v-if="dayItem.isRecorded"
                                                        class="recorded-dot"
                                                        :title="dayItem.source === 'reconciled' ? 'Valor real conciliado (fin_yield)' : 'Valor confirmado no histórico (fin_yield)'"
                                                    ></i>
                                                </strong>
                                                <span>{{ dayItem.weekdayShort }}</span>
                                            </div>
                                            <strong class="dyc-val text-success">+{{ formatCurrency(dayItem.netYieldBrl) }}</strong>
                                        </template>
                                    </div>
                                </div>
                            </template>
                            <div v-else class="dyc-empty">
                                Conta configurada sem remuneração diária.
                            </div>
                        </div>
                    </div>
                </section>
            </div>

            <div v-else class="empty-vault-card">
                <div class="ghost-circle" style="margin-bottom: 0.5rem;">
                    <PhWallet size="26" weight="duotone" />
                </div>
                <h3>Sua Carteira está vazia</h3>
                <p>Adicione suas contas remuneradas, caixinhas ou CDBs para acompanhar seus rendimentos.</p>
                <button class="btn-primary" @click="openCreateModal" style="margin-top: 0.5rem;">
                    <PhPlus size="16" weight="bold" /> Nova Aplicação
                </button>
            </div>
        </div>

        <!-- ABA 2: RENDA VARIÁVEL & CRIPTO -->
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
        gap: 1.1rem;
    }

    @media (min-width: 881px) {
        .investments-container.lock-viewport {
            height: calc(100dvh - 122px);
            margin-bottom: -4.5rem;
            overflow: hidden;
        }

        .investments-container.lock-viewport .tab-content {
            flex: 1;
            min-height: 0;
        }
    }

    .page-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 1rem;
    }

    .header-left-group {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 1.25rem;
    }

    .page-header h1 {
        font-size: 1.75rem;
        font-weight: 700;
        letter-spacing: -0.02em;
        margin: 0;
        color: var(--text-primary);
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
        font-size: 0.85rem;
        font-weight: 500;
        font-family: inherit;
        display: flex;
        align-items: center;
        gap: 0.45rem;
        cursor: pointer;
        padding: 0.45rem 0.95rem;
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

    .tab-content {
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
    }

    .loading-box {
        padding: 3rem;
        text-align: center;
        color: var(--text-secondary);
    }

    /* === SHELL UNIFICADO (100% ENCAIXADO NA JANELA — ZERO SCROLL EXTERNO) === */
    .wealth-shell {
        background-color: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 20px;
        display: grid;
        grid-template-columns: 370px minmax(0, 1fr);
        flex: 1;
        min-height: 0;
        overflow: hidden;
        box-shadow: var(--shadow-sm);
    }

    /* --- Lateral Esquerda Integrada --- */
    .wealth-rail {
        border-right: 1px solid var(--border-color);
        background: rgba(255, 255, 255, 0.012);
        display: flex;
        flex-direction: column;
        min-height: 0;
    }

    .rail-hero {
        padding: 1.4rem 1.35rem 1.25rem;
        background: var(--card-highlight-bg);
        border-bottom: 1px solid var(--border-color);
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
    }

    .rail-badge {
        align-self: flex-start;
        font-size: 0.72rem;
        font-weight: 600;
        color: var(--card-highlight-title);
        background: var(--primary-subtle);
        padding: 3px 10px;
        border-radius: 99px;
    }

    .rail-total {
        margin: 0.15rem 0 0;
        font-size: 1.9rem;
        font-weight: 800;
        letter-spacing: -0.03em;
        color: var(--card-highlight-text);
        font-feature-settings: "tnum";
    }

    .rail-yield-row {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        font-size: 0.8rem;
        color: var(--text-secondary);
        font-feature-settings: "tnum";
    }

    .rail-sep {
        color: var(--text-muted);
    }

    .rail-list {
        padding: 0.75rem;
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
        flex: 1;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: rgba(148, 163, 184, 0.2) transparent;
    }

    .pos-item {
        width: 100%;
        background: transparent;
        border: 1px solid transparent;
        border-radius: 12px;
        padding: 0.75rem 0.85rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        cursor: pointer;
        font-family: inherit;
        text-align: left;
        transition: all 0.15s ease;
    }

    .pos-item:hover {
        background: var(--bg-elevated);
    }

    .pos-item.active {
        background: var(--primary-subtle);
        border-color: rgba(99, 102, 241, 0.3);
    }

    .pos-left {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        min-width: 0;
        flex: 1;
    }

    .pos-logo {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        object-fit: contain;
        background: #FFFFFF;
        padding: 3px;
        flex-shrink: 0;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
    }

    .pos-logo-fallback {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: var(--bg-elevated);
        color: var(--primary-color);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .pos-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
    }

    .pos-name-row {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
    }

    .pos-name {
        font-size: 0.88rem;
        font-weight: 700;
        color: var(--text-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .pos-pending-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #10B981;
        flex-shrink: 0;
    }

    .pos-sub {
        font-size: 0.73rem;
        color: var(--text-secondary);
    }

    .pos-balance {
        font-size: 0.9rem;
        font-weight: 700;
        color: var(--text-primary);
        font-feature-settings: "tnum";
        flex-shrink: 0;
    }

    .pos-mobile-chevron {
        display: none;
        color: var(--text-muted);
    }

    /* Card de Divisão por Banco (Preenche a metade inferior esquerda do Bento com simetria!) */
    .bank-donut-card {
        flex: 1;
        min-height: 0;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        padding: 1.05rem 1.25rem;
        display: flex;
        align-items: center;
        gap: 1.25rem;
    }

    .rdf-chart {
        width: 110px;
        height: 110px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .rdf-legend {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 0.42rem;
    }

    .rdf-eyebrow {
        font-size: 0.7rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted);
        margin-bottom: 2px;
    }

    .rdf-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        font-size: 0.78rem;
        font-feature-settings: "tnum";
    }

    .rdf-name {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        color: var(--text-secondary);
    }

    .rdf-name span {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .rdf-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        display: inline-block;
        flex-shrink: 0;
    }

    .rdf-vals {
        display: flex;
        align-items: baseline;
        gap: 0.55rem;
        flex-shrink: 0;
    }

    .rdf-vals small {
        font-size: 0.72rem;
        color: var(--text-muted);
    }

    .rdf-vals strong {
        color: var(--text-primary);
        font-weight: 700;
        min-width: 30px;
        text-align: right;
    }

    /* --- Painel Direito: Workspace da Aplicação --- */
    .wealth-detail {
        padding: 1.35rem 1.65rem;
        display: flex;
        flex-direction: column;
        gap: 1.1rem;
        min-width: 0;
        min-height: 0;
    }

    .btn-mobile-back {
        display: none;
        align-items: center;
        gap: 6px;
        align-self: flex-start;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 600;
        padding: 0.4rem 0.85rem;
        border-radius: 99px;
        cursor: pointer;
    }

    .wd-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 1rem;
        padding-bottom: 1.15rem;
        border-bottom: 1px solid var(--border-color);
    }

    .wd-brand {
        display: flex;
        align-items: center;
        gap: 0.95rem;
        min-width: 0;
    }

    .wd-logo {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        object-fit: contain;
        background: #FFFFFF;
        padding: 4px;
        flex-shrink: 0;
        box-shadow: 0 3px 10px rgba(0, 0, 0, 0.22);
    }

    .wd-logo-fallback {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        background: var(--primary-subtle);
        color: var(--primary-color);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .wd-title-stack {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
    }

    .wd-title-stack h3 {
        margin: 0;
        font-size: 1.25rem;
        font-weight: 700;
        letter-spacing: -0.02em;
        color: var(--text-primary);
    }

    .wd-title-stack p {
        margin: 0;
        font-size: 0.82rem;
        color: var(--text-secondary);
    }

    .wd-actions {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        flex-shrink: 0;
        flex-wrap: wrap;
    }

    .wd-action-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 34px;
        padding: 0 0.78rem;
        border-radius: 10px;
        border: 1px solid var(--border-color);
        background: var(--bg-elevated);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.16s ease;
    }

    .wd-action-btn:hover {
        border-color: rgba(148, 163, 184, 0.35);
        background: var(--bg-card);
        transform: translateY(-1px);
    }

    .wd-action-btn.sync-btn {
        color: var(--success-text);
        background: rgba(16, 185, 129, 0.1);
        border-color: rgba(16, 185, 129, 0.28);
    }

    .wd-action-btn.sync-btn:hover,
    .wd-action-btn.sync-btn.active {
        background: rgba(16, 185, 129, 0.18);
        border-color: rgba(16, 185, 129, 0.5);
    }

    .wd-action-btn.edit-btn:hover {
        color: var(--primary-color);
        border-color: rgba(99, 102, 241, 0.4);
        background: var(--primary-subtle);
    }

    .wd-action-btn.delete-btn {
        color: var(--danger-color);
        background: rgba(239, 68, 68, 0.08);
        border-color: rgba(239, 68, 68, 0.22);
    }

    .wd-action-btn.delete-btn:hover {
        background: rgba(239, 68, 68, 0.16);
        border-color: rgba(239, 68, 68, 0.45);
    }

    .reconcile-label-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.5rem;
        flex-wrap: wrap;
    }

    .reconcile-hint {
        font-size: 0.72rem;
        color: var(--text-muted);
        font-feature-settings: "tnum";
    }

    /* --- Bento Interno 2 Colunas (Simetria 100% Base-a-Base) --- */
    .detail-bento {
        display: grid;
        grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr);
        gap: 1.15rem;
        flex: 1;
        min-height: 0;
        align-items: stretch;
    }

    .detail-left-col {
        display: flex;
        flex-direction: column;
        gap: 0.85rem;
        min-height: 0;
    }

    .position-hero-card {
        background: var(--card-highlight-bg);
        border: 1px solid var(--card-highlight-border);
        border-radius: 16px;
        padding: 1.15rem 1.35rem;
        display: flex;
        flex-direction: column;
        gap: 0.9rem;
    }

    .phc-top {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.5rem;
    }

    .phc-label {
        font-size: 0.76rem;
        font-weight: 600;
        color: var(--card-highlight-title);
        background: var(--primary-subtle);
        padding: 3px 10px;
        border-radius: 99px;
    }

    .phc-yield-pill {
        font-size: 0.76rem;
        font-weight: 700;
        color: var(--success-text);
        background: var(--success-bg);
        border: 1px solid rgba(16, 185, 129, 0.22);
        padding: 3px 10px;
        border-radius: 99px;
        font-feature-settings: "tnum";
    }

    .phc-amount {
        font-size: 2.2rem;
        font-weight: 800;
        letter-spacing: -0.03em;
        color: var(--card-highlight-text);
        font-feature-settings: "tnum";
        line-height: 1.1;
    }

    .phc-goal {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        padding-top: 0.2rem;
    }

    .goal-caption-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 0.75rem;
        color: var(--text-secondary);
        font-feature-settings: "tnum";
    }

    .goal-caption-row strong {
        color: var(--text-primary);
    }

    .progress-bar {
        width: 100%;
        height: 6px;
        background-color: rgba(255, 255, 255, 0.08);
        border-radius: 99px;
        overflow: hidden;
    }

    .progress-fill {
        height: 100%;
        border-radius: 99px;
        background: linear-gradient(90deg, #6366F1 0%, #8B5CF6 100%);
        transition: width 0.35s ease;
    }

    .phc-buttons {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.65rem;
        padding-top: 0.35rem;
        border-top: 1px solid var(--border-color);
    }

    .btn-action {
        height: 38px;
        border-radius: 10px;
        font-family: inherit;
        font-size: 0.82rem;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        cursor: pointer;
        transition: all 0.15s ease;
    }

    .btn-action.deposit {
        background: var(--primary-color);
        color: #FFFFFF;
        border: 1px solid var(--primary-color);
    }

    .btn-action.deposit:hover {
        filter: brightness(1.08);
    }

    .btn-action.withdraw {
        background: var(--bg-elevated);
        color: var(--text-primary);
        border: 1px solid var(--border-color);
    }

    .btn-action.withdraw:hover:not(:disabled) {
        border-color: var(--text-muted);
    }

    .btn-action.withdraw.is-locked-maturity {
        background: rgba(245, 158, 11, 0.08);
        border-color: rgba(245, 158, 11, 0.25);
        color: #F59E0B;
        cursor: not-allowed;
    }

    /* Card proporcional de confirmação do dia */
    .pending-card-compact {
        background: rgba(16, 185, 129, 0.07);
        border: 1px solid rgba(16, 185, 129, 0.24);
        border-radius: 14px;
        padding: 0.8rem 1rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
    }

    .pcc-info {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        font-feature-settings: "tnum";
    }

    .pcc-info div {
        display: flex;
        flex-direction: column;
        gap: 1px;
    }

    .pcc-info span {
        font-size: 0.71rem;
        color: var(--text-secondary);
    }

    .pcc-info strong {
        font-size: 0.86rem;
        color: var(--text-primary);
    }

    .pcc-info em {
        font-style: normal;
        font-size: 0.76rem;
        margin-left: 4px;
    }

    .spb-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #10B981;
        box-shadow: 0 0 8px rgba(16, 185, 129, 0.7);
        flex-shrink: 0;
    }

    .spb-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
    }

    .btn-spb-confirm {
        background: #10B981;
        color: #052E16;
        border: none;
        border-radius: 8px;
        padding: 0.38rem 0.75rem;
        font-size: 0.74rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
    }

    .btn-spb-other {
        background: var(--bg-elevated);
        color: var(--text-secondary);
        border: 1px solid var(--border-color);
        border-radius: 8px;
        padding: 0.38rem 0.65rem;
        font-size: 0.74rem;
        font-weight: 600;
        cursor: pointer;
        font-family: inherit;
    }

    /* --- Coluna B: Card de Rendimentos por Dia --- */
    .daily-yield-card {
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        padding: 1.15rem 1.3rem;
        display: flex;
        flex-direction: column;
        gap: 0.65rem;
        min-height: 0;
    }

    .dyc-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 0.5rem;
        flex-shrink: 0;
    }

    .dyc-header h4 {
        margin: 0;
        font-size: 0.92rem;
        font-weight: 700;
        color: var(--text-primary);
    }

    .dyc-sub-gain {
        display: block;
        margin-top: 2px;
        font-size: 0.78rem;
        font-weight: 700;
        font-feature-settings: "tnum";
    }

    .dyc-badge {
        font-size: 0.74rem;
        font-weight: 600;
        color: var(--text-secondary);
        font-feature-settings: "tnum";
    }

    .dyc-chart-box {
        margin: -0.25rem -0.35rem 0;
        flex-shrink: 0;
    }

    .dyc-days-caption {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding-top: 0.35rem;
        border-top: 1px solid var(--border-color);
        flex-shrink: 0;
    }

    .dyc-days-caption span {
        font-size: 0.7rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-secondary);
    }

    .dyc-days-caption small {
        font-size: 0.7rem;
        color: var(--text-muted);
    }

    .dyc-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.5rem;
        align-content: start;
        flex: 1;
        min-height: 0;
    }

    .dyc-tile {
        width: 100%;
        min-height: 44px;
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 11px;
        padding: 0.55rem 0.75rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.45rem;
        cursor: pointer;
        font-family: inherit;
        font-feature-settings: "tnum";
        transition: border-color 0.15s ease, background-color 0.15s ease;
    }

    .dyc-tile:hover,
    .dyc-tile.active {
        border-color: rgba(16, 185, 129, 0.48);
        background: rgba(16, 185, 129, 0.08);
    }

    .dyc-inline-edit {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 4px;
    }

    .die-date {
        font-size: 0.72rem;
        font-weight: 700;
        color: var(--text-secondary);
        flex-shrink: 0;
    }

    .dyc-inline-edit input {
        flex: 1;
        min-width: 0;
        width: 100%;
        padding: 0.2rem 0.4rem;
        font-size: 0.78rem;
        font-weight: 700;
        border-radius: 6px;
    }

    .btn-tile-ok,
    .btn-tile-cancel {
        border: none;
        border-radius: 6px;
        width: 24px;
        height: 24px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 0.72rem;
        font-weight: 800;
        cursor: pointer;
        flex-shrink: 0;
    }

    .btn-tile-ok {
        background: #10B981;
        color: #052E16;
    }

    .btn-tile-cancel {
        background: var(--bg-elevated);
        color: var(--text-muted);
        border: 1px solid var(--border-color);
    }

    .dyc-tile-date {
        display: flex;
        align-items: baseline;
        gap: 0.35rem;
    }

    .dyc-tile-date strong {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 0.82rem;
        font-weight: 700;
        color: var(--text-primary);
    }

    .recorded-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #10B981;
        display: inline-block;
        box-shadow: 0 0 6px rgba(16, 185, 129, 0.7);
    }

    .dyc-tile-date span {
        font-size: 0.72rem;
        color: var(--text-muted);
    }

    .dyc-val {
        font-size: 0.84rem;
        font-weight: 700;
    }

    .dyc-footer {
        margin-top: auto;
        padding-top: 0.7rem;
        border-top: 1px solid var(--border-color);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        font-size: 0.74rem;
        color: var(--text-muted);
        font-feature-settings: "tnum";
        flex-shrink: 0;
    }

    .dyc-footer strong {
        font-size: 0.85rem;
        font-weight: 800;
    }

    .dyc-empty {
        padding: 1.5rem 0;
        text-align: center;
        font-size: 0.82rem;
        color: var(--text-muted);
    }

    /* Inputs inline de conciliação */
    .reconcile-inline-box {
        background: var(--bg-card);
        border: 1px solid var(--primary-color);
        border-radius: 12px;
        padding: 0.75rem 0.85rem;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
    }

    .reconcile-inline-box label {
        font-size: 0.75rem;
        font-weight: 600;
        color: var(--text-primary);
    }

    .reconcile-input-row {
        display: flex;
        gap: 0.45rem;
    }

    .reconcile-input-row input {
        flex: 1;
        min-width: 0;
        padding: 0.4rem 0.65rem;
        font-size: 0.85rem;
        font-weight: 700;
    }

    .btn-reconcile-confirm {
        background: var(--primary-color);
        color: #FFFFFF;
        border: none;
        border-radius: 8px;
        padding: 0 0.85rem;
        font-size: 0.75rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
    }

    .btn-reconcile-cancel {
        background: transparent;
        color: var(--text-muted);
        border: 1px solid var(--border-color);
        border-radius: 8px;
        padding: 0 0.55rem;
        font-size: 0.75rem;
        cursor: pointer;
    }

    .proventos-sync-checkbox {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        padding-top: 0.35rem;
        border-top: 1px dashed var(--border-color);
        font-size: 0.72rem !important;
        font-weight: 500 !important;
        color: var(--text-secondary) !important;
        cursor: pointer;
    }

    .proventos-sync-checkbox input[type="checkbox"] {
        width: 15px;
        height: 15px;
        accent-color: #10B981;
        cursor: pointer;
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
        max-width: 420px;
        font-size: 0.9rem;
    }

    @media (max-width: 1120px) {
        .detail-bento {
            grid-template-columns: 1fr;
        }
    }

    @media (max-width: 880px) {
        .wealth-shell {
            grid-template-columns: 1fr;
            min-height: auto;
        }

        .wealth-rail {
            border-right: none;
        }

        .pos-mobile-chevron {
            display: block;
        }

        .wealth-shell:not(.mobile-detail-active) .wealth-detail {
            display: none;
        }

        .wealth-shell.mobile-detail-active .wealth-rail {
            display: none;
        }

        .wealth-shell.mobile-detail-active .btn-mobile-back {
            display: inline-flex;
        }
    }

    @media (max-width: 640px) {
        .wealth-detail {
            padding: 1.2rem;
        }

        .tabs-bar {
            width: 100%;
        }

        .tab-btn {
            flex: 1;
            justify-content: center;
        }

        .pending-card-compact {
            flex-direction: column;
            align-items: stretch;
        }

        .spb-actions {
            justify-content: flex-end;
        }
    }
</style>
