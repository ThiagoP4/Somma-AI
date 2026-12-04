<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { PhUploadSimple, PhFileCsv, PhCheck, PhWarningCircle, PhTrash } from '@phosphor-icons/vue';
import FormLayout from '../layouts/FormLayout.vue';
import CustomSelect from './ui/CustomSelect.vue';
import { supabase } from '../services/supabase';
import { useProfileStore } from '../stores/useProfileStore';
import { useAlertStore } from '../stores/useAlertStore';
import {
    parseCsvStatement,
    parseOfxStatement,
    type ParsedStatementItem
} from '../utils/statementParser';

const emit = defineEmits(['close', 'imported']);

const profileStore = useProfileStore();
const { showAlert } = useAlertStore();

const fileInputRef = ref<HTMLInputElement | null>(null);
const fileName = ref('');
const isDragging = ref(false);
const isImporting = ref(false);

const categories = ref<Array<{ idCategory: number; description: string; type: string; color?: string }>>([]);
const selectedPaymentId = ref<number | string>('');
const parsedItems = ref<ParsedStatementItem[]>([]);

const formatCurrency = (val: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

const formatDateBR = (iso: string) => {
    const [y, m, d] = iso.split('-');
    return d && m && y ? `${d}/${m}/${y}` : iso;
};

const paymentOptions = computed(() => [
    ...profileStore.directPaymentMethods.map((c: any) => ({
        value: c.id_payment,
        label: c.nickname,
        meta: `${c.bank_name} • ${(c.method_type || 'Pix').toUpperCase()}`,
        group: 'À Vista (Pix e Débito)'
    })),
    ...profileStore.creditCards.map((c: any) => ({
        value: c.id_payment,
        label: c.nickname,
        meta: c.bank_name,
        group: 'Cartões de Crédito'
    }))
]);

const expenseCategoryOptions = computed(() =>
    categories.value
        .filter((c) => c.type === 'despesa')
        .map((c) => ({ value: c.idCategory, label: c.description, color: c.color || '#6366F1' }))
);

const incomeCategoryOptions = computed(() =>
    categories.value
        .filter((c) => c.type === 'receita')
        .map((c) => ({ value: c.idCategory, label: c.description, color: c.color || '#10B981' }))
);

const selectedItems = computed(() => parsedItems.value.filter((i) => i.selected));
const selectedTotal = computed(() =>
    Math.round(selectedItems.value.reduce((acc, i) => acc + i.amount, 0) * 100) / 100
);
const duplicatesCount = computed(() => parsedItems.value.filter((i) => i.isPossibleDuplicate).length);

onMounted(async () => {
    if (profileStore.myCards.length === 0) {
        await profileStore.fetchProfileData();
    }
    if (profileStore.creditCards.length > 0) {
        selectedPaymentId.value = profileStore.creditCards[0]!.id_payment;
    } else if (profileStore.myCards.length > 0) {
        selectedPaymentId.value = profileStore.myCards[0]!.id_payment;
    }

    const { data } = await supabase.from('fin_category').select('*').order('description');
    categories.value = (data || []) as any[];
});

const markExistingDuplicates = async (items: ParsedStatementItem[]) => {
    if (items.length === 0) return items;

    const dates = items.map((i) => i.date).sort();
    const minDate = dates[0]!;
    const maxDate = dates[dates.length - 1]!;

    const [{ data: existingPurchases }, { data: existingIncomes }] = await Promise.all([
        supabase
            .from('fin_purchase')
            .select('title, value, date')
            .gte('date', minDate)
            .lte('date', maxDate),
        supabase
            .from('fin_income')
            .select('title, value, date')
            .gte('date', minDate)
            .lte('date', maxDate)
    ]);

    const keyOf = (date: string, amount: number, title: string) =>
        `${String(date).slice(0, 10)}|${Math.round(Number(amount) * 100)}|${String(title || '').trim().toLowerCase().slice(0, 18)}`;

    const existingSet = new Set<string>();
    for (const p of existingPurchases || []) {
        existingSet.add(keyOf(p.date, p.value, p.title));
    }
    for (const inc of existingIncomes || []) {
        existingSet.add(keyOf(inc.date, inc.value, inc.title));
    }

    return items.map((item) => {
        const dup = existingSet.has(keyOf(item.date, item.amount, item.title));
        return {
            ...item,
            isPossibleDuplicate: dup,
            selected: !dup
        };
    });
};

const processFile = async (file: File) => {
    fileName.value = file.name;
    const text = await file.text();
    const lower = file.name.toLowerCase();

    const rawParsed =
        lower.endsWith('.ofx') || text.includes('<OFX>') || text.includes('<STMTTRN>')
            ? parseOfxStatement(text, categories.value)
            : parseCsvStatement(text, categories.value);

    if (rawParsed.length === 0) {
        showAlert('Nenhum lançamento válido encontrado nesse arquivo. Verifique se é um CSV ou OFX bancário.', 'warning');
        return;
    }

    parsedItems.value = await markExistingDuplicates(rawParsed);
};

const onFileChange = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) await processFile(file);
};

