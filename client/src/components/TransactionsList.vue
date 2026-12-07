<script setup lang="ts">
    import { computed, ref } from 'vue';
    import { PhArrowUpRight, PhPencilSimple, PhTrash, PhCheckCircle, PhClock, PhCreditCard, PhReceipt, PhLightning, PhVault, PhCaretDown, PhCheck, PhX, PhHeart } from '@phosphor-icons/vue';
    import ConfirmModal from './ConfirmModal.vue';
    import { useCoupleStore } from '../stores/useCoupleStore';

    const coupleStore = useCoupleStore();

    const props = defineProps<{
        items: any[];
        currentTab: string;
    }>();

    const emit = defineEmits(['edit', 'delete', 'toggle-paid', 'update-yield-day']);

    // Controle da tabela expansível de histórico de juros (fin_yield) na aba Entradas
    const expandedIncomeIds = ref<Record<string, boolean>>({});
    const toggleYieldTable = (id: number | string) => {
        const key = String(id);
        expandedIncomeIds.value[key] = !expandedIncomeIds.value[key];
    };

    const editingYieldRowKey = ref<string | null>(null);
    const editingYieldValue = ref<string>('');

    const startEditYieldRow = (piggyId: string, row: any) => {
        editingYieldRowKey.value = `${piggyId}:${row.reference_date}`;
        editingYieldValue.value = String(Number(row.net_yield || 0).toFixed(2));
    };

    const cancelEditYieldRow = () => {
        editingYieldRowKey.value = null;
        editingYieldValue.value = '';
    };

    const saveEditYieldRow = (piggyId: string, referenceDate: string) => {
        const parsed = parseFloat(String(editingYieldValue.value || '').replace(',', '.'));
        if (Number.isNaN(parsed) || parsed < 0) return;
        emit('update-yield-day', {
            piggybankId: piggyId,
            referenceDate: String(referenceDate).slice(0, 10),
            netYield: Math.round(parsed * 100) / 100
        });
        cancelEditYieldRow();
    };

    const formatShortBrDate = (iso: string) => {
        const clean = String(iso || '').slice(0, 10);
        const parts = clean.split('-');
        return parts.length === 3 ? `${parts[2]}/${parts[1]}` : clean;
    };

    const totalValue = computed(() => {
        if (props.currentTab === 'entradas') {
            return props.items.reduce((acc, item) => acc + (item.value || 0), 0);
        }
        return props.items.reduce((acc, item) => item.paid ? acc + (item.value || 0) : acc, 0);
    });

    const pendingValue = computed(() => {
        if (props.currentTab === 'entradas') return 0;
        return props.items.reduce((acc, item) => !item.paid ? acc + (item.value || 0) : acc, 0);
    });

    const toBRL = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
    const toDate = (d: string) => {
        if (!d) return '-';
        const isoDate = d.split('T')[0] || '';
        const parts = isoDate.split('-');
        const formatted = parts.length === 3
            ? `${parts[2]}/${parts[1]}/${parts[0]}`
            : new Date(d).toLocaleDateString('pt-BR', { timeZone: 'UTC' });

        const now = new Date();
        const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        const yestIso = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`;

        if (isoDate === todayIso) return `Hoje • ${formatted}`;
        if (isoDate === yestIso) return `Ontem • ${formatted}`;
        return formatted;
    };

    // Garante alto contraste em Dark Mode mesmo quando a cor salva no banco é muito escura, preta ou fora do padrão #RRGGBB
    const parseHexToRgb = (raw?: string): { r: number; g: number; b: number } | null => {
        if (!raw) return null;
        const clean = raw.trim().replace(/^#/, '');
        if (/^[0-9a-fA-F]{3}$/.test(clean)) {
            const r = parseInt(clean[0]! + clean[0]!, 16);
            const g = parseInt(clean[1]! + clean[1]!, 16);
            const b = parseInt(clean[2]! + clean[2]!, 16);
            return { r, g, b };
        }
        if (/^[0-9a-fA-F]{6,8}$/.test(clean)) {
            const r = parseInt(clean.slice(0, 2), 16);
            const g = parseInt(clean.slice(2, 4), 16);
            const b = parseInt(clean.slice(4, 6), 16);
            return { r, g, b };
        }
        return null;
    };

    const rgbToHsl = (r: number, g: number, b: number): { h: number; s: number; l: number } => {
        const rn = r / 255;
        const gn = g / 255;
        const bn = b / 255;
        const max = Math.max(rn, gn, bn);
        const min = Math.min(rn, gn, bn);
        let h = 0;
        let s = 0;
        const l = (max + min) / 2;

        if (max !== min) {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            switch (max) {
                case rn:
                    h = (gn - bn) / d + (gn < bn ? 6 : 0);
                    break;
                case gn:
                    h = (bn - rn) / d + 2;
                    break;
                case bn:
                    h = (rn - gn) / d + 4;
                    break;
            }
            h /= 6;
        }
        return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
    };

    const getCategoryBadgeStyle = (rawColor?: string) => {
        const rgb = parseHexToRgb(rawColor);
        if (!rgb) {
            return {
                backgroundColor: 'rgba(148, 163, 184, 0.14)',
                color: '#CBD5E1',
                border: '1px solid rgba(148, 163, 184, 0.28)',
            };
        }

        const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);

        // Se a cor for muito acinzentada/preta (ex: #000000 ou #1f2937 em "Aplicativos"), usa tom ardósia claro legível
        if (s < 14 && l < 55) {
            return {
                backgroundColor: 'rgba(148, 163, 184, 0.15)',
                color: '#E2E8F0',
                border: '1px solid rgba(148, 163, 184, 0.32)',
            };
        }

        // Clampa a luminosidade do texto entre 68% e 82% para leitura perfeita no fundo escuro,
        // mantendo o fundo translúcido suave (14% opacidade) e borda sutil (30% opacidade)
        const safeTextL = Math.max(68, Math.min(82, l));
        const safeTextS = Math.max(65, Math.min(92, s));
        const safeBgL = Math.max(48, Math.min(62, l));

        return {
            backgroundColor: `hsla(${h}, ${safeTextS}%, ${safeBgL}%, 0.15)`,
            color: `hsl(${h}, ${safeTextS}%, ${safeTextL}%)`,
            border: `1px solid hsla(${h}, ${safeTextS}%, ${safeTextL}%, 0.32)`,
        };
    };

    const isDirectPaymentMethod = (payment: any): boolean => {
        if (!payment) return false;
        const mType = String(payment.method_type || '').trim().toLowerCase();
        const nick = String(payment.nickname || '').trim().toLowerCase();
        if (mType === 'pix' || mType === 'débito' || mType === 'debito') return true;
        if (!mType && (nick === 'pix' || nick.startsWith('pix '))) return true;
        return false;
    };

    const isConfirmingDelete = ref(false);
    const itemToDelete = ref<number | string | null>(null);

    const confirmDelete = (id: number | string) => {
        itemToDelete.value = id;
        isConfirmingDelete.value = true;
    };

    const executeDelete = () => {
        if (itemToDelete.value) {
            emit('delete', itemToDelete.value);
        }
        isConfirmingDelete.value = false;
        itemToDelete.value = null;
    };
</script>

<template>
    <div class="records-wrapper">
        <div class="summary-bar">
            <div class="summary-left">
                <span class="count-badge">{{ items.length }}</span>
                <span class="count-label">lançamento<span v-if="items.length !== 1">s</span></span>
            </div>
            <div class="summary-right">
                <div v-if="currentTab === 'compras' && pendingValue > 0" class="summary-metric">
                    <span class="metric-label">Pendente:</span>
                    <span class="metric-val muted">{{ toBRL(pendingValue) }}</span>
                </div>
                <div class="summary-metric">
                    <span class="metric-label">{{ currentTab === 'entradas' ? 'Total recebido:' : 'Total efetivado:' }}</span>
                    <span class="metric-val" :class="currentTab === 'entradas' ? 'text-success' : 'text-primary'">
                        {{ toBRL(totalValue) }}
                    </span>
                </div>
            </div>
        </div>

        <div class="record-block" v-for="item in items" :key="item.idPurchase || item.idIncome">
            <div class="record-row">
                <div class="record-main">
                    <div v-if="currentTab === 'entradas'" class="tx-avatar avatar-income">
                        <PhArrowUpRight size="18" weight="bold" />
                    </div>
                    <div
                        v-else
                        class="tx-avatar"
                        :style="getCategoryBadgeStyle(item.fin_category?.color)"
                    >
                        <PhReceipt size="18" weight="duotone" />
                    </div>
                    
                    <div class="record-info">
                        <span class="title">{{ item.rawTitle || item.title }}</span>
                        <div class="meta-row">
                            <span
                                class="cat-badge"
                                :style="getCategoryBadgeStyle(item.fin_category?.color)"
                            >
                                {{ item.fin_category?.description || 'Sem categoria' }}
                            </span>
                            <span v-if="item.installmentBadge" class="installment-pill">
                                {{ item.installmentBadge }}
                            </span>
                            <span
                                v-if="item.payment?.nickname"
                                class="payment-tag"
                                :class="{ 'is-pix-tag': isDirectPaymentMethod(item.payment) }"
                            >
                                <PhLightning v-if="isDirectPaymentMethod(item.payment)" size="12" weight="fill" />
                                <PhCreditCard v-else size="12" weight="fill" />
                                {{ item.payment.nickname }}
                            </span>
                            <span
                                v-if="currentTab === 'entradas' && item.linkedPiggyName && !(item.yieldHistory && item.yieldHistory.length > 0)"
                                class="piggy-link-tag"
                            >
                                <PhVault size="12" weight="duotone" />
                                {{ item.linkedPiggyName }}
                            </span>
                            <button
                                v-if="currentTab === 'entradas' && item.yieldHistory && item.yieldHistory.length > 0"
                                type="button"
                                class="yield-toggle-pill"
                                :class="{ open: expandedIncomeIds[String(item.idIncome)] }"
                                @click="toggleYieldTable(item.idIncome)"
                            >
                                <PhVault size="12" weight="duotone" />
                                <span>Histórico • {{ item.yieldHistory.length }} {{ item.yieldHistory.length === 1 ? 'dia' : 'dias' }}</span>
                                <PhCaretDown size="11" weight="bold" class="yield-caret" />
                            </button>
                            <span
                                v-if="!coupleStore.isCoupleMode && item.couple_id"
                                class="couple-flag-badge"
                                title="Lançamento compartilhado no ambiente do Casal"
                            >
                                <PhHeart size="11" weight="fill" />
                                Casal
                            </span>
                            <span class="date-text">{{ toDate(item.date) }}</span>
                        </div>
                    </div>
                </div>
                
                <div class="record-actions">
                    <button
                        v-if="currentTab === 'compras'"
                        class="status-pill"
                        :class="item.paid ? 'is-paid' : 'is-pending'"
                        @click="emit('toggle-paid', item)"
                        :title="item.paid ? 'Clique para marcar como pendente' : 'Clique para efetivar gasto'"
                    >
                        <PhCheckCircle v-if="item.paid" size="14" weight="fill" />
                        <PhClock v-else size="14" weight="bold" />
                        <span>{{ item.paid ? 'Pago' : 'Pendente' }}</span>
                    </button>

                    <div class="record-value" :class="currentTab === 'entradas' ? 'text-success' : 'text-primary'">
                        {{ currentTab === 'entradas' ? '+ ' : '' }}{{ toBRL(item.value) }}
                    </div>

                    <div class="action-buttons">
                        <button class="icon-btn edit-btn" @click="emit('edit', item)" title="Editar">
                            <PhPencilSimple size="16" />
                        </button>
                        <button class="icon-btn delete-btn" @click="confirmDelete(item.idPurchase || item.idIncome)" title="Excluir">
                            <PhTrash size="16" />
                        </button>
                    </div>
                </div>
            </div>

            <!-- Tabela expansível do histórico de juros (fin_yield) -->
            <div
                v-if="currentTab === 'entradas' && item.yieldHistory && item.yieldHistory.length > 0 && expandedIncomeIds[String(item.idIncome)]"
                class="yield-history-panel"
            >
                <div class="yield-table-wrap">
                    <table class="yield-table">
                        <thead>
                            <tr>
                                <th>Data</th>
                                <th>Saldo</th>
                                <th>Bruto</th>
                                <th>Líquido</th>
                                <th>Origem</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="yr in item.yieldHistory" :key="yr.id || yr.reference_date">
                                <td class="yt-date">{{ formatShortBrDate(yr.reference_date) }}</td>
                                <td class="yt-balance">
                                    {{ toBRL(Number(yr.previous_balance || 0)) }} → <strong>{{ toBRL(Number(yr.new_balance || 0)) }}</strong>
                                </td>
                                <td class="yt-gross">{{ toBRL(Number(yr.gross_yield || 0)) }}</td>
                                <td class="yt-net">
                                    <div
                                        v-if="editingYieldRowKey === `${item.linkedPiggyId}:${yr.reference_date}`"
                                        class="yt-edit-inline"
                                    >
                                        <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            v-model="editingYieldValue"
                                            class="yt-edit-input"
                                            @keydown.enter="saveEditYieldRow(item.linkedPiggyId, yr.reference_date)"
                                            @keydown.esc="cancelEditYieldRow"
                                        />
                                        <button type="button" class="yt-mini-btn save" @click="saveEditYieldRow(item.linkedPiggyId, yr.reference_date)" title="Salvar">
                                            <PhCheck size="12" weight="bold" />
                                        </button>
                                        <button type="button" class="yt-mini-btn cancel" @click="cancelEditYieldRow" title="Cancelar">
                                            <PhX size="12" weight="bold" />
                                        </button>
                                    </div>
                                    <button
                                        v-else
                                        type="button"
                                        class="yt-net-btn"
                                        @click="startEditYieldRow(item.linkedPiggyId, yr)"
                                        title="Clique para ajustar o valor exato deste dia"
                                    >
                                        + {{ toBRL(Number(yr.net_yield || 0)) }}
                                        <PhPencilSimple size="11" />
                                    </button>
                                </td>
                                <td>
                                    <span class="yt-source-badge" :class="yr.source === 'reconciled' ? 'is-real' : 'is-est'">
                                        {{ yr.source === 'reconciled' ? 'Real' : 'Estimado' }}
                                    </span>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>

        <div v-if="items.length === 0" class="empty-state">
            Nenhum registro encontrado neste mês.
        </div>

        <ConfirmModal 
            :isOpen="isConfirmingDelete"
            title="Excluir Registro?"
            message="Esta ação apagará este registro financeiro permanentemente. Tem certeza que deseja continuar?"
            @confirm="executeDelete"
            @cancel="isConfirmingDelete = false"
        />
    </div>
</template>

<style scoped>
    .text-primary { color: var(--text-primary); }
    .text-success { color: var(--success-text); }

    .records-wrapper {
        background-color: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        overflow: hidden;
        box-shadow: var(--shadow-sm);
    }

    .summary-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 1rem 1.35rem;
        background-color: var(--bg-elevated);
        border-bottom: 1px solid var(--border-color);
    }

    .summary-left {
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }

    .count-badge {
        background: var(--primary-subtle);
        color: var(--primary-color);
        font-weight: 700;
        font-size: 0.78rem;
        padding: 2px 8px;
        border-radius: 99px;
    }

    .count-label {
        font-weight: 500;
        font-size: 0.85rem;
        color: var(--text-secondary);
    }

    .summary-right {
        display: flex;
        align-items: center;
        gap: 1.25rem;
    }

    .summary-metric {
        display: flex;
        align-items: center;
        gap: 0.4rem;
    }

    .metric-label {
        font-size: 0.8rem;
        color: var(--text-secondary);
        font-weight: 500;
    }

    .metric-val {
        font-weight: 700;
        font-size: 0.95rem;
        font-feature-settings: "tnum";
    }

    .metric-val.muted {
        color: var(--text-secondary);
        font-weight: 600;
    }

    .record-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 1rem 1.35rem;
        border-bottom: 1px solid var(--border-color);
        transition: background-color 0.15s ease;
    }

    .record-row:last-child { border-bottom: none; }
    .record-row:hover { background-color: var(--bg-hover); }

    .record-main { 
        display: flex; 
        align-items: center;
        gap: 1rem; 
    }

    .tx-avatar {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        border: 1px solid transparent;
    }

    .avatar-income {
        background-color: var(--success-bg);
        color: var(--success-text);
    }

    .record-info { 
        display: flex; 
        flex-direction: column; 
        gap: 0.3rem; 
    }
    
    .record-info .title { 
        font-weight: 600; 
        color: var(--text-primary); 
        font-size: 0.925rem; 
    }

    .meta-row { 
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.45rem;
    }

    .cat-badge {
        font-size: 0.72rem;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 6px;
    }

    .installment-pill {
        display: inline-flex;
        align-items: center;
        font-size: 0.71rem;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 6px;
        background: rgba(99, 102, 241, 0.14);
        color: #A5B4FC;
        border: 1px solid rgba(99, 102, 241, 0.3);
        font-feature-settings: "tnum";
    }

    .payment-tag {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background-color: var(--bg-elevated);
        border: 1px solid var(--border-color);
        padding: 2px 7px;
        border-radius: 6px;
        color: var(--text-secondary);
        font-weight: 500;
        font-size: 0.72rem;
    }

    .payment-tag.is-pix-tag {
        background-color: rgba(16, 185, 129, 0.12);
        border-color: rgba(16, 185, 129, 0.28);
        color: var(--success-text);
        font-weight: 600;
    }

    .date-text {
        font-size: 0.75rem;
        color: var(--text-muted);
        font-feature-settings: "tnum";
    }

    .record-actions { 
        display: flex; 
        align-items: center; 
        gap: 1.25rem; 
    }

    /* Status Pill */
    .status-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 10px;
        border-radius: 99px;
        font-size: 0.75rem;
        font-weight: 600;
        font-family: inherit;
        cursor: pointer;
        border: 1px solid transparent;
        transition: all 0.15s ease;
    }

    .status-pill.is-paid {
        background-color: var(--success-bg);
        color: var(--success-text);
        border-color: rgba(16, 185, 129, 0.2);
    }

    .status-pill.is-paid:hover {
        background-color: rgba(16, 185, 129, 0.2);
    }

    .status-pill.is-pending {
        background-color: var(--bg-elevated);
        color: var(--text-secondary);
        border-color: var(--border-color);
    }

    .status-pill.is-pending:hover {
        border-color: var(--primary-color);
        color: var(--primary-color);
    }

    .record-value {
        font-weight: 700;
        font-size: 0.975rem;
        font-feature-settings: "tnum";
        min-width: 95px;
        text-align: right;
    }
    
    .action-buttons {
        display: flex;
        gap: 4px;
    }

    .icon-btn {
        background: transparent;
        border: 1px solid transparent;
        width: 30px;
        height: 30px;
        cursor: pointer;
        transition: all 0.15s;
        border-radius: 7px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--text-secondary);
    }

    .icon-btn.edit-btn:hover {
        color: var(--text-primary);
        background: var(--bg-elevated);
        border-color: var(--border-color);
    }

    .icon-btn.delete-btn:hover {
        color: var(--danger-color);
        background: var(--danger-bg);
    }

    .empty-state {
        padding: 3rem;
        text-align: center;
        color: var(--text-secondary);
    }

    .record-block {
        border-bottom: 1px solid var(--border-color);
    }

    .record-block:last-of-type {
        border-bottom: none;
    }

    .record-block .record-row {
        border-bottom: none;
    }

    .couple-flag-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        border-radius: 99px;
        font-size: 0.7rem;
        font-weight: 700;
        background: rgba(236, 72, 153, 0.14);
        color: #F472B6;
        border: 1px solid rgba(236, 72, 153, 0.32);
    }

    .piggy-link-tag,
    .yield-toggle-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        border-radius: 99px;
        font-size: 0.72rem;
        font-weight: 600;
        background: rgba(16, 185, 129, 0.12);
        color: #10B981;
        border: 1px solid rgba(16, 185, 129, 0.28);
    }

    .yield-toggle-pill {
        cursor: pointer;
        font-family: inherit;
        transition: background-color 0.14s ease, border-color 0.14s ease;
    }

    .yield-toggle-pill:hover {
        background: rgba(16, 185, 129, 0.2);
        border-color: rgba(16, 185, 129, 0.45);
    }

    .yield-toggle-pill .yield-caret {
        transition: transform 0.16s ease;
    }

    .yield-toggle-pill.open .yield-caret {
        transform: rotate(180deg);
    }

    .yield-history-panel {
        padding: 0 1.25rem 1rem 4.1rem;
    }

    .yield-table-wrap {
        border: 1px solid var(--border-color);
        border-radius: 12px;
        background: var(--bg-elevated);
        overflow-x: auto;
    }

    .yield-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.78rem;
        font-feature-settings: "tnum";
    }

    .yield-table th {
        text-align: left;
        padding: 0.55rem 0.75rem;
        font-size: 0.68rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted);
        border-bottom: 1px solid var(--border-color);
        font-weight: 700;
    }

    .yield-table td {
        padding: 0.52rem 0.75rem;
        color: var(--text-secondary);
        border-bottom: 1px solid var(--border-color);
        white-space: nowrap;
    }

    .yield-table tbody tr:last-child td {
        border-bottom: none;
    }

    .yt-date {
        font-weight: 600;
        color: var(--text-primary);
    }

    .yt-balance strong {
        color: var(--text-primary);
        font-weight: 600;
    }

    .yt-net-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: transparent;
        border: 1px solid transparent;
        border-radius: 6px;
        padding: 2px 6px;
        margin-left: -6px;
        color: #10B981;
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        transition: background-color 0.14s ease, border-color 0.14s ease;
    }

    .yt-net-btn:hover {
        background: rgba(16, 185, 129, 0.12);
        border-color: rgba(16, 185, 129, 0.35);
    }

    .yt-edit-inline {
        display: inline-flex;
        align-items: center;
        gap: 4px;
    }

    .yt-edit-input {
        width: 76px;
        padding: 3px 6px;
        border-radius: 6px;
        border: 1px solid var(--primary-color);
        background: var(--bg-card);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 0.76rem;
    }

    .yt-mini-btn {
        width: 22px;
        height: 22px;
        border-radius: 6px;
        border: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }

    .yt-mini-btn.save {
        background: #10B981;
        color: #fff;
    }

    .yt-mini-btn.cancel {
        background: var(--bg-card);
        color: var(--text-secondary);
        border: 1px solid var(--border-color);
    }

    .yt-source-badge {
        display: inline-flex;
        align-items: center;
        padding: 2px 7px;
        border-radius: 99px;
        font-size: 0.68rem;
        font-weight: 700;
    }

    .yt-source-badge.is-real {
        background: rgba(16, 185, 129, 0.14);
        color: #10B981;
    }

    .yt-source-badge.is-est {
        background: rgba(245, 158, 11, 0.14);
        color: #F59E0B;
    }

    @media (max-width: 640px) {
        .yield-history-panel {
            padding: 0 0.85rem 0.85rem;
        }
    }

    @media (max-width: 640px) {
        .summary-bar {
            flex-direction: column;
            align-items: flex-start;
            gap: 0.5rem;
        }
        .record-row {
            flex-direction: column;
            align-items: flex-start;
            gap: 0.85rem;
            padding: 1rem;
        }
        .record-main {
            width: 100%;
        }
        .record-actions {
            width: 100%;
            justify-content: space-between;
            gap: 0.5rem;
        }
        .record-value {
            min-width: auto;
            text-align: left;
        }
    }
</style>
