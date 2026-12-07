<script setup lang="ts">    

    import { ref, onMounted, onBeforeUnmount, computed, watch, type PropType } from 'vue';
    import { supabase } from '../services/supabase';
    import { PhPlus, PhArrowDownLeft, PhArrowUpRight, PhVault, PhCheck, PhCaretDown, PhHeart } from '@phosphor-icons/vue';
    import FormLayout from '../layouts/FormLayout.vue';
    import { useAlertStore } from '../stores/useAlertStore';
    import { useProfileStore } from '../stores/useProfileStore';
    import { usePiggybankStore } from '../stores/usePiggybankStore';
    import { useCoupleStore } from '../stores/useCoupleStore';
    import { POPULAR_BANKS } from '../utils/banks';

    const { showAlert } = useAlertStore();
    const profileStore = useProfileStore();
    const piggybankStore = usePiggybankStore();
    const coupleStore = useCoupleStore();

    const props = defineProps({
        transactionData: {
            type: Object as PropType<any>,
            default: null
        },
        type: {
            type: String as PropType<string>,
            default: 'compras'
        }
    });

    const getLocalIsoDate = (offsetDays = 0) => {
        const dt = new Date();
        dt.setDate(dt.getDate() + offsetDays);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    };

    const description = ref('');
    const value = ref('');
    const categoryId = ref('');
    const date = ref(getLocalIsoDate(0)); // Data local (BRT), nunca UTC!
    const paymentId = ref<number | string>('');
    const categories = ref<any[]>([]);
    const loading = ref(false);
    
    // Estados para Cadastro Rápido (Overlays)
    const isAddingQuickCategory = ref(false);
    const newQuickCategoryName = ref('');
    const newQuickCategoryColor = ref('#6366F1');
    const quickCategoryColors = [
        '#6366F1', '#10B981', '#F59E0B', '#EF4444',
        '#EC4899', '#06B6D4', '#8B5CF6', '#64748B'
    ];
    const isAddingQuickPayment = ref(false);
    const newQuickPaymentNickname = ref('');
    const newQuickPaymentBank = ref('');
    const newQuickPaymentMethodType = ref<'crédito' | 'pix' | 'débito'>('crédito');

    // Controle de dropdowns customizados (substituindo <select> nativo)
    const openDropdown = ref<'category' | 'payment' | 'piggy' | null>(null);
    const toggleDropdown = (name: 'category' | 'payment' | 'piggy') => {
        openDropdown.value = openDropdown.value === name ? null : name;
    };
    const closeAllDropdowns = () => {
        openDropdown.value = null;
    };

    const selectedCategoryObj = computed(() =>
        categories.value.find((c: any) => String(c.idCategory) === String(categoryId.value)) || null
    );

    const quickCategorySuggestions = computed(() => {
        const pool = isIncome.value
            ? ['Salário', 'Freelance', 'Proventos', 'Reembolso', 'Presente']
            : ['Mercado', 'Saúde', 'Educação', 'Moradia', 'Streaming'];
        const existingLower = new Set(categories.value.map((c: any) => String(c.description || '').trim().toLowerCase()));
        return pool.filter((s) => !existingLower.has(s.toLowerCase())).slice(0, 4);
    });

    const isInstallment = ref(false);
    const installmentNumber = ref<number | string>(2);
    const installmentQuickPresets = [2, 3, 4, 6, 10, 12];

    const perInstallmentValue = computed(() => {
        const total = parseFloat(String(value.value || 0)) || 0;
        const count = Math.max(1, Number(installmentNumber.value) || 1);
        if (total <= 0 || count <= 1) return 0;
        return Math.round((total / count) * 100) / 100;
    });

    const setQuickDate = (offsetDays: number) => {
        date.value = getLocalIsoDate(offsetDays);
    };

    const stepInstallments = (delta: number) => {
        const cur = Number(installmentNumber.value) || 2;
        installmentNumber.value = Math.min(48, Math.max(2, cur + delta));
    };

    // Integração Entrada -> Caixinha / Aplicação
    const depositToPiggybank = ref(false);
    const piggyLinkMode = ref<'deposit' | 'link_only'>('deposit');
    const selectedPiggybankId = ref('');

    // Compartilhamento seletivo Pessoal -> Casal (só aparece se houver vínculo ativo no ambiente Pessoal)
    const shareWithCouple = ref(false);

    const selectedPiggybankObj = computed(() =>
        piggybankStore.piggybanks.find((p) => p.id_piggybank === selectedPiggybankId.value) || null
    );

    const projectedPiggyBalance = computed(() => {
        const current = Number(selectedPiggybankObj.value?.current_amount || 0);
        const add = Math.max(0, parseFloat(String(value.value || 0)) || 0);
        return Math.round((current + add) * 100) / 100;
    });

    const formatCurrency = (val: number) =>
        new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

    watch(depositToPiggybank, async (enabled) => {
        if (enabled) {
            await piggybankStore.fetchPiggybanks();
            if (!selectedPiggybankId.value && piggybankStore.piggybanks.length > 0) {
                selectedPiggybankId.value = piggybankStore.piggybanks[0]!.id_piggybank;
            }
        }
    });

    const selectedPaymentObj = computed(() =>
        profileStore.myCards.find((c: any) => String(c.id_payment) === String(paymentId.value)) || null
    );

    const isSelectedPaymentDirect = computed(() => {
        if (!selectedPaymentObj.value) return false;
        const mType = String(selectedPaymentObj.value.method_type || '').trim().toLowerCase();
        const nick = String(selectedPaymentObj.value.nickname || '').trim().toLowerCase();
        if (mType === 'pix' || mType === 'débito' || mType === 'debito') return true;
        if (!mType && (nick === 'pix' || nick.startsWith('pix '))) return true;
        return false;
    });

    watch(isSelectedPaymentDirect, (isDirect) => {
        if (isDirect) {
            isInstallment.value = false;
        }
    });

    const emit = defineEmits(['close', 'saved']);
    const isEditing = computed(() => !!props.transactionData);
    const localType = ref<string>(props.type === 'entradas' ? 'entradas' : 'compras');
    const isIncome = computed(() => localType.value === 'entradas');

    const switchTransactionType = async (nextType: 'compras' | 'entradas') => {
        if (isEditing.value || localType.value === nextType) return;
        localType.value = nextType;
        categoryId.value = '';
        await fetchCategories();
    };

    const onGlobalKeydown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
            openDropdown.value = null;
            isAddingQuickCategory.value = false;
            isAddingQuickPayment.value = false;
        }
    };

    onMounted(async () => {
        window.addEventListener('keydown', onGlobalKeydown);
        await fetchCategories();
        if (profileStore.myCards.length === 0) {
            await profileStore.fetchProfileData();
        }
        await piggybankStore.fetchPiggybanks();

        if (props.transactionData) {
            description.value = props.transactionData.title?.replace(/\s*\(\d+\/\d+x\)$/, '') || '';
            value.value = props.transactionData.value;
            categoryId.value = props.transactionData.categoryId;
            paymentId.value = props.transactionData.payment_id || '';
            date.value = (props.transactionData.date || '').split('T')[0];
            shareWithCouple.value = Boolean(props.transactionData.couple_id);
            if (isIncome.value) {
                piggyLinkMode.value = 'link_only';
                if (props.transactionData.piggybank_id) {
                    depositToPiggybank.value = true;
                    selectedPiggybankId.value = props.transactionData.piggybank_id;
                }
            }
        }
    });

    onBeforeUnmount(() => {
        window.removeEventListener('keydown', onGlobalKeydown);
    });

    const fetchCategories = async () => {
        try {
            const tipoCategoria = isIncome.value ? 'receita' : 'despesa';
            const { data, error } = await supabase
                .from('fin_category')
                .select('*')
                .eq('type', tipoCategoria);
            if (error) throw error;
            categories.value = data;
        } catch (error) {
            console.error('Erro ao carregar categorias:', error);
        }
    };

    const handleQuickCategory = async () => {
        if (!newQuickCategoryName.value) return;
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const { data, error } = await supabase
                .from('fin_category')
                .insert({
                    description: newQuickCategoryName.value.trim(),
                    type: isIncome.value ? 'receita' : 'despesa',
                    color: newQuickCategoryColor.value || '#6366F1',
                    user_id: user.id
                })
                .select()
                .single();

            if (error) throw error;
            
            await fetchCategories();
            categoryId.value = data.idCategory;
            isAddingQuickCategory.value = false;
            newQuickCategoryName.value = '';
            showAlert('Categoria cadastrada!', 'success');
        } catch (error) {
            console.error('Erro ao cadastrar categoria rápida:', error);
            showAlert('Erro ao cadastrar categoria.', 'error');
        }
    };

    const handleQuickPayment = async () => {
        if (!newQuickPaymentNickname.value || !newQuickPaymentBank.value) return;
        try {
            await profileStore.savePaymentMethod(
                newQuickPaymentNickname.value,
                newQuickPaymentBank.value,
                newQuickPaymentMethodType.value
            );
            
            const newCard = profileStore.myCards.find(c => c.nickname === newQuickPaymentNickname.value);
            if (newCard) paymentId.value = newCard.id_payment;

            isAddingQuickPayment.value = false;
            newQuickPaymentNickname.value = '';
            newQuickPaymentBank.value = '';
            newQuickPaymentMethodType.value = 'crédito';
            showAlert('Método de pagamento cadastrado!', 'success');
        } catch (error) {
            console.error('Erro ao cadastrar pagamento rápido:', error);
            showAlert('Erro ao cadastrar método de pagamento.', 'error');
        }
    };

    const handleSubmit = async () => {
        if (!description.value || !value.value || !date.value) {
            showAlert('Por favor, preencha todos os campos obrigatórios.', 'warning');
            return;
        }

        if(!isIncome.value && !categoryId.value) {
            showAlert('Por favor, selecione uma Categoria.', 'warning');
            return;
        }

        if(!isIncome.value && !paymentId.value) {
            showAlert('Por favor, selecione a Forma de Pagamento.', 'warning');
            return;
        }

        if (isIncome.value && depositToPiggybank.value && !selectedPiggybankId.value) {
            showAlert('Selecione a caixinha de destino ou desative a opção.', 'warning');
            return;
        }

        const { data: { user }, error: authError } = await supabase.auth.getUser();

        if (authError) {
            throw authError;
        }

        if (!user) {
            console.error('Usuário não autenticado!');
            showAlert('Sessão inválida. Faça login novamente.', 'error');
            return;
        }

        loading.value = true;

        try {
            const workspaceFields = coupleStore.getInsertWorkspacePayload(shareWithCouple.value);
            const basePayload: any = {
                title: description.value,
                value: parseFloat(value.value.toString()),
                categoryId: categoryId.value || null,
                date: date.value,
                user_id: user.id,
                ...workspaceFields,
            };

            const linkedPiggyId = isIncome.value && depositToPiggybank.value && selectedPiggybankId.value
                ? selectedPiggybankId.value
                : null;

            const payload = isIncome.value
                ? {
                    ...basePayload,
                    piggybank_id: linkedPiggyId,
                }
                : {
                    ...basePayload,
                    payment_id: paymentId.value || null,
                    total_installments: isInstallment.value ? Number(installmentNumber.value) : 1,
                };

            if (isEditing.value) {
                if (isIncome.value) {
                    let { error } = await supabase
                        .from('fin_income')
                        .update(payload)
                        .eq('idIncome', props.transactionData.idIncome);
                    if (error && (/piggybank_id/i.test(error.message || '') || coupleStore.isCoupleColumnMissingError(error))) {
                        const { piggybank_id: _omit, couple_id: _c, include_in_personal: _inc, ...fallbackPayload } = payload as any;
                        const retry = await supabase
                            .from('fin_income')
                            .update(fallbackPayload)
                            .eq('idIncome', props.transactionData.idIncome);
                        error = retry.error;
                    }
                    if (error) throw error;

                    if (linkedPiggyId && piggyLinkMode.value === 'deposit') {
                        const targetName = selectedPiggybankObj.value?.title || 'Caixinha';
                        await piggybankStore.addTransaction(linkedPiggyId, 'deposit', payload.value);
                        showAlert(
                            `Entrada atualizada e ${formatCurrency(payload.value)} somados em "${targetName}"!`,
                            'success'
                        );
                    }
                } else {
                    const purchaseUpdate: Record<string, any> = {
                        title: payload.title,
                        categoryId: payload.categoryId,
                        payment_id: payload.payment_id,
                        date: payload.date,
                        couple_id: payload.couple_id,
                        include_in_personal: payload.include_in_personal,
                    };
                    let { error: pErr } = await supabase
                        .from('fin_purchase')
                        .update(purchaseUpdate)
                        .eq('idPurchase', props.transactionData.idPurchase);
                    if (pErr && coupleStore.isCoupleColumnMissingError(pErr)) {
                        delete purchaseUpdate.couple_id;
                        delete purchaseUpdate.include_in_personal;
                        const retry = await supabase
                            .from('fin_purchase')
                            .update(purchaseUpdate)
                            .eq('idPurchase', props.transactionData.idPurchase);
                        pErr = retry.error;
                    }
                    if (pErr) throw pErr;

                    if (props.transactionData.idInstallment) {
                        const { error: iErr } = await supabase
                            .from('fin_installment')
                            .update({
                                value: payload.value,
                                dueDate: `${payload.date}T12:00:00.000Z`,
                            })
                            .eq('idInstallment', props.transactionData.idInstallment);
                        if (iErr) throw iErr;
                    }
                }
            } else {
                if (isIncome.value) {
                    let { error } = await supabase
                        .from('fin_income')
                        .insert(payload);
                    if (error && (/piggybank_id/i.test(error.message || '') || coupleStore.isCoupleColumnMissingError(error))) {
                        const { piggybank_id: _omit, couple_id: _c, include_in_personal: _inc, ...fallbackPayload } = payload as any;
                        const retry = await supabase.from('fin_income').insert(fallbackPayload);
                        error = retry.error;
                    }
                    if (error) throw error;

                    if (linkedPiggyId) {
                        const targetName = selectedPiggybankObj.value?.title || 'Caixinha';
                        if (piggyLinkMode.value === 'deposit') {
                            await piggybankStore.addTransaction(linkedPiggyId, 'deposit', payload.value);
                            showAlert(
                                `Entrada registrada e ${formatCurrency(payload.value)} guardados em "${targetName}"!`,
                                'success'
                            );
                        } else {
                            showAlert(
                                `Entrada vinculada a "${targetName}" sem alterar o saldo atual.`,
                                'success'
                            );
                        }
                    }
                } else {
                    let { data: returnData, error: purchaseError } = await supabase
                        .from('fin_purchase')
                        .insert(payload)
                        .select('idPurchase')
                        .single();
                    if (purchaseError && coupleStore.isCoupleColumnMissingError(purchaseError)) {
                        const { couple_id: _c, include_in_personal: _inc, ...fallbackPayload } = payload as any;
                        const retry = await supabase
                            .from('fin_purchase')
                            .insert(fallbackPayload)
                            .select('idPurchase')
                            .single();
                        returnData = retry.data;
                        purchaseError = retry.error;
                    }
                    if (purchaseError) throw purchaseError;
                    if (!returnData) throw new Error('Falha ao registrar a compra.');

                    const idCompraGerada = returnData.idPurchase;
                    const totalValuesToDivide = payload.value;
                    const installment = isInstallment.value;
                    const installmentQtd = installment ? Number(installmentNumber.value) : 1;
                    const valuePerInstallment = parseFloat((totalValuesToDivide / installmentQtd).toFixed(2));

                    const installmentsData = [];
                    // Usa T12:00:00 para evitar deslocamento de dia por fuso horário UTC-3
                    const currentDateInstallment = new Date(`${payload.date}T12:00:00`);

                    for (let i = 1; i <= installmentQtd; i++) {
                        installmentsData.push({
                            purchaseId: idCompraGerada,
                            installmentNumber: i,
                            value: valuePerInstallment,
                            dueDate: currentDateInstallment.toISOString(),
                            paid: i === 1 && !installment
                        });
                        currentDateInstallment.setMonth(currentDateInstallment.getMonth() + 1);
                    }

                    const { error: insError } = await supabase.from('fin_installment').insert(installmentsData);
                    if (insError) throw insError;
                }
            }
        
            emit('saved');
            emit('close');
        } catch (error: any) {
            console.error('Erro ao salvar transação:', error);
            const message = error?.message || JSON.stringify(error);
            showAlert(`Ocorreu um erro ao salvar a ${isIncome.value ? 'entrada' : 'compra'}. ${message}`, 'error');
        } finally {
            loading.value = false; // <--- DESTRAVA O BOTÃO
        }
    };

