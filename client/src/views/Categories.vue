<script setup lang="ts">
    import { ref, computed, onMounted, watch } from 'vue';
    import { storeToRefs } from 'pinia';
    import { PhMagnifyingGlass, PhX } from '@phosphor-icons/vue';
    import { supabase } from '../services/supabase';
    import ListLayout from '../layouts/ListLayout.vue';
    import CategoryGrid from '../components/CategoryGrid.vue';
    import NewCategory from '../components/NewCategory.vue';
    import { useAlertStore } from '../stores/useAlertStore';
    import { useFilterStore } from '../stores/useFilterStore';
    import { useCoupleStore } from '../stores/useCoupleStore';

    const { showAlert } = useAlertStore();
    const filterStore = useFilterStore();
    const coupleStore = useCoupleStore();
    const { selectedMonth, selectedYear } = storeToRefs(filterStore);

    const categories = ref<any[]>([]);
    const loading = ref(true);
    const search = ref('');
    const isCategoryModalOpen = ref(false);
    const categoryToEdit = ref<any | null>(null);

    const filteredCategories = computed(() => {
        const q = search.value.trim().toLowerCase();
        if (!q) return categories.value;
        return categories.value.filter((cat) =>
            String(cat.description || '').toLowerCase().includes(q)
        );
    });

    const fetchCategories = async () => {
        loading.value = true;
        try {
            const startDate = new Date(selectedYear.value, selectedMonth.value, 1).toISOString().split('T')[0];
            const endDate = new Date(selectedYear.value, selectedMonth.value + 1, 0).toISOString().split('T')[0];

            const [{ data: catData, error: catErr }, { data: instData }, { data: incData }] = await Promise.all([
                supabase.from('fin_category').select('*').order('description', { ascending: true }),
                supabase
                    .from('fin_installment')
                    .select('value, fin_purchase!inner(categoryId)')
                    .gte('dueDate', startDate)
                    .lte('dueDate', endDate),
                supabase
                    .from('fin_income')
                    .select('value, categoryId')
                    .gte('date', startDate)
                    .lte('date', endDate),
            ]);

            if (catErr) throw catErr;

            const sumByCatId = new Map<number, { total: number; count: number }>();
            for (const row of (instData || []) as any[]) {
                const cid = Number(row?.fin_purchase?.categoryId);
                if (!cid) continue;
                const prev = sumByCatId.get(cid) || { total: 0, count: 0 };
                prev.total += Number(row.value || 0);
                prev.count += 1;
                sumByCatId.set(cid, prev);
            }
            for (const row of (incData || []) as any[]) {
                const cid = Number(row?.categoryId);
                if (!cid) continue;
                const prev = sumByCatId.get(cid) || { total: 0, count: 0 };
                prev.total += Number(row.value || 0);
                prev.count += 1;
                sumByCatId.set(cid, prev);
            }

            categories.value = (catData || []).map((cat: any) => {
                const stat = sumByCatId.get(Number(cat.idCategory));
                return {
                    idCategory: cat.idCategory,
                    description: cat.description || '',
                    color: cat.color || '#6366F1',
                    type: cat.type,
                    value: stat?.total || 0,
                    count: stat?.count || 0,
                };
            });
        } catch (error) {
            console.error(error);
            showAlert('Erro ao carregar categorias', 'error');
        } finally {
            loading.value = false;
        }
    };

    const openNewModal = () => {
        categoryToEdit.value = null;
        isCategoryModalOpen.value = true;
    };

    const openEditModal = (item: any) => {
        categoryToEdit.value = item;
        isCategoryModalOpen.value = true;
    };

    const deleteCategory = async (id: number) => {
        try {
            const { error } = await supabase.from('fin_category').delete().eq('idCategory', id);
            if (error) throw error;
            showAlert('Categoria excluída com sucesso', 'success');
            await fetchCategories();
        } catch (error) {
            console.error(error);
            showAlert('Erro ao excluir categoria', 'error');
        }
    };

    watch([selectedMonth, selectedYear, () => coupleStore.workspaceVersion], () => {
        fetchCategories();
    });

    onMounted(() => {
        fetchCategories();
    });
</script>

<template>
    <div>
        <ListLayout
            title="Categorias"
            buttonText="Nova Categoria"
            :loading="loading"
            :items="categories"
            :totalValue="0"
            @addNew="openNewModal"
        >
            <template #actions>
                <div class="quick-search-box">
                    <PhMagnifyingGlass size="16" class="qs-icon" />
                    <input
                        type="text"
                        v-model="search"
                        placeholder="Buscar categoria..."
                        class="qs-input"
                    />
                    <button
                        v-if="search"
                        type="button"
                        class="qs-clear"
                        @click="search = ''"
                        aria-label="Limpar busca"
                    >
                        <PhX size="13" weight="bold" />
                    </button>
                </div>
            </template>

            <template #body>
                <CategoryGrid
                    :items="filteredCategories"
                    @add="openNewModal"
                    @edit="openEditModal"
                    @delete="deleteCategory"
                />
            </template>
        </ListLayout>

        <NewCategory
            v-if="isCategoryModalOpen"
            :categoryData="categoryToEdit"
            @close="isCategoryModalOpen = false"
            @saved="fetchCategories"
        />
    </div>
</template>

<style scoped>
    .quick-search-box {
        position: relative;
        display: flex;
        align-items: center;
        min-width: 220px;
        flex: 1 1 220px;
        max-width: 320px;
    }

    .qs-icon {
        position: absolute;
        left: 0.75rem;
        color: var(--text-muted);
        pointer-events: none;
    }

    .qs-input {
        width: 100%;
        height: 40px;
        padding: 0.5rem 2rem 0.5rem 2.2rem;
        border-radius: 10px;
        border: 1px solid var(--border-color);
        background: var(--bg-card);
        color: var(--text-primary);
        font-size: 0.85rem;
    }

    .qs-clear {
        position: absolute;
        right: 0.5rem;
        width: 22px;
        height: 22px;
        border-radius: 99px;
        border: none;
        background: var(--bg-elevated);
        color: var(--text-secondary);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }

    .qs-clear:hover {
        color: var(--text-primary);
    }

    @media (max-width: 640px) {
        .quick-search-box {
            max-width: 100%;
            min-width: 0;
            width: 100%;
        }
    }
</style>
