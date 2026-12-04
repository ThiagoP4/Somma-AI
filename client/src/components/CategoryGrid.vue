<script setup lang="ts">
    import { ref, computed } from 'vue';
    import { PhPalette, PhTrash, PhPencilSimple } from '@phosphor-icons/vue';
    import ConfirmModal from './ConfirmModal.vue';
    import { getCategoryBudget } from '../utils/categoryBudgets';

    const props = defineProps<{ items: any[] }>();

    const expenseCategories = computed(() => props.items.filter(cat => cat.type === 'despesa'));
    const incomeCategories = computed(() => props.items.filter(cat => cat.type === 'receita'));

    const getBudgetProgress = (cat: any) => {
        const limit = getCategoryBudget(cat.idCategory);
        if (limit <= 0) return null;
        const spent = Number(cat.value || 0);
        const pct = Math.round((spent / limit) * 100);
        const status: 'ok' | 'warn' | 'over' = pct >= 100 ? 'over' : pct >= 75 ? 'warn' : 'ok';
        return {
            limit,
            spent,
            pct,
            barWidth: Math.min(100, pct),
            status
        };
    };


    const emit = defineEmits(['add', 'edit', 'delete']);

    const isConfirmingDelete = ref(false);
    const itemToDelete = ref<number | string | null>(null);

    const toBRL = (v: number) =>
        new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v || 0));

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
    <div>
        <div class="category-manager">
            <div v-if="expenseCategories.length > 0" class="section-wrapper">
                <h3 class="group-title">Categorias de Gastos</h3>
                <div class="categories-grid">
                    <div class="cat-card hover-lift" v-for="cat in expenseCategories" :key="cat.idCategory">
                        <div class="cat-card-top">
                            <div class="cat-card-left">
                                <PhPalette size="20" :style="{ color: cat.color }" weight="fill" />
                                <div class="cat-info-stack">
                                    <span class="title">{{ cat.description }}</span>
                                    <span v-if="Number(cat.value) > 0" class="cat-month-total expense">
                                        {{ toBRL(cat.value) }} no mês
                                        <template v-if="cat.count">({{ cat.count }})</template>
                                    </span>
                                    <span v-else class="cat-month-total muted">Sem lançamentos no mês</span>
                                </div>
                            </div>
                            <div class="cat-card-actions" style="display: flex; gap: 4px;">
                                <button class="icon-btn edit-btn" @click="emit('edit', cat)" title="Editar categoria e teto mensal">
                                    <PhPencilSimple size="18" />
                                </button>
                                <button class="icon-btn delete-btn" @click="confirmDelete(cat.idCategory)" title="Excluir">
                                    <PhTrash size="18" />
                                </button>
                            </div>
                        </div>

                        <!-- Barra de Teto Mensal (Orçamento) -->
                        <div v-if="getBudgetProgress(cat)" class="cat-budget-box">
                            <div class="cat-budget-meta">
                                <span class="cat-month-total">Teto: {{ toBRL(getBudgetProgress(cat)!.limit) }}</span>
                                <strong :class="['budget-pct', getBudgetProgress(cat)!.status]">
                                    {{ getBudgetProgress(cat)!.pct }}%
                                    <template v-if="getBudgetProgress(cat)!.status === 'over'"> • Estourou</template>
                                </strong>
                            </div>
                            <div class="cat-budget-track">
                                <div
                                    class="cat-budget-fill"
                                    :class="getBudgetProgress(cat)!.status"
                                    :style="{ width: `${getBudgetProgress(cat)!.barWidth}%` }"
                                ></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
             <div v-if="incomeCategories.length > 0" class="section-wrapper">
                <h3 class="group-title">Categorias de Entradas</h3>
                <div class="categories-grid">
                    <div class="cat-card hover-lift" v-for="cat in incomeCategories" :key="cat.idCategory">
                        <div class="cat-card-top">
                            <div class="cat-card-left">
                                <PhPalette size="20" :style="{ color: cat.color }" weight="fill" />
                                <div class="cat-info-stack">
                                    <span class="title">{{ cat.description }}</span>
                                    <span v-if="Number(cat.value) > 0" class="cat-month-total income">
                                        + {{ toBRL(cat.value) }} no mês
                                        <template v-if="cat.count">({{ cat.count }})</template>
                                    </span>
                                    <span v-else class="cat-month-total muted">Sem lançamentos no mês</span>
                                </div>
                            </div>
                            <div class="cat-card-actions" style="display: flex; gap: 4px;">
                                <button class="icon-btn edit-btn" @click="emit('edit', cat)" title="Editar categoria">
                                    <PhPencilSimple size="18" />
                                </button>
                                <button class="icon-btn delete-btn" @click="confirmDelete(cat.idCategory)" title="Excluir">
                                    <PhTrash size="18" />
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            
            <div v-if="expenseCategories.length === 0 && incomeCategories.length === 0" class="empty-categories-state">
                <div class="empty-icon">
                    <PhPalette size="48" weight="thin" />
                </div>
                <h3>Sua vitrine de categorias está vazia</h3>
                <p>As categorias ajudam você a entender para onde seu dinheiro está indo.</p>
                <button class="btn-primary mt-4" @click="$emit('add')">
                    Cadastrar minha primeira categoria
                </button>
            </div>
        </div>

        <ConfirmModal 
            :isOpen="isConfirmingDelete"
            title="Excluir Categoria?"
            message="Ao excluir esta categoria, os registros vinculados a ela poderão perder a referência. Tem certeza que deseja continuar?"
            @confirm="executeDelete"
            @cancel="isConfirmingDelete = false"
        />
    </div>