</script>

<template>
    <FormLayout
        :title="isEditing ? (isIncome ? 'Editar Entrada' : 'Editar Compra') : (isIncome ? 'Nova Entrada' : 'Nova Compra')"
        :subtitle="isIncome ? 'Registre um valor que entrou no seu caixa' : 'Registre uma despesa à vista ou parcelada'"
        @close="$emit('close')"
    >
        <form class="tx-form" :class="{ 'is-income': isIncome }" @submit.prevent="handleSubmit" @click="closeAllDropdowns">
            <!-- 1. SEGMENTED CONTROL SEMÂNTICO (DESPESA / ENTRADA) -->
            <div v-if="!isEditing" class="tx-type-switcher">
                <button
                    type="button"
                    class="tx-type-btn expense"
                    :class="{ active: !isIncome }"
                    @click="switchTransactionType('compras')"
                >
                    <PhArrowUpRight size="15" weight="bold" />
                    <span>Despesa / Compra</span>
                </button>
                <button
                    type="button"
                    class="tx-type-btn income"
                    :class="{ active: isIncome }"
                    @click="switchTransactionType('entradas')"
                >
                    <PhArrowDownLeft size="15" weight="bold" />
                    <span>Entrada / Receita</span>
                </button>
            </div>

            <!-- 2. HERO INPUT DE VALOR (R$) -->
            <div class="tx-amount-hero">
                <span class="tx-amount-label">Valor</span>
                <div class="tx-amount-row">
                    <span class="tx-currency">R$</span>
                    <input
                        type="number"
                        v-model.number="value"
                        step="0.01"
                        min="0"
                        placeholder="0,00"
                        class="tx-amount-input"
                        autofocus
                    />
                </div>
                <span v-if="!isIncome && isInstallment && perInstallmentValue > 0" class="tx-installment-hint">
                    {{ installmentNumber }}× de <strong>{{ formatCurrency(perInstallmentValue) }}</strong>
                </span>
            </div>

            <!-- 3. DESCRIÇÃO -->
            <div class="tx-field">
                <label>Descrição <span class="required">*</span></label>
                <input
                    type="text"
                    v-model="description"
                    :placeholder="isIncome ? 'Ex: Salário, Freelance, Reembolso...' : 'Ex: Supermercado, Uber, Almoço...'"
                    class="tx-input"
                />
            </div>

            <!-- 4. GRID COMPACTO: CATEGORIA + DATA -->
            <div class="tx-grid-2">
                <div class="tx-field">
                    <label>Categoria <span class="required" v-if="!isIncome">*</span></label>
                    <div class="field-with-action" @click.stop>
                        <div class="custom-select-wrap">
                            <button
                                type="button"
                                class="tx-select-trigger has-action"
                                :class="{ open: openDropdown === 'category', placeholder: !selectedCategoryObj }"
                                @click="isAddingQuickCategory = false; toggleDropdown('category')"
                            >
                                <span class="trigger-label">
                                    <i
                                        v-if="selectedCategoryObj"
                                        class="cat-color-dot"
                                        :style="{ backgroundColor: selectedCategoryObj.color || '#6366F1' }"
                                    ></i>
                                    <span>{{ selectedCategoryObj ? selectedCategoryObj.description : 'Selecione...' }}</span>
                                </span>
                                <PhCaretDown size="14" weight="bold" class="trigger-caret" />
                            </button>

                            <div v-if="openDropdown === 'category'" class="tx-dropdown-menu">
                                <button
                                    v-for="cat in categories"
                                    :key="cat.idCategory"
                                    type="button"
                                    class="tx-dropdown-item"
                                    :class="{ active: String(categoryId) === String(cat.idCategory) }"
                                    @click="categoryId = cat.idCategory; openDropdown = null"
                                >
                                    <span class="item-main">
                                        <i class="cat-color-dot" :style="{ backgroundColor: cat.color || '#6366F1' }"></i>
                                        <span>{{ cat.description }}</span>
                                    </span>
                                    <PhCheck v-if="String(categoryId) === String(cat.idCategory)" size="14" weight="bold" class="item-check" />
                                </button>
                                <div v-if="categories.length === 0" class="tx-dropdown-empty">
                                    Nenhuma categoria ainda
                                </div>
                            </div>
                        </div>

                        <button
                            type="button"
                            class="quick-add-btn"
                            :class="{ active: isAddingQuickCategory }"
                            @click="openDropdown = null; isAddingQuickCategory = !isAddingQuickCategory"
                            title="Nova Categoria"
                        >
                            <PhPlus size="15" weight="bold" />
                        </button>

                        <!-- Popover Rico: Nova Categoria -->
                        <div v-if="isAddingQuickCategory" class="quick-add-overlay cat-popover">
                            <div class="popover-header">
                                <strong>Nova Categoria</strong>
                                <span>{{ isIncome ? 'Receita' : 'Despesa' }}</span>
                            </div>

                            <input
                                type="text"
                                v-model="newQuickCategoryName"
                                placeholder="Ex: Mercado, Saúde, Freelance..."
                                class="input-field-mini"
                                @keyup.enter="handleQuickCategory"
                                autofocus
                            />

                            <div v-if="quickCategorySuggestions.length > 0" class="popover-suggestions">
                                <button
                                    v-for="sug in quickCategorySuggestions"
                                    :key="sug"
                                    type="button"
                                    class="sug-chip"
                                    @click="newQuickCategoryName = sug"
                                >
                                    + {{ sug }}
                                </button>
                            </div>

                            <div class="popover-colors">
                                <span class="colors-label">Cor</span>
                                <div class="colors-row">
                                    <button
                                        v-for="hex in quickCategoryColors"
                                        :key="hex"
                                        type="button"
                                        class="color-swatch"
                                        :class="{ active: newQuickCategoryColor === hex }"
                                        :style="{ backgroundColor: hex }"
                                        @click="newQuickCategoryColor = hex"
                                        :aria-label="`Cor ${hex}`"
                                    />
                                </div>
                            </div>

                            <div class="overlay-actions">
                                <button type="button" @click="isAddingQuickCategory = false" class="btn-cancel">Cancelar</button>
                                <button type="button" @click="handleQuickCategory" class="btn-save" :disabled="!newQuickCategoryName.trim()">
                                    Criar categoria
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="tx-field">
                    <div class="tx-label-row">
                        <label>Data <span class="required">*</span></label>
                        <div class="tx-date-chips">
                            <button
                                type="button"
                                class="tx-mini-chip"
                                :class="{ active: date === getLocalIsoDate(0) }"
                                @click="setQuickDate(0)"
                            >
                                Hoje
                            </button>
                            <button
                                type="button"
                                class="tx-mini-chip"
                                :class="{ active: date === getLocalIsoDate(-1) }"
                                @click="setQuickDate(-1)"
                            >
                                Ontem
                            </button>
                        </div>
                    </div>
                    <input
                        type="date"
                        v-model="date"
                        class="tx-input"
                    />
                </div>
            </div>

            <!-- 5. FORMA DE PAGAMENTO (APENAS DESPESAS) -->
            <div class="tx-field" v-if="!isIncome">
                <label>Forma de Pagamento <span class="required">*</span></label>
                <div class="field-with-action" @click.stop>
                    <div class="custom-select-wrap">
                        <button
                            type="button"
                            class="tx-select-trigger has-action"
                            :class="{ open: openDropdown === 'payment', placeholder: !selectedPaymentObj }"
                            @click="isAddingQuickPayment = false; toggleDropdown('payment')"
                        >
                            <span class="trigger-label">
                                <span v-if="selectedPaymentObj">
                                    {{ selectedPaymentObj.bank_name }} • {{ selectedPaymentObj.nickname }}
                                </span>
                                <span v-else>Selecione o pagamento...</span>
                            </span>
                            <PhCaretDown size="14" weight="bold" class="trigger-caret" />
                        </button>

                        <div v-if="openDropdown === 'payment'" class="tx-dropdown-menu">
                            <template v-if="profileStore.directPaymentMethods.length > 0">
                                <div class="tx-dropdown-group">À Vista (Pix e Débito)</div>
                                <button
                                    v-for="card in profileStore.directPaymentMethods"
                                    :key="card.id_payment"
                                    type="button"
                                    class="tx-dropdown-item"
                                    :class="{ active: String(paymentId) === String(card.id_payment) }"
                                    @click="paymentId = card.id_payment; openDropdown = null"
                                >
                                    <span class="item-main">
                                        <span>{{ card.nickname }}</span>
                                        <small class="item-meta">{{ card.bank_name }} • {{ (card.method_type || 'Pix').toUpperCase() }}</small>
                                    </span>
                                    <PhCheck v-if="String(paymentId) === String(card.id_payment)" size="14" weight="bold" class="item-check" />
                                </button>
                            </template>

                            <template v-if="profileStore.creditCards.length > 0">
                                <div class="tx-dropdown-group">Cartões de Crédito</div>
                                <button
                                    v-for="card in profileStore.creditCards"
                                    :key="card.id_payment"
                                    type="button"
                                    class="tx-dropdown-item"
                                    :class="{ active: String(paymentId) === String(card.id_payment) }"
                                    @click="paymentId = card.id_payment; openDropdown = null"
                                >
                                    <span class="item-main">
                                        <span>{{ card.nickname }}</span>
                                        <small class="item-meta">{{ card.bank_name }}</small>
                                    </span>
                                    <PhCheck v-if="String(paymentId) === String(card.id_payment)" size="14" weight="bold" class="item-check" />
                                </button>
                            </template>

                            <div v-if="profileStore.myCards.length === 0" class="tx-dropdown-empty">
                                Nenhum método cadastrado
                            </div>
                        </div>
                    </div>

                    <button
                        type="button"
                        class="quick-add-btn"
                        :class="{ active: isAddingQuickPayment }"
                        @click="openDropdown = null; isAddingQuickPayment = !isAddingQuickPayment"
                        title="Novo Método de Pagamento"
                    >
                        <PhPlus size="15" weight="bold" />
                    </button>

                    <!-- Overlay Pagamento -->
                    <div v-if="isAddingQuickPayment" class="quick-add-overlay">
                        <div class="popover-header">
                            <strong>Novo Método</strong>
                            <span>Pagamento</span>
                        </div>
                        <input type="text" v-model="newQuickPaymentNickname" placeholder="Apelido (ex: Pix Nubank, Cartão Inter)" class="input-field-mini">
                        <select v-model="newQuickPaymentBank" class="input-field-mini">
                            <option value="" disabled selected>Instituição...</option>
                            <option v-for="bank in POPULAR_BANKS" :key="bank.id" :value="bank.name">{{ bank.name }}</option>
                        </select>
                        <select v-model="newQuickPaymentMethodType" class="input-field-mini">
                            <option value="crédito">Cartão de Crédito</option>
                            <option value="pix">Pix (À vista)</option>
                            <option value="débito">Débito (À vista)</option>
                        </select>
                        <div class="overlay-actions">
                            <button type="button" @click="isAddingQuickPayment = false" class="btn-cancel">Cancelar</button>
                            <button type="button" @click="handleQuickPayment" class="btn-save">Salvar</button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 6. PARCELAMENTO COMPACTO COM CHIPS RÁPIDOS (DESPESAS NO CRÉDITO) -->
            <div class="tx-option-card" v-if="!isIncome && !isSelectedPaymentDirect">
                <div class="tx-option-top">
                    <div class="card-text">
                        <span class="card-title">Compra Parcelada?</span>
                        <span class="card-subtitle">Divide o valor nas próximas faturas</span>
                    </div>
                    <label class="switch">
                        <input type="checkbox" v-model="isInstallment" />
                        <span class="slider"></span>
                    </label>
                </div>

                <div v-if="isInstallment" class="tx-option-body">
                    <div class="tx-preset-row">
                        <button
                            v-for="preset in installmentQuickPresets"
                            :key="preset"
                            type="button"
                            class="tx-preset-chip"
                            :class="{ active: Number(installmentNumber) === preset }"
                            @click="installmentNumber = preset"
                        >
                            {{ preset }}x
                        </button>
                        <div class="tx-stepper">
                            <button type="button" class="stepper-btn" @click="stepInstallments(-1)" aria-label="Diminuir parcelas">−</button>
                            <span class="stepper-val">{{ installmentNumber }}x</span>
                            <button type="button" class="stepper-btn" @click="stepInstallments(1)" aria-label="Aumentar parcelas">+</button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 7. INTEGRAÇÃO ENTRADA -> CAIXINHA / APLICAÇÃO -->
            <div class="tx-option-card income-card" v-if="isIncome && piggybankStore.piggybanks.length > 0">
                <div class="tx-option-top">
                    <div class="card-text">
                        <span class="card-title">
                            <PhVault size="15" weight="duotone" class="inline-icon" />
                            Vincular a uma Caixinha / Conta?
                        </span>
                        <span class="card-subtitle">Deposite agora ou apenas vincule se o valor já está lá</span>
                    </div>
                    <label class="switch income-switch">
                        <input type="checkbox" v-model="depositToPiggybank" />
                        <span class="slider"></span>
                    </label>
                </div>

                <div v-if="depositToPiggybank" class="tx-option-body" @click.stop>
                    <div class="piggy-mode-row">
                        <button
                            type="button"
                            class="piggy-mode-chip"
                            :class="{ active: piggyLinkMode === 'deposit' }"
                            @click="piggyLinkMode = 'deposit'"
                        >
                            Somar no saldo
                        </button>
                        <button
                            type="button"
                            class="piggy-mode-chip"
                            :class="{ active: piggyLinkMode === 'link_only' }"
                            @click="piggyLinkMode = 'link_only'"
                        >
                            Apenas vincular (já está lá)
                        </button>
                    </div>

                    <div class="custom-select-wrap">
                        <button
                            type="button"
                            class="tx-select-trigger"
                            :class="{ open: openDropdown === 'piggy', placeholder: !selectedPiggybankObj }"
                            @click="toggleDropdown('piggy')"
                        >
                            <span class="trigger-label">
                                <span>{{ selectedPiggybankObj ? selectedPiggybankObj.title : 'Selecione uma caixinha...' }}</span>
                            </span>
                            <PhCaretDown size="14" weight="bold" class="trigger-caret" />
                        </button>

                        <div v-if="openDropdown === 'piggy'" class="tx-dropdown-menu open-up">
                            <button
                                v-for="piggy in piggybankStore.piggybanks"
                                :key="piggy.id_piggybank"
                                type="button"
                                class="tx-dropdown-item"
                                :class="{ active: selectedPiggybankId === piggy.id_piggybank }"
                                @click="selectedPiggybankId = piggy.id_piggybank; openDropdown = null"
                            >
                                <span class="item-main">
                                    <span>{{ piggy.title }}</span>
                                </span>
                                <PhCheck v-if="selectedPiggybankId === piggy.id_piggybank" size="14" weight="bold" class="item-check" />
                            </button>
                        </div>
                    </div>

                    <div v-if="selectedPiggybankObj" class="piggy-balance-preview">
                        <span>{{ piggyLinkMode === 'deposit' ? 'Saldo na caixinha' : 'Saldo atual (não será alterado)' }}</span>
                        <strong v-if="piggyLinkMode === 'deposit'">
                            {{ formatCurrency(selectedPiggybankObj.current_amount) }}
                            →
                            <em class="preview-after">{{ formatCurrency(projectedPiggyBalance) }}</em>
                        </strong>
                        <strong v-else>
                            {{ formatCurrency(selectedPiggybankObj.current_amount) }}
                        </strong>
                    </div>
                </div>
            </div>

            <!-- 7B. COMPARTILHAR NO MODO CASAL (só aparece se tiver vínculo ativo e estiver no Pessoal) -->
            <div class="tx-option-card couple-share-card" v-if="coupleStore.hasActiveCouple && !coupleStore.isCoupleMode">
                <div class="tx-option-top">
                    <div class="card-text">
                        <span class="card-title">
                            <PhHeart size="15" weight="fill" class="couple-inline-icon" />
                            Lançar também no Casal?
                        </span>
                        <span class="card-subtitle">Aparece aqui com selo Casal e entra no ambiente do Casal</span>
                    </div>
                    <label class="switch couple-switch">
                        <input type="checkbox" v-model="shareWithCouple" />
                        <span class="slider"></span>
                    </label>
                </div>
            </div>

            <div class="couple-env-notice" v-else-if="coupleStore.isCoupleMode">
                <PhHeart size="14" weight="fill" />
                <span>Este lançamento será salvo no ambiente isolado do <strong>Casal</strong>.</span>
            </div>

            <!-- 8. BOTÃO CTA PRINCIPAL -->
            <button type="submit" class="tx-submit-btn" :class="{ income: isIncome }" :disabled="loading">
                <PhCheck v-if="isEditing" size="18" weight="bold" />
                <PhPlus v-else size="18" weight="bold" />
                <span>{{ loading ? 'Salvando...' : (isEditing ? 'Salvar Alterações' : (isIncome ? 'Adicionar Entrada' : 'Adicionar Compra')) }}</span>
            </button>
        </form>
    </FormLayout>