const onDrop = async (e: DragEvent) => {
    isDragging.value = false;
    const file = e.dataTransfer?.files?.[0];
    if (file) await processFile(file);
};

const toggleAll = (checked: boolean) => {
    parsedItems.value.forEach((i) => {
        i.selected = checked;
    });
};

const resetFile = () => {
    fileName.value = '';
    parsedItems.value = [];
    if (fileInputRef.value) fileInputRef.value.value = '';
};

const handleImport = async () => {
    const toImport = selectedItems.value;
    if (toImport.length === 0) {
        showAlert('Selecione ao menos 1 lançamento para importar.', 'warning');
        return;
    }

    const hasExpenses = toImport.some((i) => i.type === 'expense');
    if (hasExpenses && !selectedPaymentId.value) {
        showAlert('Selecione o cartão ou conta de pagamento para as despesas.', 'warning');
        return;
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
        showAlert('Sessão inválida. Faça login novamente.', 'error');
        return;
    }

    isImporting.value = true;
    try {
        const expenses = toImport.filter((i) => i.type === 'expense');
        const incomes = toImport.filter((i) => i.type === 'income');

        // 1. Insere despesas (fin_purchase + fin_installment)
        if (expenses.length > 0) {
            const purchasePayloads = expenses.map((e) => ({
                title: e.title,
                value: e.amount,
                date: e.date,
                categoryId: e.suggestedCategoryId || null,
                payment_id: selectedPaymentId.value || null,
                total_installments: 1,
                user_id: user.id
            }));

            const { data: insertedPurchases, error: pErr } = await supabase
                .from('fin_purchase')
                .insert(purchasePayloads)
                .select('idPurchase, value, date');

            if (pErr) throw pErr;

            if (insertedPurchases && insertedPurchases.length > 0) {
                const installments = insertedPurchases.map((p: any) => ({
                    purchaseId: p.idPurchase,
                    installmentNumber: 1,
                    value: Number(p.value),
                    dueDate: `${String(p.date).slice(0, 10)}T12:00:00.000Z`,
                    paid: true
                }));

                const { error: iErr } = await supabase.from('fin_installment').insert(installments);
                if (iErr) throw iErr;
            }
        }

        // 2. Insere entradas (fin_income)
        if (incomes.length > 0) {
            const incomePayloads = incomes.map((inc) => ({
                title: inc.title,
                value: inc.amount,
                date: inc.date,
                categoryId: inc.suggestedCategoryId || null,
                user_id: user.id
            }));

            const { error: incErr } = await supabase.from('fin_income').insert(incomePayloads);
            if (incErr) throw incErr;
        }

        showAlert(`${toImport.length} lançamentos importados com sucesso!`, 'success');
        emit('imported');
        emit('close');
    } catch (err: any) {
        console.error('[ImportStatement] Erro ao importar:', err);
        showAlert(`Falha ao importar: ${err?.message || 'verifique os dados'}`, 'error');
    } finally {
        isImporting.value = false;
    }
};
</script>

