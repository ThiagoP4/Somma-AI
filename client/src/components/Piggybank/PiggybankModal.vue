<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import {
    PhX, PhBank, PhLockKey, PhLightning, PhCaretLeft, PhCaretRight,
    PhCheck, PhTrendUp, PhVault, PhSparkle
} from '@phosphor-icons/vue';
import { usePiggybankStore, type Piggybank, type YieldIndexer, type LiquidityType } from '../../stores/usePiggybankStore';
import { POPULAR_BANKS, getBankLogoUrl, getBankBrandColor, findBankFromText } from '../../utils/banks';
import CustomSelect from '../ui/CustomSelect.vue';

const props = defineProps<{
    piggybankToEdit?: Piggybank | null;
}>();

const emit = defineEmits(['close']);
const piggybankStore = usePiggybankStore();

const isEditing = computed(() => Boolean(props.piggybankToEdit));

const TOTAL_STEPS = 4;
const currentStep = ref(0);
const slideDirection = ref<'next' | 'prev'>('next');

const selectedBank = ref('Nubank');
const productType = ref('Caixinha RDB');
const customAlias = ref('');
const indexer = ref<YieldIndexer>('CDI');
const rateValue = ref<number>(100);
const liquidity = ref<LiquidityType>('daily');
const maturityDate = ref<string>('');
const initialAmount = ref<number>(0);
const targetAmount = ref<number>(0);
const composesBalance = ref(false);

const productCards = [
    { id: 'Caixinha RDB', label: 'Caixinha / Cofrinho', desc: 'RDB ou cofrinho diário', defaultIndexer: 'CDI' as YieldIndexer },
    { id: 'CDB Liquidez Diária', label: 'CDB Liquidez Diária', desc: 'Resgate livre a qualquer hora', defaultIndexer: 'CDI' as YieldIndexer },
    { id: 'CDB Vencimento Fixo', label: 'CDB Prazo Fixo', desc: 'Taxa maior com data de vencimento', defaultIndexer: 'CDI' as YieldIndexer },
    { id: 'LCI / LCA Isenta', label: 'LCI / LCA (Isento IR)', desc: 'Zero imposto de renda', defaultIndexer: 'CDI' as YieldIndexer },
    { id: 'Conta Remunerada', label: 'Conta Remunerada', desc: 'Saldo que rende automático', defaultIndexer: 'CDI' as YieldIndexer },
    { id: 'Tesouro Selic / Direto', label: 'Tesouro Direto', desc: 'Selic, Prefixado ou IPCA+', defaultIndexer: 'SELIC' as YieldIndexer }
];

const cdiQuickPresets = [100, 102, 105, 110, 115, 120, 130, 140];

const bankSelectOptions = computed(() => [
    ...POPULAR_BANKS.map((b) => ({ value: b.name, label: b.name })),
    { value: 'Outro Banco', label: 'Outro Banco' }
]);

const productSelectOptions = computed(() =>
    productCards.map((p) => ({ value: p.id, label: p.label, meta: p.desc }))
);

onMounted(() => {
    if (props.piggybankToEdit) {
        const p = props.piggybankToEdit;
        const detectedBank = p.bank_name || findBankFromText(p.title)?.name || 'Outro Banco';
        selectedBank.value = detectedBank;
        productType.value = p.product_type || 'Caixinha RDB';

        if (p.title.includes('•')) {
            customAlias.value = p.title.split('•').slice(1).join(' • ').trim();
        } else {
            customAlias.value = p.title;
        }

        indexer.value = (p.indexer as YieldIndexer) || 'CDI';
        rateValue.value = p.rate_value !== undefined && p.rate_value !== null ? Number(p.rate_value) : 100;
        liquidity.value = (p.liquidity as LiquidityType) || 'daily';
        maturityDate.value = p.maturity_date ? String(p.maturity_date).split('T')[0] || '' : '';
        initialAmount.value = Number(p.current_amount) || 0;
        targetAmount.value = Number(p.target_amount) || 0;
        composesBalance.value = Boolean(p.composes_balance);
    }
});

const brandAccentColor = computed(() => getBankBrandColor(selectedBank.value || 'Nubank'));

const goToStep = (target: number) => {
    if (target < 0 || target >= TOTAL_STEPS) return;
    slideDirection.value = target > currentStep.value ? 'next' : 'prev';
    currentStep.value = target;
};

const nextStep = () => {
    if (currentStep.value < TOTAL_STEPS - 1) {
        slideDirection.value = 'next';
        currentStep.value++;
    } else {
        handleSave();
    }
};

const prevStep = () => {
    if (currentStep.value > 0) {
        slideDirection.value = 'prev';
        currentStep.value--;
    }
};

// Swipe Gesture para celular (arrastar para o lado igual Stories)
const touchStartX = ref(0);
const onTouchStart = (e: TouchEvent) => {
    touchStartX.value = e.changedTouches[0]?.clientX || 0;
};
const onTouchEnd = (e: TouchEvent) => {
    const endX = e.changedTouches[0]?.clientX || 0;
    const deltaX = endX - touchStartX.value;
    if (Math.abs(deltaX) > 55) {
        if (deltaX < 0 && currentStep.value < TOTAL_STEPS - 1) nextStep();
        if (deltaX > 0 && currentStep.value > 0) prevStep();
    }
};

