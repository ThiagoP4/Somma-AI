<script setup lang="ts">
    import { ref, computed, watch } from 'vue';
    import VueApexCharts from 'vue3-apexcharts';
    import type { ApexOptions } from 'apexcharts';
    import { usePiggybankStore, type Piggybank } from '../../stores/usePiggybankStore';
    import { useAlertStore } from '../../stores/useAlertStore';

    const props = defineProps<{
        piggy: Piggybank;
        dailyNetYield: number;
    }>();

    const piggybankStore = usePiggybankStore();
    const { showAlert } = useAlertStore();

    const editingIsoDate = ref<string>('');
    const editingDateLabel = ref<string>('');
    const editingWeekday = ref<string>('');
    const editingSource = ref<'estimated' | 'reconciled' | undefined>(undefined);
    const dailyYieldInputBrl = ref<number>(0);
    const recalibrateRate = ref<boolean>(false);

    const cancelEdit = () => {
        editingIsoDate.value = '';
        recalibrateRate.value = false;
    };

    watch(() => props.piggy.id_piggybank, () => {
        cancelEdit();
    });

    const formatCurrency = (value: number) =>
        new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);

    const startEdit = (dayItem: {
        isoDate: string;
        dateLabel: string;
        weekdayShort: string;
        netYieldBrl: number;
        source?: 'estimated' | 'reconciled';
    }) => {
        if (editingIsoDate.value === dayItem.isoDate) {
            cancelEdit();
            return;
        }
        editingIsoDate.value = dayItem.isoDate;
        editingDateLabel.value = dayItem.dateLabel;
        editingWeekday.value = dayItem.weekdayShort;
        editingSource.value = dayItem.source;
        dailyYieldInputBrl.value = Math.round(Number(dayItem.netYieldBrl || 0) * 100) / 100;
        recalibrateRate.value = false;
    };

    const dayEditPreview = computed(() => {
        const currentBal = Number(props.piggy.current_amount || 0);
        const inputVal = Math.round(Math.max(0, Number(dailyYieldInputBrl.value) || 0) * 100) / 100;
        const rows = piggybankStore.yieldHistoryByPiggy[props.piggy.id_piggybank] || [];
        const dayRows = rows.filter(r => String(r.reference_date || '').slice(0, 10) === editingIsoDate.value);
        const existingTotal = dayRows.length > 0
            ? Math.round(dayRows.reduce((acc, r) => acc + Number(r.net_yield || 0), 0) * 100) / 100
            : 0;
        const delta = dayRows.length > 0
            ? Math.round((inputVal - existingTotal) * 100) / 100
            : inputVal;
        const nextBal = Math.round(Math.max(0, currentBal + delta) * 100) / 100;
        return { currentBal, nextBal, delta };
    });

    const confirmEdit = async () => {
        const val = Number(dailyYieldInputBrl.value);
        if (Number.isNaN(val) || val < 0 || !editingIsoDate.value) {
            cancelEdit();
            return;
        }
        try {
            await piggybankStore.updateYieldDayEntry(props.piggy.id_piggybank, editingIsoDate.value, val);
            const shouldRecalibrate = recalibrateRate.value && val > 0;
            if (shouldRecalibrate) {
                await piggybankStore.calibrateFromDailyNetYield(props.piggy.id_piggybank, val);
            }
            const label = editingDateLabel.value;
            cancelEdit();
            showAlert(
                shouldRecalibrate
                    ? `Rendimento de ${label} atualizado, saldo recalculado e taxa recalibrada!`
                    : `Rendimento de ${label} atualizado e saldo recalculado!`,
                'success'
            );
        } catch (err: any) {
            console.error(err);
            showAlert(err?.message || 'Não foi possível atualizar o rendimento deste dia.', 'error');
        }
    };

    const projectionData = computed(() => {
        const piggy = props.piggy;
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
        { name: 'Saldo projetado', data: projectionData.value.values }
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
        stroke: { curve: 'smooth', width: 2.5 },
        colors: ['#10B981'],
        fill: {
            type: 'gradient',
            gradient: { shadeIntensity: 1, opacityFrom: 0.32, opacityTo: 0.02, stops: [0, 95, 100] }
        },
        dataLabels: { enabled: false },
        grid: {
            borderColor: 'rgba(148, 163, 184, 0.1)',
            strokeDashArray: 4,
            padding: { left: 4, right: 6, top: -6, bottom: -6 }
        },
        xaxis: {
            categories: projectionData.value.labels,
            axisBorder: { show: false },
            axisTicks: { show: false },
            tickAmount: 4,
            labels: { style: { colors: '#64748B', fontSize: '10px' } }
        },
        yaxis: { show: false },
        tooltip: {
            theme: 'dark',
            y: { formatter: (val: number) => formatCurrency(val) }
        }
    }));

    const timelineDays = computed(() =>
        piggybankStore.getRecentDailyYieldTimeline(props.piggy, 6)
    );