<template>
    <FormLayout
        title="Importar Fatura ou Extrato"
        subtitle="Leia arquivos CSV ou OFX do Nubank, Inter, Itaú, C6 ou Mercado Pago"
        @close="$emit('close')"
    >
        <div class="import-flow">
            <!-- PASSO 1: UPLOAD -->
            <div
                v-if="parsedItems.length === 0"
                class="dropzone"
                :class="{ dragging: isDragging }"
                @dragover.prevent="isDragging = true"
                @dragleave="isDragging = false"
                @drop.prevent="onDrop"
                @click="fileInputRef?.click()"
            >
                <input
                    ref="fileInputRef"
                    type="file"
                    accept=".csv,.ofx,.txt"
                    class="hidden-input"
                    @change="onFileChange"
                />
                <div class="dz-icon">
                    <PhUploadSimple size="26" weight="duotone" />
                </div>
                <strong>Clique para escolher ou arraste o arquivo aqui</strong>
                <p>Suporta <code>.csv</code> e <code>.ofx</code> • Detecção automática de categorias e duplicados</p>
            </div>

            <!-- PASSO 2: PREVIEW E REVISÃO -->
            <template v-else>
                <div class="file-banner">
                    <div class="fb-left">
                        <PhFileCsv size="20" weight="duotone" class="fb-icon" />
                        <div>
                            <strong>{{ fileName }}</strong>
                            <span>{{ parsedItems.length }} encontrados • {{ selectedItems.length }} selecionados</span>
                        </div>
                    </div>
                    <button type="button" class="btn-reset" @click="resetFile" title="Trocar arquivo">
                        <PhTrash size="15" />
                        <span>Trocar</span>
                    </button>
                </div>

                <div v-if="duplicatesCount > 0" class="dup-warning">
                    <PhWarningCircle size="16" weight="fill" />
                    <span>{{ duplicatesCount }} possível(is) duplicado(s) já desmarcado(s) automaticamente.</span>
                </div>

                <div class="payment-row">
                    <label>Cartão / Conta das despesas</label>
                    <CustomSelect
                        v-model="selectedPaymentId"
                        :options="paymentOptions"
                        placeholder="Selecione a forma de pagamento..."
                        compact
                    />
                </div>

                <div class="list-toolbar">
                    <label class="select-all-label">
                        <input
                            type="checkbox"
                            :checked="selectedItems.length === parsedItems.length"
                            @change="toggleAll(($event.target as HTMLInputElement).checked)"
                        />
                        <span>Selecionar todos</span>
                    </label>
                    <strong class="toolbar-total">Total: {{ formatCurrency(selectedTotal) }}</strong>
                </div>

                <div class="preview-list">
                    <div
                        v-for="item in parsedItems"
                        :key="item.id"
                        class="preview-row"
                        :class="{ unselected: !item.selected, dup: item.isPossibleDuplicate }"
                    >
                        <input type="checkbox" v-model="item.selected" class="row-check" />

                        <div class="row-main">
                            <div class="row-top">
                                <span class="row-title">{{ item.title }}</span>
                                <strong class="row-amt" :class="item.type">
                                    {{ item.type === 'income' ? '+' : '-' }} {{ formatCurrency(item.amount) }}
                                </strong>
                            </div>
                            <div class="row-bottom">
                                <span class="row-date">{{ formatDateBR(item.date) }}</span>
                                <span v-if="item.isPossibleDuplicate" class="dup-tag">Já lançado</span>
                                <div class="row-cat-select">
                                    <CustomSelect
                                        v-model="item.suggestedCategoryId"
                                        :options="item.type === 'income' ? incomeCategoryOptions : expenseCategoryOptions"
                                        placeholder="Categoria..."
                                        compact
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="import-footer">
                    <button type="button" class="btn-ghost" @click="$emit('close')">Cancelar</button>
                    <button
                        type="button"
                        class="btn-confirm-import"
                        :disabled="selectedItems.length === 0 || isImporting"
                        @click="handleImport"
                    >
                        <PhCheck size="16" weight="bold" />
                        <span>{{ isImporting ? 'Importando...' : `Importar ${selectedItems.length} lançamento(s)` }}</span>
                    </button>
                </div>
            </template>
        </div>
    </FormLayout>