const selectBankAndAdvance = (bankName: string) => {
    selectedBank.value = bankName;
};

const selectProductCard = (prodId: string) => {
    productType.value = prodId;
    if (prodId === 'CDB Vencimento Fixo') {
        liquidity.value = 'maturity';
        composesBalance.value = false;
    } else if (liquidity.value === 'maturity' && prodId !== 'LCI / LCA Isenta') {
        liquidity.value = 'daily';
    }
};

const onIndexerSelect = (idx: YieldIndexer) => {
    indexer.value = idx;
    if (idx === 'CDI' || idx === 'SELIC') rateValue.value = 100;
    else if (idx === 'PREFIXADO') rateValue.value = 12.5;
    else if (idx === 'IPCA') rateValue.value = 6.2;
    else rateValue.value = 0;
};

const onLiquidityChange = (type: LiquidityType) => {
    liquidity.value = type;
    if (type === 'maturity') {
        composesBalance.value = false;
    }
};

const handleImageError = (e: Event, fallbackName: string) => {
    const target = e.target as HTMLImageElement;
    if (target && !target.src.includes('ui-avatars')) {
        target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(fallbackName)}&background=6366F1&color=fff`;
    }
};

// Preview ao vivo de quanto o saldo digitado vai render por mês
const previewMonthlyNetBrl = computed(() => {
    const amt = Number(initialAmount.value || 0);
    if (amt <= 0 || indexer.value === 'NONE') return 0;
    const cdiAnnual = piggybankStore.marketRates.cdiAnnualPct / 100;
    const ipcaAnnual = piggybankStore.marketRates.ipcaAnnualPct / 100;
    const r = Number(rateValue.value || 0);

    let dailyRate = 0;
    if (indexer.value === 'CDI' || indexer.value === 'SELIC') {
        dailyRate = (Math.pow(1 + cdiAnnual, 1 / 252) - 1) * (r / 100);
    } else if (indexer.value === 'PREFIXADO') {
        dailyRate = Math.pow(1 + r / 100, 1 / 252) - 1;
    } else if (indexer.value === 'IPCA') {
        const comb = (1 + ipcaAnnual) * (1 + r / 100) - 1;
        dailyRate = Math.pow(1 + comb, 1 / 252) - 1;
    }
    const grossMonth = amt * (Math.pow(1 + dailyRate, 21) - 1);
    const isExempt = productType.value.toUpperCase().includes('LCI') || productType.value.toUpperCase().includes('LCA');
    return isExempt ? grossMonth : grossMonth * (1 - 0.225);
});

const formatCurrency = (val: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

const handleSave = async () => {
    const bankPart = selectedBank.value === 'Outro Banco' ? '' : selectedBank.value;
    const aliasPart = customAlias.value.trim() || productType.value;
    const finalTitle = bankPart ? `${bankPart} • ${aliasPart}` : aliasPart;

    if (!finalTitle) return;

    const metaPayload = {
        bank_name: selectedBank.value,
        product_type: productType.value,
        indexer: indexer.value,
        rate_value: indexer.value === 'NONE' ? 0 : Number(rateValue.value) || 0,
        liquidity: liquidity.value,
        maturity_date: liquidity.value === 'maturity' && maturityDate.value ? maturityDate.value : null
    };

    if (isEditing.value && props.piggybankToEdit) {
        await piggybankStore.updatePiggybank(props.piggybankToEdit.id_piggybank, {
            title: finalTitle,
            target_amount: Number(targetAmount.value) || 0,
            current_amount: Number(initialAmount.value) || 0,
            composes_balance: composesBalance.value,
            ...metaPayload
        });
    } else {
        await piggybankStore.createPiggybank(
            finalTitle,
            Number(targetAmount.value) || 0,
            composesBalance.value,
            metaPayload,
            Number(initialAmount.value) || 0
        );
    }

    emit('close');
};
</script>

<template>
    <div class="story-overlay" @mousedown.self="$emit('close')">
        <!-- MODO EDIÇÃO DIRETA (TELA ÚNICA — SEM REFAZER OS 4 PASSOS) -->
        <div
            v-if="isEditing"
            class="edit-direct-card"
            :style="{ '--story-accent': brandAccentColor }"
        >
            <div class="story-ambient-glow"></div>

            <div class="story-top-header">
                <div class="story-author">
                    <img
                        v-if="selectedBank && getBankLogoUrl(selectedBank)"
                        :src="getBankLogoUrl(selectedBank) ?? undefined"
                        :alt="selectedBank"
                        class="story-bank-avatar"
                        @error="(e) => handleImageError(e, selectedBank)"
                    />
                    <div v-else class="story-bank-fallback">
                        <PhBank size="18" weight="duotone" />
                    </div>
                    <div class="story-author-meta">
                        <strong>Editar Aplicação</strong>
                        <span>{{ selectedBank }} • {{ customAlias || productType }}</span>
                    </div>
                </div>

                <button type="button" class="story-close-btn" @click="$emit('close')" aria-label="Fechar">
                    <PhX size="20" weight="bold" />
                </button>
            </div>

            <form class="edit-direct-body" @submit.prevent="handleSave">
                <div class="edit-grid-2">
                    <div class="story-field-box">
                        <label>Instituição / Banco</label>
                        <CustomSelect
                            v-model="selectedBank"
                            :options="bankSelectOptions"
                            placeholder="Selecione o banco..."
                        />
                    </div>

                    <div class="story-field-box">
                        <label>Apelido da Aplicação</label>
                        <input
                            v-model="customAlias"
                            type="text"
                            placeholder="Ex: Turbo NuCel, Reserva..."
                            class="story-text-input"
                        />
                    </div>
                </div>

                <div class="story-field-box">
                    <label>Modalidade</label>
                    <CustomSelect
                        :model-value="productType"
                        :options="productSelectOptions"
                        placeholder="Selecione a modalidade..."
                        @update:model-value="(val) => selectProductCard(String(val))"
                    />
                </div>

                <div class="edit-section-box">
                    <label class="edit-section-label">Rentabilidade</label>
                    <div class="indexer-pills-row">
                        <button type="button" class="idx-pill" :class="{ active: indexer === 'CDI' }" @click="onIndexerSelect('CDI')">% do CDI</button>
                        <button type="button" class="idx-pill" :class="{ active: indexer === 'PREFIXADO' }" @click="onIndexerSelect('PREFIXADO')">Prefixado</button>
                        <button type="button" class="idx-pill" :class="{ active: indexer === 'IPCA' }" @click="onIndexerSelect('IPCA')">IPCA +</button>
                        <button type="button" class="idx-pill" :class="{ active: indexer === 'NONE' }" @click="onIndexerSelect('NONE')">Sem Juros</button>
                    </div>

                    <div v-if="indexer !== 'NONE'" class="edit-rate-row">
                        <div class="edit-rate-input-wrap">
                            <input
                                v-model.number="rateValue"
                                type="number"
                                step="0.5"
                                min="0"
                                class="story-text-input edit-rate-input"
                            />
                            <span class="edit-rate-unit">
                                {{ indexer === 'CDI' ? '% do CDI' : indexer === 'PREFIXADO' ? '% a.a.' : '% + IPCA' }}
                            </span>
                        </div>

                        <div v-if="indexer === 'CDI'" class="cdi-presets-row edit-presets">
                            <button
                                v-for="preset in cdiQuickPresets"
                                :key="preset"
                                type="button"
                                class="cdi-chip"
                                :class="{ active: Number(rateValue) === preset }"
                                @click="rateValue = preset"
                            >
                                {{ preset }}%
                            </button>
                        </div>
                    </div>
                </div>

                <div class="edit-grid-2">
                    <div class="story-field-box">
                        <label>Saldo Atual (R$)</label>
                        <input
                            v-model.number="initialAmount"
                            type="number"
                            min="0"
                            step="0.01"
                            class="story-text-input"
                        />
                    </div>

                    <div class="story-field-box">
                        <label>Meta (R$) <small>(0 = sem meta)</small></label>
                        <input
                            v-model.number="targetAmount"
                            type="number"
                            min="0"
                            step="100"
                            class="story-text-input"
                        />
                    </div>
                </div>

                <div v-if="previewMonthlyNetBrl > 0" class="live-yield-preview">
                    <PhSparkle size="15" weight="fill" />
                    <span>Estimativa atual: <strong>+{{ formatCurrency(previewMonthlyNetBrl) }}/mês</strong> líquidos</span>
                </div>

                <div class="liquidity-story-row">
                    <button
                        type="button"
                        class="liq-story-card"
                        :class="{ active: liquidity === 'daily' }"
                        @click="onLiquidityChange('daily')"
                    >
                        <PhLightning size="16" weight="fill" />
                        <div>
                            <strong>Resgate Livre</strong>
                            <span>Liquidez diária</span>
                        </div>
                    </button>

                    <button
                        type="button"
                        class="liq-story-card locked"
                        :class="{ active: liquidity === 'maturity' }"
                        @click="onLiquidityChange('maturity')"
                    >
                        <PhLockKey size="16" weight="fill" />
                        <div>
                            <strong>No Vencimento</strong>
                            <span>Travado até a data</span>
                        </div>
                    </button>
                </div>

                <div v-if="liquidity === 'maturity'" class="story-field-box">
                    <label>Data de Vencimento</label>
                    <input type="date" v-model="maturityDate" class="story-text-input" />
                </div>

                <div class="pocket-choice-row">
                    <button
                        type="button"
                        class="pocket-card"
                        :class="{ active: !composesBalance }"
                        @click="composesBalance = false"
                    >
                        <PhLockKey size="16" weight="duotone" />
                        <div>
                            <strong>Reserva Isolada</strong>
                            <span>Fora do saldo do mês</span>
                        </div>
                    </button>

                    <button
                        type="button"
                        class="pocket-card emerald"
                        :class="{ active: composesBalance }"
                        @click="composesBalance = true"
                    >
                        <PhVault size="16" weight="duotone" />
                        <div>
                            <strong>Giro do Mês</strong>
                            <span>Soma ao saldo na Home</span>
                        </div>
                    </button>
                </div>

                <div class="edit-direct-footer">
                    <button type="button" class="story-nav-btn prev" @click="$emit('close')">
                        Cancelar
                    </button>
                    <button type="submit" class="story-nav-btn finish">
                        <PhCheck size="16" weight="bold" />
                        <span>Salvar alterações</span>
                    </button>
                </div>
            </form>
        </div>

        <!-- MODO CRIAÇÃO GUIADA (CARROSSEL STORIES DE 4 ETAPAS) -->
        <div
            v-else
            class="story-card"
            :style="{ '--story-accent': brandAccentColor }"
            @touchstart="onTouchStart"
            @touchend="onTouchEnd"
        >
            <!-- Brilho de fundo dinâmico com a cor do banco escolhido -->
            <div class="story-ambient-glow"></div>

            <!-- 1. BARRAS DE PROGRESSO ESTILO STORIES (INSTAGRAM / WHATSAPP) -->
            <div class="story-progress-bars">
                <button
                    v-for="stepIdx in TOTAL_STEPS"
                    :key="stepIdx"
                    type="button"
                    class="story-bar-segment"
                    :class="{
                        'is-done': stepIdx - 1 < currentStep,
                        'is-active': stepIdx - 1 === currentStep
                    }"
                    @click="goToStep(stepIdx - 1)"
                    :aria-label="`Etapa ${stepIdx}`"
                >
                    <span class="story-bar-fill"></span>
                </button>
            </div>

            <!-- 2. CABEÇALHO COMPACTO DO STORY -->
            <div class="story-top-header">
                <div class="story-author">
                    <img
                        v-if="selectedBank && getBankLogoUrl(selectedBank)"
                        :src="getBankLogoUrl(selectedBank) ?? undefined"
                        :alt="selectedBank"
                        class="story-bank-avatar"
                        @error="(e) => handleImageError(e, selectedBank)"
                    />
                    <div v-else class="story-bank-fallback">
                        <PhBank size="18" weight="duotone" />
                    </div>
                    <div class="story-author-meta">
                        <strong>{{ selectedBank }}</strong>
                        <span>{{ customAlias || productType }} • Etapa {{ currentStep + 1 }} de {{ TOTAL_STEPS }}</span>
                    </div>
                </div>

                <button type="button" class="story-close-btn" @click="$emit('close')" aria-label="Fechar">
                    <PhX size="20" weight="bold" />
                </button>
            </div>

            <!-- 3. PALCO CENTRAL DO CARROSSEL (CADA TELA FAZ 1 PERGUNTA SIMPLES E VISUAL) -->
            <div class="story-stage">
                <Transition :name="slideDirection === 'next' ? 'story-slide-next' : 'story-slide-prev'" mode="out-in">
                    <!-- SLIDE 1: QUAL É O BANCO? -->
                    <div v-if="currentStep === 0" key="step-0" class="story-slide">
                        <div class="slide-question">
                            <span class="slide-kicker">1. Instituição</span>
                            <h2>Onde seu dinheiro está guardado?</h2>
                            <p>Toque no banco da sua caixinha ou aplicação</p>
                        </div>

                        <div class="banks-visual-grid">
                            <button
                                v-for="bank in POPULAR_BANKS"
                                :key="bank.id"
                                type="button"
                                class="bank-tile"
                                :class="{ selected: selectedBank === bank.name }"
                                @click="selectBankAndAdvance(bank.name)"
                            >
                                <img
                                    v-if="getBankLogoUrl(bank.name)"
                                    :src="getBankLogoUrl(bank.name) ?? undefined"
                                    :alt="bank.name"
                                    class="bt-logo"
                                    @error="(e) => handleImageError(e, bank.name)"
                                />
                                <div v-else class="bt-fallback">
                                    <PhBank size="20" weight="duotone" />
                                </div>
                                <span class="bt-name">{{ bank.name }}</span>
                                <span v-if="selectedBank === bank.name" class="bt-check">
                                    <PhCheck size="11" weight="bold" />
                                </span>
                            </button>
                        </div>
                    </div>

                    <!-- SLIDE 2: O QUE É ESSA APLICAÇÃO? -->
                    <div v-else-if="currentStep === 1" key="step-1" class="story-slide">
                        <div class="slide-question">
                            <span class="slide-kicker">2. Modalidade & Nome</span>
                            <h2>Qual é o tipo de aplicação?</h2>
                            <p>Escolha a modalidade e dê um apelido se quiser</p>
                        </div>

                        <div class="products-visual-grid">
                            <button
                                v-for="prod in productCards"
                                :key="prod.id"
                                type="button"
                                class="prod-tile"
                                :class="{ selected: productType === prod.id }"
                                @click="selectProductCard(prod.id)"
                            >
                                <strong>{{ prod.label }}</strong>
                                <span>{{ prod.desc }}</span>
                            </button>
                        </div>

                        <div class="story-field-box">
                            <label>Quer dar um apelido para identificar fácil? (opcional)</label>
                            <input
                                v-model="customAlias"
                                type="text"
                                :placeholder="`Ex: Cofrinho da Virada, Reserva...`"
                                class="story-text-input"
                                @keyup.enter="nextStep"
                            />
                        </div>
                    </div>

                    <!-- SLIDE 3: QUANTO RENDE E QUANDO PODE RESGATAR? -->
                    <div v-else-if="currentStep === 2" key="step-2" class="story-slide">
                        <div class="slide-question">
                            <span class="slide-kicker">3. Rentabilidade & Prazo</span>
                            <h2>Quanto essa aplicação rende?</h2>
                            <p>Toque em uma taxa rápida ou digite o valor exato</p>
                        </div>

                        <!-- Pílulas de Indexador -->
                        <div class="indexer-pills-row">
                            <button
                                type="button"
                                class="idx-pill"
                                :class="{ active: indexer === 'CDI' }"
                                @click="onIndexerSelect('CDI')"
                            >
                                % do CDI
                            </button>
                            <button
                                type="button"
                                class="idx-pill"
                                :class="{ active: indexer === 'PREFIXADO' }"
                                @click="onIndexerSelect('PREFIXADO')"
                            >
                                Prefixado
                            </button>
                            <button
                                type="button"
                                class="idx-pill"
                                :class="{ active: indexer === 'IPCA' }"
                                @click="onIndexerSelect('IPCA')"
                            >
                                IPCA +
                            </button>
                            <button
                                type="button"
                                class="idx-pill"
                                :class="{ active: indexer === 'NONE' }"
                                @click="onIndexerSelect('NONE')"
                            >
                                Sem Juros
                            </button>
                        </div>

                        <!-- Atalhos rápidos de % do CDI + Input grande -->
                        <div v-if="indexer !== 'NONE'" class="rate-showcase-box">
                            <div class="rate-big-input-row">
                                <input
                                    v-model.number="rateValue"
                                    type="number"
                                    step="0.5"
                                    min="0"
                                    class="rate-hero-input"
                                />
                                <span class="rate-unit-badge">
                                    {{ indexer === 'CDI' ? '% do CDI' : indexer === 'PREFIXADO' ? '% ao ano' : '% + IPCA' }}
                                </span>
                            </div>

                            <div v-if="indexer === 'CDI'" class="cdi-presets-row">
                                <button
                                    v-for="preset in cdiQuickPresets"
                                    :key="preset"
                                    type="button"
                                    class="cdi-chip"
                                    :class="{ active: Number(rateValue) === preset }"
                                    @click="rateValue = preset"
                                >
                                    {{ preset }}%
                                </button>
                            </div>
                        </div>

                        <!-- Liquidez: Livre vs Travado -->
                        <div class="liquidity-story-row">
                            <button
                                type="button"
                                class="liq-story-card"
                                :class="{ active: liquidity === 'daily' }"
                                @click="onLiquidityChange('daily')"
                            >
                                <PhLightning size="18" weight="fill" />
                                <div>
                                    <strong>Resgate Livre</strong>
                                    <span>Liquidez diária (D+0)</span>
                                </div>
                            </button>

                            <button
                                type="button"
                                class="liq-story-card locked"
                                :class="{ active: liquidity === 'maturity' }"
                                @click="onLiquidityChange('maturity')"
                            >
                                <PhLockKey size="18" weight="fill" />
                                <div>
                                    <strong>No Vencimento</strong>
                                    <span>Travado até a data</span>
                                </div>
                            </button>
                        </div>

                        <div v-if="liquidity === 'maturity'" class="story-field-box">
                            <label>Data de Vencimento</label>
                            <input type="date" v-model="maturityDate" class="story-text-input" />
                        </div>
                    </div>

                    <!-- SLIDE 4: QUANTO TEM GUARDADO AGORA? -->
                    <div v-else key="step-3" class="story-slide">
                        <div class="slide-question">
                            <span class="slide-kicker">4. Saldo & Objetivo</span>
                            <h2>Quanto está guardado hoje?</h2>
                            <p>Digite o saldo atual que aparece no app do {{ selectedBank }}</p>
                        </div>

                        <div class="balance-hero-box">
                            <span class="currency-prefix">R$</span>
                            <input
                                v-model.number="initialAmount"
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0,00"
                                class="balance-hero-input"
                                @keyup.enter="handleSave"
                            />
                        </div>

                        <div v-if="previewMonthlyNetBrl > 0" class="live-yield-preview">
                            <PhSparkle size="15" weight="fill" />
                            <span>Vai render cerca de <strong>+{{ formatCurrency(previewMonthlyNetBrl) }}/mês</strong> líquidos</span>
                        </div>

                        <div class="story-field-box">
                            <label>Tem uma meta para alcançar nessa caixinha? <small>(Opcional — deixe 0 se não tiver)</small></label>
                            <input
                                v-model.number="targetAmount"
                                type="number"
                                min="0"
                                step="100"
                                placeholder="0 (Sem meta específica)"
                                class="story-text-input"
                            />
                        </div>

                        <div class="pocket-choice-row">
                            <button
                                type="button"
                                class="pocket-card"
                                :class="{ active: !composesBalance }"
                                @click="composesBalance = false"
                            >
                                <PhLockKey size="18" weight="duotone" />
                                <div>
                                    <strong>Reserva Isolada</strong>
                                    <span>Protegido fora do saldo do mês</span>
                                </div>
                            </button>

                            <button
                                type="button"
                                class="pocket-card emerald"
                                :class="{ active: composesBalance }"
                                @click="composesBalance = true"
                            >
                                <PhVault size="18" weight="duotone" />
                                <div>
                                    <strong>Giro do Mês</strong>
                                    <span>Soma ao Saldo Disponível na Home</span>
                                </div>
                            </button>
                        </div>
                    </div>
                </Transition>
            </div>

            <!-- 4. RODAPÉ DE NAVEGAÇÃO DO CARROSSEL (VOLTAR / PRÓXIMO / SALVAR) -->
            <div class="story-footer">
                <button
                    v-if="currentStep > 0"
                    type="button"
                    class="story-nav-btn prev"
                    @click="prevStep"
                >
                    <PhCaretLeft size="16" weight="bold" />
                    <span>Anterior</span>
                </button>
                <div v-else></div>

                <div class="story-dots">
                    <span
                        v-for="idx in TOTAL_STEPS"
                        :key="idx"
                        class="s-dot"
                        :class="{ active: idx - 1 === currentStep }"
                        @click="goToStep(idx - 1)"
                    ></span>
                </div>

                <button
                    v-if="currentStep < TOTAL_STEPS - 1"
                    type="button"
                    class="story-nav-btn next"
                    @click="nextStep"
                >
                    <span>Próximo</span>
                    <PhCaretRight size="16" weight="bold" />
                </button>
                <button
                    v-else
                    type="button"
                    class="story-nav-btn finish"
                    @click="handleSave"
                >
                    <PhTrendUp size="16" weight="bold" />
                    <span>{{ isEditing ? 'Salvar' : 'Concluir' }}</span>
                </button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.story-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.76);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
    padding: 1rem;
}

.story-card {
    --story-accent: #6366F1;
    position: relative;
    overflow: hidden;
    background: var(--bg-card);
    border: 1px solid color-mix(in srgb, var(--story-accent) 40%, var(--border-color));
    border-radius: 24px;
    width: 100%;
    max-width: 470px;
    min-height: 540px;
    max-height: 92dvh;
    padding: 1.15rem 1.35rem 1.25rem;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 1rem;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
}

.story-ambient-glow {
    position: absolute;
    top: -110px;
    left: 50%;
    transform: translateX(-50%);
    width: 340px;
    height: 220px;
    background: radial-gradient(circle, color-mix(in srgb, var(--story-accent) 28%, transparent) 0%, transparent 72%);
    pointer-events: none;
    transition: background 0.35s ease;
}

/* 1. BARRAS DE STORIES NO TOPO */
.story-progress-bars {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
    position: relative;
    z-index: 2;
}

.story-bar-segment {
    height: 5px;
    border-radius: 99px;
    background: rgba(255, 255, 255, 0.14);
    border: none;
    padding: 0;
    overflow: hidden;
    cursor: pointer;
    position: relative;
}

.story-bar-fill {
    display: block;
    height: 100%;
    width: 0%;
    border-radius: 99px;
    background: var(--story-accent);
    transition: width 0.3s ease, background-color 0.3s ease;
}

.story-bar-segment.is-done .story-bar-fill,
.story-bar-segment.is-active .story-bar-fill {
    width: 100%;
}

/* 2. HEADER DO STORY */
.story-top-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    position: relative;
    z-index: 2;
}

.story-author {
    display: flex;
    align-items: center;
    gap: 0.65rem;
}

.story-bank-avatar {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    object-fit: contain;
    background: white;
    padding: 3px;
    border: 1.5px solid var(--story-accent);
}

.story-bank-fallback {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: var(--primary-subtle);
    color: var(--primary-color);
    display: flex;
    align-items: center;
    justify-content: center;
}

.story-author-meta {
    display: flex;
    flex-direction: column;
}

.story-author-meta strong {
    font-size: 0.86rem;
    color: var(--text-primary);
}

.story-author-meta span {
    font-size: 0.72rem;
    color: var(--text-secondary);
}

.story-close-btn {
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid var(--border-color);
    color: var(--text-secondary);
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.15s ease;
}

.story-close-btn:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
}

/* 3. PALCO CENTRAL */
.story-stage {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    overflow-y: auto;
    overflow-x: hidden;
    position: relative;
    z-index: 2;
    padding: 0.25rem 0;
}

.story-slide {
    display: flex;
    flex-direction: column;
    gap: 1.1rem;
}

.slide-question {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
}

.slide-kicker {
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--primary-color);
}

.slide-question h2 {
    margin: 0;
    font-size: 1.35rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-primary);
}

.slide-question p {
    margin: 0;
    font-size: 0.82rem;
    color: var(--text-secondary);
}

/* SLIDE 1: GRID DE BANCOS */
.banks-visual-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.65rem;
    max-height: 320px;
    overflow-y: auto;
    padding-right: 2px;
}

.bank-tile {
    position: relative;
    background: var(--bg-elevated);
    border: 1.5px solid var(--border-color);
    border-radius: 14px;
    padding: 0.85rem 0.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
    font-family: inherit;
    transition: all 0.16s ease;
}

.bank-tile:hover {
    border-color: var(--text-muted);
    transform: translateY(-2px);
}

.bank-tile.selected {
    border-color: var(--primary-color);
    background: var(--primary-subtle);
    box-shadow: 0 6px 18px rgba(99, 102, 241, 0.2);
}

.bt-logo {
    width: 40px;
    height: 40px;
    border-radius: 11px;
    object-fit: contain;
    background: white;
    padding: 3px;
}

.bt-fallback {
    width: 40px;
    height: 40px;
    border-radius: 11px;
    background: var(--bg-card);
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    justify-content: center;
}

.bt-name {
    font-size: 0.76rem;
    font-weight: 700;
    color: var(--text-primary);
    text-align: center;
    line-height: 1.2;
}

.bt-check {
    position: absolute;
    top: 7px;
    right: 7px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--primary-color);
    color: white;
    display: flex;
    align-items: center;
    justify-content: center;
}

/* SLIDE 2: MODALIDADES */
.products-visual-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.6rem;
}

.prod-tile {
    background: var(--bg-elevated);
    border: 1.5px solid var(--border-color);
    border-radius: 13px;
    padding: 0.75rem 0.85rem;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-align: left;
    gap: 3px;
    cursor: pointer;
    font-family: inherit;
    transition: all 0.15s ease;
}

.prod-tile strong {
    font-size: 0.82rem;
    color: var(--text-primary);
}

.prod-tile span {
    font-size: 0.7rem;
    color: var(--text-secondary);
    line-height: 1.3;
}

.prod-tile.selected {
    border-color: var(--primary-color);
    background: var(--primary-subtle);
}

.story-field-box {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
}

.story-field-box label {
    font-size: 0.76rem;
    font-weight: 600;
    color: var(--text-secondary);
}

.story-text-input {
    width: 100%;
    padding: 0.75rem 0.9rem;
    border-radius: 12px;
    border: 1px solid var(--border-color);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font-size: 0.9rem;
    font-family: inherit;
}

/* SLIDE 3: RENTABILIDADE */
.indexer-pills-row {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0.45rem;
}

.idx-pill {
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
    color: var(--text-secondary);
    padding: 0.5rem 0.4rem;
    border-radius: 10px;
    font-size: 0.76rem;
    font-weight: 700;
    cursor: pointer;
    font-family: inherit;
    transition: all 0.15s;
}

.idx-pill.active {
    background: var(--primary-color);
    border-color: var(--primary-color);
    color: white;
}

.rate-showcase-box {
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
    border-radius: 16px;
    padding: 0.95rem 1.1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
}

.rate-big-input-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
}

.rate-hero-input {
    width: 120px;
    text-align: center;
    font-size: 1.85rem;
    font-weight: 800;
    padding: 0.3rem 0.5rem;
    border-radius: 12px;
    border: 1.5px solid var(--primary-color);
    background: var(--bg-card);
    color: var(--text-primary);
    font-feature-settings: "tnum";
}

.rate-unit-badge {
    font-size: 0.9rem;
    font-weight: 700;
    color: var(--primary-color);
}

.cdi-presets-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.4rem;
}

.cdi-chip {
    background: var(--bg-card);
    border: 1px solid var(--border-color);
    color: var(--text-secondary);
    padding: 4px 10px;
    border-radius: 99px;
    font-size: 0.74rem;
    font-weight: 700;
    cursor: pointer;
    font-family: inherit;
    transition: all 0.15s;
}

.cdi-chip.active {
    background: var(--primary-subtle);
    border-color: var(--primary-color);
    color: var(--primary-color);
}

.liquidity-story-row,
.pocket-choice-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.6rem;
}

.liq-story-card,
.pocket-card {
    background: var(--bg-elevated);
    border: 1.5px solid var(--border-color);
    border-radius: 13px;
    padding: 0.75rem 0.85rem;
    display: flex;
    align-items: center;
    gap: 0.65rem;
    text-align: left;
    cursor: pointer;
    font-family: inherit;
    color: var(--text-secondary);
    transition: all 0.15s;
}

.liq-story-card div,
.pocket-card div {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.liq-story-card strong,
.pocket-card strong {
    font-size: 0.8rem;
    color: var(--text-primary);
}

.liq-story-card span,
.pocket-card span {
    font-size: 0.68rem;
    color: var(--text-secondary);
    line-height: 1.25;
}

.liq-story-card.active,
.pocket-card.emerald.active {
    background: var(--success-bg);
    border-color: rgba(16, 185, 129, 0.4);
    color: var(--success-text);
}

.liq-story-card.locked.active {
    background: rgba(245, 158, 11, 0.14);
    border-color: rgba(245, 158, 11, 0.4);
    color: #F59E0B;
}

.pocket-card.active {
    background: var(--primary-subtle);
    border-color: var(--primary-color);
    color: var(--primary-color);
}

/* SLIDE 4: SALDO HERO */
.balance-hero-box {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    background: var(--bg-elevated);
    border: 1.5px solid var(--primary-color);
    border-radius: 16px;
    padding: 0.85rem 1.25rem;
}

.currency-prefix {
    font-size: 1.35rem;
    font-weight: 800;
    color: var(--text-secondary);
}

.balance-hero-input {
    width: 100%;
    border: none !important;
    background: transparent !important;
    font-size: 2rem;
    font-weight: 800;
    color: var(--text-primary);
    outline: none !important;
    box-shadow: none !important;
    padding: 0 !important;
    font-feature-settings: "tnum";
}

.live-yield-preview {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    background: var(--success-bg);
    color: var(--success-text);
    border: 1px solid rgba(16, 185, 129, 0.3);
    padding: 0.5rem 0.9rem;
    border-radius: 99px;
    font-size: 0.78rem;
    align-self: center;
}

/* 4. RODAPÉ DO STORY */
.story-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--border-color);
    position: relative;
    z-index: 2;
}

.story-dots {
    display: flex;
    align-items: center;
    gap: 6px;
}

.s-dot {
    width: 7px;
    height: 7px;
    border-radius: 99px;
    background: var(--border-color);
    cursor: pointer;
    transition: all 0.2s ease;
}

.s-dot.active {
    width: 20px;
    background: var(--primary-color);
}

.story-nav-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.6rem 1.1rem;
    border-radius: 12px;
    font-family: inherit;
    font-size: 0.84rem;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.15s ease;
}

.story-nav-btn.prev {
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
    color: var(--text-secondary);
}

.story-nav-btn.prev:hover {
    color: var(--text-primary);
}

.story-nav-btn.next {
    background: var(--primary-color);
    border: none;
    color: white;
}

.story-nav-btn.finish {
    background: #10B981;
    border: none;
    color: #052E16;
}

/* ANIMAÇÕES DE TRANSIÇÃO HORIZONTAL CARROSSEL */
.story-slide-next-enter-active,
.story-slide-next-leave-active,
.story-slide-prev-enter-active,
.story-slide-prev-leave-active {
    transition: all 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.story-slide-next-enter-from {
    opacity: 0;
    transform: translateX(28px);
}
.story-slide-next-leave-to {
    opacity: 0;
    transform: translateX(-28px);
}

.story-slide-prev-enter-from {
    opacity: 0;
    transform: translateX(-28px);
}
.story-slide-prev-leave-to {
    opacity: 0;
    transform: translateX(28px);
}

/* MODO EDIÇÃO DIRETA (TELA ÚNICA) */
.edit-direct-card {
    --story-accent: #6366F1;
    position: relative;
    overflow: hidden;
    background: var(--bg-card);
    border: 1px solid color-mix(in srgb, var(--story-accent) 40%, var(--border-color));
    border-radius: 22px;
    width: 100%;
    max-width: 540px;
    max-height: 92dvh;
    padding: 1.25rem 1.45rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
}

.edit-direct-body {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    overflow-y: auto;
    padding-right: 2px;
}

.edit-grid-2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
}

.edit-section-box {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    padding: 0.85rem;
    border-radius: 14px;
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
}

.edit-section-label {
    font-size: 0.78rem;
    font-weight: 700;
    color: var(--text-secondary);
}

.edit-rate-row {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
}

.edit-rate-input-wrap {
    display: flex;
    align-items: center;
    gap: 0.6rem;
}

.edit-rate-input {
    max-width: 130px;
    font-weight: 700;
    font-feature-settings: "tnum";
}

.edit-rate-unit {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-secondary);
}

.edit-presets {
    justify-content: flex-start;
}

.edit-direct-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.65rem;
    padding-top: 0.75rem;
    margin-top: 0.25rem;
    border-top: 1px solid var(--border-color);
}

@media (max-width: 520px) {
    .story-card,
    .edit-direct-card {
        padding: 1rem;
    }
    .story-card {
        min-height: 500px;
    }
    .edit-grid-2,
    .products-visual-grid,
    .liquidity-story-row,
    .pocket-choice-row {
        grid-template-columns: 1fr;
    }
}
</style>