</template>

<style scoped>

    .group-title {
        font-size: 1.1rem;
        font-weight: 600;
        color: var(--text-primary);
        margin-bottom: 1rem;
        padding-left: 4px;
        border-left: 4px solid var(--primary-color);
    }
    .section-wrapper {
        margin-bottom: 2.5rem;
    }

    .color-picker-wrapper {
        width: 38px; height: 38px; border-radius: 50%; overflow: hidden;
        border: 2px solid var(--border-color); flex-shrink: 0; cursor: pointer;
    }
    .cat-color-input {
        width: 150%; height: 150%; transform: translate(-10%, -10%);
        border: none; padding: 0; cursor: pointer;
    }

    .btn-primary {
        background-color: var(--primary-color); color: #fff; border: none;
        padding: 0.6rem 1rem; border-radius: 8px; font-size: 0.9rem; font-weight: 500;
        display: flex; align-items: center; gap: 6px; cursor: pointer; transition: 0.2s;
    }
    .btn-primary:hover { opacity: 0.9; }

    .categories-grid {
        display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
        gap: 1rem;
    }
    .cat-card {
        background-color: var(--bg-card); border: 1px solid var(--border-color);
        padding: 1.15rem 1.2rem; border-radius: 12px;
        display: flex; flex-direction: column; gap: 0.7rem;
    }
    .cat-card-top {
        display: flex; justify-content: space-between; align-items: center; gap: 0.75rem;
    }
    .cat-budget-box {
        display: flex; flex-direction: column; gap: 5px;
        padding-top: 0.6rem; border-top: 1px solid var(--border-color);
    }
    .cat-budget-meta {
        display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
        font-size: 0.73rem;
    }
    .budget-pct { font-weight: 700; font-feature-settings: "tnum"; }
    .budget-pct.ok { color: var(--success-text); }
    .budget-pct.warn { color: #F59E0B; }
    .budget-pct.over { color: var(--danger-color); }
    .cat-budget-track {
        width: 100%; height: 6px; border-radius: 99px;
        background: var(--bg-elevated); overflow: hidden;
    }
    .cat-budget-fill {
        height: 100%; border-radius: 99px;
        transition: width 0.25s ease;
    }
    .cat-budget-fill.ok { background: #10B981; }
    .cat-budget-fill.warn { background: #F59E0B; }
    .cat-budget-fill.over { background: #EF4444; }
    .cat-card-left { display: flex; align-items: center; gap: 12px; }
    .cat-card-left .title { font-weight: 600; font-size: 0.95rem; color: var(--text-primary); }
    .cat-info-stack { display: flex; flex-direction: column; gap: 2px; }
    .cat-month-total { font-size: 0.74rem; font-weight: 600; font-feature-settings: "tnum"; }
    .cat-month-total.expense { color: var(--text-secondary); }
    .cat-month-total.income { color: var(--success-text); }
    .cat-month-total.muted { color: var(--text-muted); font-weight: 500; }

    .icon-btn { background: transparent; border: none; padding: 6px; cursor: pointer; transition: 0.2s; border-radius: 6px; display: flex; color: var(--text-secondary); }
    .icon-btn.edit-btn:hover { color: var(--primary-color); background: rgba(99, 102, 241, 0.12); }
    .icon-btn.delete-btn { color: var(--danger-color); }
    .icon-btn.delete-btn:hover { background: rgba(239, 68, 68, 0.1); }

    @media (max-width: 640px) {
        .inline-category-form { flex-wrap: wrap; }
        .cat-input { flex: 1; width: 100%; }
    }

    .empty-categories-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 4rem 2rem;
        text-align: center;
        background: var(--bg-card);
        border: 2px dashed var(--border-color);
        border-radius: 24px;
        margin: 1rem 0;
    }

    .empty-icon {
        color: var(--primary-color);
        margin-bottom: 1.5rem;
        opacity: 0.5;
    }

    .empty-categories-state h3 {
        font-size: 1.25rem;
        font-weight: 600;
        color: var(--text-primary);
        margin-bottom: 0.5rem;
    }

    .empty-categories-state p {
        color: var(--text-secondary);
        max-width: 300px;
        margin-bottom: 1.5rem;
        font-size: 0.95rem;
    }

    .mt-4 {
        margin-top: 1rem;
    }
</style>