</template>

<style scoped>
.import-flow {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
}

.hidden-input {
    display: none;
}

.dropzone {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 0.55rem;
    padding: 2.25rem 1.25rem;
    border: 2px dashed var(--border-color);
    border-radius: 16px;
    background: var(--bg-elevated);
    cursor: pointer;
    transition: border-color 0.18s ease, background 0.18s ease;
}

.dropzone:hover,
.dropzone.dragging {
    border-color: var(--primary-color);
    background: var(--primary-subtle);
}

.dz-icon {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: var(--bg-card);
    color: var(--primary-color);
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--border-color);
}

.dropzone strong {
    font-size: 0.92rem;
    color: var(--text-primary);
}

.dropzone p {
    margin: 0;
    font-size: 0.78rem;
    color: var(--text-secondary);
}

.dropzone code {
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--bg-card);
    font-size: 0.74rem;
}

.file-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.7rem 0.9rem;
    border-radius: 12px;
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
}

.fb-left {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
}

.fb-icon {
    color: var(--primary-color);
    flex-shrink: 0;
}

.fb-left strong {
    display: block;
    font-size: 0.84rem;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.fb-left span {
    font-size: 0.74rem;
    color: var(--text-secondary);
}

.btn-reset {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.35rem 0.65rem;
    border-radius: 8px;
    border: 1px solid var(--border-color);
    background: var(--bg-card);
    color: var(--text-secondary);
    font-family: inherit;
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
}

.btn-reset:hover {
    color: var(--danger-color);
    border-color: rgba(239, 68, 68, 0.4);
}

.dup-warning {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0.55rem 0.75rem;
    border-radius: 10px;
    background: rgba(245, 158, 11, 0.12);
    border: 1px solid rgba(245, 158, 11, 0.3);
    color: #F59E0B;
    font-size: 0.76rem;
    font-weight: 600;
}

.payment-row {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
}

.payment-row label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-secondary);
}

.list-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.8rem;
    color: var(--text-secondary);
}

.select-all-label {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    cursor: pointer;
    font-weight: 600;
}

.toolbar-total {
    color: var(--text-primary);
    font-feature-settings: "tnum";
}

.preview-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    max-height: 290px;
    overflow-y: auto;
    padding-right: 4px;
}

.preview-row {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    padding: 0.65rem 0.75rem;
    border-radius: 11px;
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
    transition: opacity 0.15s ease;
}

.preview-row.unselected {
    opacity: 0.5;
}

.row-check {
    margin-top: 3px;
    cursor: pointer;
    accent-color: var(--primary-color);
}

.row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
}

.row-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
}

.row-title {
    font-size: 0.84rem;
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.row-amt {
    font-size: 0.84rem;
    font-weight: 700;
    flex-shrink: 0;
    font-feature-settings: "tnum";
}

.row-amt.income {
    color: var(--success-text);
}

.row-amt.expense {
    color: var(--text-primary);
}

.row-bottom {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
}

.row-date {
    font-size: 0.72rem;
    color: var(--text-muted);
    font-feature-settings: "tnum";
}

.dup-tag {
    font-size: 0.66rem;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 99px;
    background: rgba(245, 158, 11, 0.14);
    color: #F59E0B;
}

.row-cat-select {
    margin-left: auto;
    min-width: 155px;
    max-width: 190px;
}

.import-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.6rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--border-color);
}

.btn-ghost {
    padding: 0.62rem 1rem;
    border-radius: 10px;
    border: 1px solid var(--border-color);
    background: var(--bg-elevated);
    color: var(--text-secondary);
    font-family: inherit;
    font-size: 0.85rem;
    font-weight: 600;
    cursor: pointer;
}

.btn-confirm-import {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.65rem 1.15rem;
    border-radius: 10px;
    border: none;
    background: var(--primary-color);
    color: #FFFFFF;
    font-family: inherit;
    font-size: 0.85rem;
    font-weight: 700;
    cursor: pointer;
    transition: opacity 0.15s ease;
}

.btn-confirm-import:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}
</style>