</template>

<style scoped>
    .tx-form {
        display: flex;
        flex-direction: column;
        gap: 0.95rem;
    }

    .required {
        color: #EF4444;
    }

    /* 1. Segmented Control Semântico */
    .tx-type-switcher {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.35rem;
        background: var(--bg-page);
        padding: 0.3rem;
        border-radius: 12px;
        border: 1px solid var(--border-color);
    }

    .tx-type-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 0.55rem 0.75rem;
        border-radius: 9px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.82rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.18s ease;
    }

    .tx-type-btn.expense.active {
        background: var(--bg-elevated);
        color: var(--text-primary);
        border-color: rgba(244, 63, 94, 0.35);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
    }

    .tx-type-btn.expense.active svg {
        color: #F43F5E;
    }

    .tx-type-btn.income.active {
        background: rgba(16, 185, 129, 0.14);
        color: #10B981;
        border-color: rgba(16, 185, 129, 0.35);
        box-shadow: 0 2px 8px rgba(16, 185, 129, 0.12);
    }

    /* 2. Hero Input de Valor */
    .tx-amount-hero {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.25rem;
        padding: 1rem 1rem 0.9rem;
        border-radius: 16px;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        transition: border-color 0.2s ease, box-shadow 0.2s ease;
    }

    .tx-amount-hero:focus-within {
        border-color: var(--primary-color);
        box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.12);
    }

    .tx-form.is-income .tx-amount-hero:focus-within {
        border-color: #10B981;
        box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.14);
    }

    .tx-amount-label {
        font-size: 0.72rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-muted);
    }

    .tx-amount-row {
        display: flex;
        align-items: baseline;
        justify-content: center;
        gap: 0.35rem;
        width: 100%;
    }

    .tx-currency {
        font-size: 1.15rem;
        font-weight: 700;
        color: var(--text-muted);
    }

    .tx-form.is-income .tx-currency {
        color: #10B981;
    }

    .tx-amount-input {
        width: 150px;
        background: transparent;
        border: none;
        outline: none;
        text-align: left;
        font-family: inherit;
        font-size: 2.1rem;
        font-weight: 800;
        letter-spacing: -0.03em;
        font-feature-settings: "tnum";
        color: var(--text-primary);
    }

    .tx-form.is-income .tx-amount-input {
        color: #10B981;
    }

    .tx-amount-input::placeholder {
        color: var(--text-muted);
        opacity: 0.45;
    }

    .tx-installment-hint {
        font-size: 0.78rem;
        color: var(--text-secondary);
        margin-top: 2px;
        font-feature-settings: "tnum";
    }

    .tx-installment-hint strong {
        color: var(--text-primary);
    }

    /* 3. Campos Compactos */
    .tx-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.75rem;
    }

    .tx-field {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        min-width: 0;
    }

    .tx-field label {
        font-size: 0.78rem;
        font-weight: 600;
        color: var(--text-secondary);
        margin: 0;
    }

    .tx-label-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.4rem;
    }

    .tx-date-chips {
        display: flex;
        gap: 4px;
    }

    .tx-mini-chip {
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        color: var(--text-muted);
        font-family: inherit;
        font-size: 0.68rem;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 99px;
        cursor: pointer;
        transition: all 0.15s ease;
    }

    .tx-mini-chip:hover,
    .tx-mini-chip.active {
        background: var(--primary-subtle);
        border-color: rgba(99, 102, 241, 0.45);
        color: var(--primary-color);
    }

    .tx-input {
        width: 100%;
        padding: 0.65rem 0.85rem;
        border: 1px solid var(--border-color);
        border-radius: 10px;
        font-family: inherit;
        font-size: 0.9rem;
        color: var(--text-primary);
        background-color: var(--bg-input);
        transition: border-color 0.18s ease, box-shadow 0.18s ease;
        outline: none;
        box-sizing: border-box;
    }

    .tx-input:focus {
        border-color: var(--primary-color);
        background-color: var(--bg-card);
        box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.12);
    }

    .tx-input[type="date"]::-webkit-calendar-picker-indicator {
        cursor: pointer;
        opacity: 0.8;
        transition: opacity 0.15s ease;
    }

    .tx-input[type="date"]::-webkit-calendar-picker-indicator:hover {
        opacity: 1;
    }

    /* Dropdown Customizado Fintech (Substitui <select> nativo feio do Windows) */
    .custom-select-wrap {
        position: relative;
        flex: 1;
        min-width: 0;
    }

    .tx-select-trigger {
        width: 100%;
        padding: 0.65rem 0.85rem;
        border: 1px solid var(--border-color);
        border-radius: 10px;
        background-color: var(--bg-input);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 0.9rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        cursor: pointer;
        transition: border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease;
        text-align: left;
    }

    .tx-select-trigger.has-action {
        border-top-right-radius: 0;
        border-bottom-right-radius: 0;
        border-right: none;
    }

    .tx-select-trigger.placeholder {
        color: var(--text-muted);
    }

    .tx-select-trigger:hover {
        border-color: rgba(148, 163, 184, 0.35);
    }

    .tx-select-trigger.open {
        border-color: var(--primary-color);
        background-color: var(--bg-card);
        box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.12);
    }

    .trigger-label {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .trigger-caret {
        color: var(--text-muted);
        flex-shrink: 0;
        transition: transform 0.18s ease;
    }

    .tx-select-trigger.open .trigger-caret {
        transform: rotate(180deg);
        color: var(--primary-color);
    }

    .cat-color-dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        display: inline-block;
        flex-shrink: 0;
    }

    .tx-dropdown-menu {
        position: absolute;
        top: calc(100% + 6px);
        left: 0;
        right: 0;
        min-width: 210px;
        max-height: 230px;
        overflow-y: auto;
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 12px;
        padding: 5px;
        z-index: 120;
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42);
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .tx-dropdown-menu.open-up {
        top: auto;
        bottom: calc(100% + 6px);
    }

    .tx-dropdown-group {
        font-size: 0.68rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-muted);
        padding: 6px 10px 4px;
    }

    .tx-dropdown-item {
        width: 100%;
        padding: 0.55rem 0.68rem;
        border: none;
        border-radius: 8px;
        background: transparent;
        color: var(--text-primary);
        font-family: inherit;
        font-size: 0.85rem;
        font-weight: 500;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        cursor: pointer;
        text-align: left;
        transition: background 0.14s ease, color 0.14s ease;
    }

    .tx-dropdown-item:hover {
        background: var(--bg-elevated);
    }

    .tx-dropdown-item.active {
        background: var(--primary-subtle);
        color: var(--primary-color);
        font-weight: 600;
    }

    .item-main {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex-wrap: wrap;
    }

    .item-meta {
        font-size: 0.72rem;
        color: var(--text-muted);
        font-weight: 500;
    }

    .item-check {
        color: var(--primary-color);
        flex-shrink: 0;
    }

    .tx-dropdown-empty {
        padding: 0.75rem;
        text-align: center;
        font-size: 0.8rem;
        color: var(--text-muted);
    }

    .quick-add-btn.active {
        background: var(--primary-color);
        color: #FFFFFF;
        border-color: var(--primary-color);
    }

    /* Popover Rico "+ Nova Categoria" */
    .cat-popover {
        min-width: 260px;
        padding: 0.9rem;
        gap: 0.7rem;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
    }

    .popover-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .popover-header strong {
        font-size: 0.84rem;
        color: var(--text-primary);
    }

    .popover-header span {
        font-size: 0.68rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        padding: 2px 7px;
        border-radius: 99px;
        background: var(--bg-elevated);
        color: var(--text-muted);
    }

    .popover-suggestions {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
    }

    .sug-chip {
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.72rem;
        font-weight: 600;
        padding: 3px 8px;
        border-radius: 99px;
        cursor: pointer;
        transition: all 0.14s ease;
    }

    .sug-chip:hover {
        border-color: rgba(99, 102, 241, 0.45);
        color: var(--primary-color);
        background: var(--primary-subtle);
    }

    .popover-colors {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .colors-label {
        font-size: 0.74rem;
        font-weight: 600;
        color: var(--text-muted);
    }

    .colors-row {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .color-swatch {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 2px solid transparent;
        cursor: pointer;
        padding: 0;
        transition: transform 0.14s ease, box-shadow 0.14s ease;
    }

    .color-swatch:hover {
        transform: scale(1.14);
    }

    .color-swatch.active {
        border-color: #FFFFFF;
        box-shadow: 0 0 0 2px var(--primary-color);
        transform: scale(1.12);
    }

    .btn-save:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }

    .field-with-action .select-wrapper .tx-input {
        border-top-right-radius: 0;
        border-bottom-right-radius: 0;
        border-right: none;
        height: 100%;
    }

    /* 4. Cards de Opção (Parcelamento & Caixinha) */
    .tx-option-card {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 0.85rem 1rem;
        background: var(--bg-elevated);
        border-radius: 14px;
        border: 1px solid var(--border-color);
    }

    .tx-option-card.income-card {
        border-color: rgba(16, 185, 129, 0.25);
    }

    .tx-option-card.couple-share-card {
        border-color: rgba(236, 72, 153, 0.28);
    }

    .couple-inline-icon {
        vertical-align: -2px;
        margin-right: 4px;
        color: #EC4899;
    }

    .couple-switch input:checked + .slider {
        background-color: #EC4899;
    }

    .couple-env-notice {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 0.6rem 0.85rem;
        border-radius: 10px;
        background: rgba(236, 72, 153, 0.1);
        border: 1px solid rgba(236, 72, 153, 0.28);
        color: #F472B6;
        font-size: 0.78rem;
    }

    .tx-option-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
    }

    .tx-option-body {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
        padding-top: 0.65rem;
        border-top: 1px solid var(--border-color);
    }

    .piggy-mode-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
    }

    .piggy-mode-chip {
        padding: 0.42rem 0.6rem;
        border-radius: 9px;
        border: 1px solid var(--border-color);
        background: var(--bg-card);
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.74rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.14s ease;
    }

    .piggy-mode-chip.active {
        border-color: rgba(16, 185, 129, 0.5);
        background: rgba(16, 185, 129, 0.12);
        color: #10B981;
    }

    .inline-icon {
        vertical-align: -2px;
        margin-right: 4px;
        color: #10B981;
    }

    .tx-preset-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.4rem;
    }

    .tx-preset-chip {
        padding: 0.38rem 0.68rem;
        border-radius: 8px;
        border: 1px solid var(--border-color);
        background: var(--bg-card);
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;
    }

    .tx-preset-chip:hover {
        border-color: rgba(99, 102, 241, 0.45);
        color: var(--text-primary);
    }

    .tx-preset-chip.active {
        background: var(--primary-color);
        border-color: var(--primary-color);
        color: #FFFFFF;
    }

    .tx-stepper {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 2px;
        border-radius: 8px;
        border: 1px solid var(--border-color);
        background: var(--bg-card);
        margin-left: auto;
    }

    .stepper-btn {
        width: 26px;
        height: 26px;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: var(--text-secondary);
        font-size: 0.95rem;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background 0.14s ease, color 0.14s ease;
    }

    .stepper-btn:hover {
        background: var(--bg-elevated);
        color: var(--text-primary);
    }

    .stepper-val {
        min-width: 32px;
        text-align: center;
        font-size: 0.78rem;
        font-weight: 700;
        color: var(--text-primary);
        font-feature-settings: "tnum";
    }

    .tx-option-card.income-card .switch input:checked + .slider {
        background-color: #10B981;
    }

    /* 5. Botão CTA Principal */
    .tx-submit-btn {
        width: 100%;
        margin-top: 0.35rem;
        padding: 0.85rem 1rem;
        border-radius: 12px;
        border: none;
        background: var(--primary-color);
        color: #FFFFFF;
        font-family: inherit;
        font-size: 0.94rem;
        font-weight: 700;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        transition: transform 0.14s ease, box-shadow 0.18s ease, opacity 0.18s ease;
    }

    .tx-submit-btn:hover:not(:disabled) {
        transform: translateY(-1px);
        box-shadow: 0 6px 18px rgba(99, 102, 241, 0.3);
    }

    .tx-submit-btn.income {
        background: #10B981;
        color: #052E16;
    }

    .tx-submit-btn.income:hover:not(:disabled) {
        box-shadow: 0 6px 18px rgba(16, 185, 129, 0.28);
    }

    .tx-submit-btn:disabled {
        opacity: 0.6;
        cursor: not-allowed;
    }

    .card-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .card-title {
        font-size: 0.86rem;
        font-weight: 600;
        color: var(--text-primary);
    }

    .card-subtitle {
        font-size: 0.76rem;
        color: var(--text-secondary);
    }
    
    .mb-2 {
        margin-bottom: 8px;
    }

    .w-100 {
        width: 100%;
    }

     .switch {
        position: relative;
        display: inline-block;
        width: 46px;   /* Largura total da pista */
        height: 24px;  /* Altura total da pista */
    }
    /* Esconde o checkbox HTML original */
    .switch input { 
        opacity: 0;
        width: 0;
        height: 0;
    }
    /* A pista (slider) */
    .slider {
        position: absolute;
        cursor: pointer;
        top: 0; left: 0; right: 0; bottom: 0;
        background-color: #5c5c5e; /* Cor de fundo do switch desligado */
        transition: .3s;
        border-radius: 24px; /* Bordas super arredondadas */
    }
    /* A bolinha do switch */
    .slider:before {
        position: absolute;
        content: "";
        height: 18px;
        width: 18px;
        left: 3px;
        bottom: 3px;
        background-color: #000000; /* Cor da bolinha quando desligada */
        transition: .3s;
        border-radius: 50%;
    }
    /* Estado: LIGADO (:checked) */
    .switch input:checked + .slider {
        background-color: #7C3AED; 
    }
    /* Muda a cor da bolinha quando liga e joga ela pra direita */
    .switch input:checked + .slider:before {
        background-color: #FFFFFF;
        transform: translateX(22px); 
    }

    .divider::before {
        content: "";
        position: absolute;
        top: 50%;
        left: 0;
        right: 0;
        height: 1px;
        background: var(--border-color); /* Variável de borda */
        z-index: 0;
    }

    .divider span {
        background: var(--bg-card); /* Fundo do card (branco ou dark) para não cortar a linha */
        padding: 0 10px;
        color: var(--text-secondary); /* Texto secundário */
        font-size: 0.85rem;
        position: relative;
        z-index: 1;
    }

    .btn-primary {
        margin-top: 1.5rem;
    }

    /* Quick Add UI */
    .field-with-action {
        display: flex;
        gap: 0;
        align-items: stretch;
        position: relative;
    }

    .field-with-action .select-wrapper {
        flex: 1;
    }

    .field-with-action .select-wrapper .input-field {
        border-top-right-radius: 0;
        border-bottom-right-radius: 0;
        border-right: none;
        height: 100%;
    }

    .quick-add-btn {
        background: var(--bg-card);
        color: var(--text-secondary);
        border: 1px solid var(--border-color);
        width: 42px;
        border-top-right-radius: 8px;
        border-bottom-right-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: 0.2s;
        border-left: 1px solid var(--border-color);
    }

    .quick-add-btn:hover {
        background: var(--primary-color);
        color: white;
        border-color: var(--primary-color);
    }

    .quick-add-overlay {
        position: absolute;
        top: 100%;
        left: 0;
        right: 0;
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 12px;
        padding: 12px;
        z-index: 100;
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1);
        margin-top: 8px;
        backdrop-filter: blur(8px);
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    .input-field-mini {
        width: 100%;
        padding: 0.6rem;
        background: var(--bg-hover);
        border: 1px solid var(--border-color);
        border-radius: 8px;
        color: var(--text-primary);
        font-size: 0.85rem;
    }

    .overlay-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
    }

    .btn-cancel {
        background: transparent;
        border: none;
        color: var(--text-secondary);
        font-size: 0.8rem;
        cursor: pointer;
    }

    .btn-save {
        background: var(--primary-color);
        color: white;
        border: none;
        padding: 4px 12px;
        border-radius: 6px;
        font-size: 0.8rem;
        cursor: pointer;
    }

    /* Botão WhatsApp */
    .btn-whatsapp {
        width: 100%;
        padding: 0.9rem;
        background-color: #ECFDF5;
        color: #059669;
        border: 1px solid #10B981;
        border-radius: 8px;
        font-size: 1rem;
        font-weight: 600;
        cursor: pointer;
        display: flex;
        justify-content: center;
        align-items: center;
        gap: 8px;
        transition: background 0.2s;
    }

    .btn-whatsapp:hover {
        background-color: #D1FAE5;
    }
    
    .piggy-target-card {
        margin-top: 12px;
        margin-bottom: 12px;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.6rem;
    }

    .piggy-balance-preview {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        padding: 0.55rem 0.75rem;
        border-radius: 8px;
        background: rgba(16, 185, 129, 0.08);
        border: 1px solid rgba(16, 185, 129, 0.22);
        font-size: 0.8rem;
        color: var(--text-secondary);
        font-feature-settings: "tnum";
    }

    .piggy-balance-preview strong {
        color: var(--text-primary);
        font-weight: 700;
    }

    .piggy-balance-preview .preview-after {
        font-style: normal;
        color: #10B981;
    }

    @media (max-width: 640px) {
        .tx-grid-2 {
            grid-template-columns: 1fr;
        }

        .tx-amount-input {
            font-size: 1.85rem;
        }
    }

</style>