</script>

<template>
    <div class="daily-yield-card">
        <div class="dyc-header">
            <div>
                <h4>Projeção em 12 Meses</h4>
                <span v-if="projectionData.gain12m > 0" class="dyc-sub-gain text-success">
                    {{ formatCurrency(projectionData.finalAmount) }} (+{{ formatCurrency(projectionData.gain12m) }})
                </span>
            </div>
            <span v-if="dailyNetYield > 0" class="dyc-badge">
                +{{ formatCurrency(dailyNetYield) }}/dia
            </span>
        </div>

        <div v-if="dailyNetYield > 0" class="dyc-chart-box">
            <VueApexCharts
                type="area"
                height="148"
                :options="projectionChartOptions"
                :series="projectionChartSeries"
            />
        </div>

        <template v-if="dailyNetYield > 0">
            <div class="dyc-days-caption">
                <span>Últimos dias úteis</span>
                <small>~ estimado · ● confirmado</small>
            </div>

            <div class="dyc-grid">
                <button
                    type="button"
                    v-for="dayItem in timelineDays"
                    :key="dayItem.isoDate"
                    class="dyc-tile"
                    :class="{
                        active: editingIsoDate === dayItem.isoDate,
                        'is-estimated': dayItem.source !== 'reconciled'
                    }"
                    @click="startEdit(dayItem)"
                >
                    <div class="dyc-tile-date">
                        <strong>
                            {{ dayItem.dateLabel }}
                            <i
                                v-if="dayItem.source === 'reconciled'"
                                class="recorded-dot"
                                title="Valor real confirmado"
                            ></i>
                        </strong>
                        <span>{{ dayItem.weekdayShort }}</span>
                    </div>
                    <strong class="dyc-val" :class="dayItem.source === 'reconciled' ? 'text-success' : 'is-est-val'">
                        {{ dayItem.source === 'reconciled' ? '+' : '~' }}{{ formatCurrency(dayItem.netYieldBrl) }}
                    </strong>
                </button>
            </div>

            <div v-if="editingIsoDate" class="dyc-editor-panel">
                <div class="dyc-editor-head">
                    <strong>Ajustar {{ editingWeekday }}, {{ editingDateLabel }}</strong>
                    <span class="dyc-editor-status">
                        {{ editingSource === 'reconciled' ? 'Confirmado' : 'Estimado' }}
                    </span>
                </div>

                <div class="dyc-editor-row">
                    <div class="dyc-input-wrap">
                        <span class="dyc-prefix">R$</span>
                        <input
                            type="number"
                            step="0.01"
                            min="0"
                            v-model.number="dailyYieldInputBrl"
                            @keyup.enter="confirmEdit"
                            @keyup.esc="cancelEdit"
                            autofocus
                        />
                    </div>
                    <button type="button" class="btn-save-day" @click="confirmEdit">Salvar</button>
                    <button type="button" class="btn-cancel-day" @click="cancelEdit" title="Cancelar">✕</button>
                </div>

                <div class="dyc-editor-preview">
                    <template v-if="Math.abs(dayEditPreview.delta) >= 0.01">
                        Saldo:
                        <span>{{ formatCurrency(dayEditPreview.currentBal) }}</span>
                        →
                        <strong>{{ formatCurrency(dayEditPreview.nextBal) }}</strong>
                        <em :class="dayEditPreview.delta >= 0 ? 'text-success' : 'text-danger'">
                            ({{ dayEditPreview.delta >= 0 ? '+' : '−' }}{{ formatCurrency(Math.abs(dayEditPreview.delta)) }})
                        </em>
                    </template>
                    <template v-else>
                        Sem alteração no saldo atual ({{ formatCurrency(piggy.current_amount) }})
                    </template>
                </div>

                <label class="dyc-editor-check">
                    <input type="checkbox" v-model="recalibrateRate" />
                    <span>Recalibrar taxa da caixinha com base neste dia</span>
                </label>
            </div>
        </template>

        <div v-else class="dyc-empty">
            Conta configurada sem remuneração diária.
        </div>
    </div>
</template>

<style scoped>
    .daily-yield-card {
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        padding: 1.15rem 1.25rem;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        min-width: 0;
    }

    .text-success {
        color: var(--success-text);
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
        gap: 0.4rem;
        cursor: pointer;
        font-family: inherit;
        transition: border-color 0.15s ease, background-color 0.15s ease;
    }

    .dyc-tile:hover,
    .dyc-tile.active {
        border-color: rgba(16, 185, 129, 0.48);
        background: rgba(16, 185, 129, 0.08);
    }

    .dyc-tile.is-estimated {
        opacity: 0.88;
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

    .dyc-tile-date span {
        font-size: 0.72rem;
        color: var(--text-muted);
    }

    .recorded-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #10B981;
        display: inline-block;
        box-shadow: 0 0 6px rgba(16, 185, 129, 0.7);
    }

    .dyc-val {
        font-size: 0.84rem;
        font-weight: 700;
        font-feature-settings: "tnum";
    }

    .dyc-val.is-est-val {
        color: var(--text-secondary);
        font-weight: 600;
    }

    .dyc-editor-panel {
        margin-top: 0.4rem;
        padding: 0.8rem 0.9rem;
        border-radius: 12px;
        background: var(--bg-card);
        border: 1px solid rgba(16, 185, 129, 0.35);
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
    }

    .dyc-editor-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .dyc-editor-head strong {
        font-size: 0.8rem;
        font-weight: 700;
        color: var(--text-primary);
    }

    .dyc-editor-status {
        font-size: 0.7rem;
        font-weight: 600;
        color: var(--text-muted);
    }

    .dyc-editor-row {
        display: flex;
        align-items: center;
        gap: 0.45rem;
    }

    .dyc-input-wrap {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0 0.65rem;
        border-radius: 9px;
        background: var(--bg-input);
        border: 1px solid var(--border-color);
    }

    .dyc-input-wrap:focus-within {
        border-color: var(--primary-color);
    }

    .dyc-prefix {
        font-size: 0.8rem;
        font-weight: 600;
        color: var(--text-muted);
    }

    .dyc-input-wrap input {
        flex: 1;
        min-width: 0;
        border: none;
        background: transparent;
        padding: 0.48rem 0;
        font-size: 0.9rem;
        font-weight: 700;
        color: var(--text-primary);
        font-feature-settings: "tnum";
    }

    .dyc-input-wrap input:focus {
        outline: none;
        box-shadow: none;
        background: transparent;
    }

    .btn-save-day {
        padding: 0.48rem 0.85rem;
        border-radius: 9px;
        border: none;
        background: var(--primary-color);
        color: var(--text-inverse);
        font-family: inherit;
        font-size: 0.8rem;
        font-weight: 600;
        cursor: pointer;
    }

    .btn-cancel-day {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        border: 1px solid var(--border-color);
        background: transparent;
        color: var(--text-secondary);
        cursor: pointer;
    }

    .dyc-editor-preview {
        font-size: 0.75rem;
        color: var(--text-secondary);
        font-feature-settings: "tnum";
        line-height: 1.4;
    }

    .dyc-editor-preview strong {
        color: var(--text-primary);
        font-weight: 700;
    }

    .dyc-editor-preview em {
        font-style: normal;
        font-weight: 600;
        margin-left: 3px;
    }

    .dyc-editor-preview .text-danger {
        color: var(--danger-text);
    }

    .dyc-editor-check {
        display: inline-flex;
        align-items: center;
        gap: 0.45rem;
        font-size: 0.74rem;
        color: var(--text-secondary);
        cursor: pointer;
        user-select: none;
    }

    .dyc-editor-check input[type="checkbox"] {
        width: 14px;
        height: 14px;
        margin: 0;
        cursor: pointer;
    }

    .dyc-empty {
        padding: 1.5rem 0;
        text-align: center;
        font-size: 0.82rem;
        color: var(--text-muted);
    }
</style>
