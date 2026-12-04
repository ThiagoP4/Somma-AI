<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import {
    useAssetsStore,
    type AssetClass,
    type VariableAsset
} from '../../stores/useAssetsStore';
import { useAlertStore } from '../../stores/useAlertStore';
import { getBankLogoUrl } from '../../utils/banks';
import {
    PhX, PhTrendUp, PhMagnifyingGlass, PhCoins, PhCaretLeft, PhCaretRight,
    PhCheck, PhSparkle, PhBuildings, PhGlobeHemisphereWest
} from '@phosphor-icons/vue';

const props = defineProps<{
    assetToEdit?: VariableAsset | null;
}>();

const emit = defineEmits(['close']);

const assetsStore = useAssetsStore();
const { showAlert } = useAlertStore();

const isEditing = computed(() => Boolean(props.assetToEdit));

const TOTAL_STEPS = 4;
const currentStep = ref(0);
const slideDirection = ref<'next' | 'prev'>('next');

const assetClass = ref<AssetClass>('FII');
const ticker = ref('');
const name = ref('');
const broker = ref('Nubank / NuInvest');
const quantity = ref<number>(0);
const averagePrice = ref<number>(0);
const currentPrice = ref<number>(0);
const totalPositionBrl = ref<number>(0);
const stakingApy = ref<number | null>(null);
const lastDividendPerShare = ref<number | null>(null);
const lastDividendDate = ref<string | null>(null);
const isSearchingQuote = ref(false);
const isSaving = ref(false);

const ASSET_CLASSES: { value: AssetClass; label: string; desc: string; hint: string; color: string }[] = [
    { value: 'FII', label: 'FII (Fundo Imobiliário)', desc: 'Dividendos mensais isentos de IR', hint: 'Ex: MXRF11, BTLG11, HGLG11', color: '#10B981' },
    { value: 'ACAO', label: 'Ação (B3)', desc: 'Empresas listadas na Bolsa', hint: 'Ex: PETR4, VALE3, ITUB4, BBAS3', color: '#6366F1' },
    { value: 'CRIPTO', label: 'Criptomoeda', desc: 'Bitcoin, USDT, Solana, Ethereum', hint: 'Ex: BTC, USDT, ETH, SOL', color: '#F59E0B' },
    { value: 'ETF', label: 'ETF (Índice)', desc: 'S&P 500, Ibovespa, Renda Global', hint: 'Ex: IVVB11, BOVA11, WRLD11', color: '#0EA5E9' },
    { value: 'BDR', label: 'BDR / Internacional', desc: 'Apple, Nvidia, Microsoft na B3', hint: 'Ex: AAPL34, NVDC34, MSFT34', color: '#A855F7' }
];

const POPULAR_TICKERS_BY_CLASS: Record<AssetClass, string[]> = {
    FII: ['MXRF11', 'BTLG11', 'HGLG11', 'XPML11', 'KNRI11', 'VISC11', 'KNCR11', 'GARE11'],
    ACAO: ['PETR4', 'VALE3', 'ITUB4', 'BBAS3', 'WEGE3', 'BBDC4', 'TAEE11', 'PRIO3'],
    CRIPTO: ['USDT', 'BTC', 'ETH', 'SOL', 'BNB', 'USDC'],
    ETF: ['IVVB11', 'BOVA11', 'SMAL11', 'HASH11', 'GOLD11'],
    BDR: ['NVDC34', 'AAPL34', 'MSFT34', 'AMZO34', 'GOGL34']
};

const BROKERS = [
    'Nubank / NuInvest',
    'Banco Inter',
    'XP Investimentos',
    'BTG Pactual',
    'Rico',
    'Clear',
    'Binance',
    'Mercado Bitcoin',
    'Coinbase',
    'Cold Wallet / Hardware',
    'Outra Corretora'
];

const currentClassMeta = computed(() =>
    ASSET_CLASSES.find(c => c.value === assetClass.value) || ASSET_CLASSES[0]!
);

onMounted(() => {
    if (props.assetToEdit) {
        assetClass.value = props.assetToEdit.asset_class || 'ACAO';
        ticker.value = props.assetToEdit.ticker || '';
        name.value = props.assetToEdit.name || '';
        broker.value = props.assetToEdit.broker || 'Nubank / NuInvest';
        quantity.value = Number(props.assetToEdit.quantity) || 0;
        averagePrice.value = Number(props.assetToEdit.average_price) || 0;
        currentPrice.value = Math.round((Number(props.assetToEdit.current_price) || 0) * 100) / 100;
        totalPositionBrl.value = Math.round(quantity.value * (Number(props.assetToEdit.current_price) || 0) * 100) / 100;
        stakingApy.value = props.assetToEdit.staking_apy ?? null;
        lastDividendPerShare.value = props.assetToEdit.last_dividend_per_share ?? null;
        lastDividendDate.value = props.assetToEdit.last_dividend_date ?? null;
    }
});

// Auto-detecta a classe do ativo quando o usuário digita o ticker (ex: MXRF11 / BTLG11 -> FII, BTC/USDT -> CRIPTO)
watch(ticker, (newVal) => {
    const clean = (newVal || '').trim().toUpperCase();
    if (!clean) return;
    if (['BTC', 'ETH', 'SOL', 'USDT', 'USDC', 'BNB', 'XRP', 'ADA', 'DOGE'].includes(clean)) {
        assetClass.value = 'CRIPTO';
    } else if (['BOVA11', 'IVVB11', 'SMAL11', 'HASH11', 'WRLD11', 'GOLD11'].includes(clean)) {
        assetClass.value = 'ETF';
    } else if (/^[A-Z]{4}11$/.test(clean)) {
        assetClass.value = 'FII';
    } else if (/^[A-Z]{4}(?:34|35|39)$/.test(clean)) {
        assetClass.value = 'BDR';
    } else if (/^[A-Z]{4}[3456]$/.test(clean)) {
        assetClass.value = 'ACAO';
    }
});

const goToStep = (target: number) => {
    if (target < 0 || target >= TOTAL_STEPS) return;
    slideDirection.value = target > currentStep.value ? 'next' : 'prev';
    currentStep.value = target;
};

const nextStep = async () => {
    if (currentStep.value === 1) {
        if (!ticker.value.trim()) {
            showAlert('Escolha ou digite o código do ativo (ex: MXRF11, BTLG11, USDT).', 'warning');
            return;
        }
        // Se ainda não buscou cotação ao vivo, tenta buscar automaticamente ao avançar do slide 2 para o 3
        if (currentPrice.value <= 0) {
            await handleLookupQuote(true);
        }
    }
    if (currentStep.value < TOTAL_STEPS - 1) {
        slideDirection.value = 'next';
        currentStep.value++;
    } else {
        await handleSave();
    }
};

const prevStep = () => {
    if (currentStep.value > 0) {
        slideDirection.value = 'prev';
        currentStep.value--;
    }
};

// Swipe lateral no celular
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

const onQuantityOrPriceInput = () => {
    if (quantity.value > 0 && currentPrice.value > 0) {
        totalPositionBrl.value = Math.round(quantity.value * currentPrice.value * 100) / 100;
    }
};

const onTotalPositionInput = () => {
    if (quantity.value > 0 && totalPositionBrl.value >= 0) {
        currentPrice.value = Math.round((totalPositionBrl.value / quantity.value) * 10000) / 10000;
    }
};

const pickQuickTicker = async (code: string) => {
    ticker.value = code;
    await handleLookupQuote(true);
};

const handleLookupQuote = async (silentOnFail = false) => {
    if (!ticker.value.trim()) {
        if (!silentOnFail) showAlert('Digite o ticker primeiro (ex: BTLG11, MXRF11 ou USDT).', 'warning');
        return;
    }
    isSearchingQuote.value = true;
    try {
        const quote = await assetsStore.fetchLiveQuote(ticker.value, assetClass.value);
        if (quote && quote.price > 0) {
            if (quote.detectedClass) {
                assetClass.value = quote.detectedClass;
            }
            currentPrice.value = quote.price;
            if (quantity.value > 0) {
                totalPositionBrl.value = Math.round(quantity.value * quote.price * 100) / 100;
            }
            if (!averagePrice.value || averagePrice.value <= 0) {
                averagePrice.value = quote.price;
            }
            if (quote.name && !name.value.trim()) {
                name.value = quote.name;
            }
            if (quote.last_dividend_per_share) {
                lastDividendPerShare.value = quote.last_dividend_per_share;
                lastDividendDate.value = quote.last_dividend_date || null;
            }
            showAlert(`Cotação ao vivo de ${ticker.value.toUpperCase()}: R$ ${quote.price.toFixed(2).replace('.', ',')}`, 'success');
        } else if (!silentOnFail) {
            showAlert('Não foi possível buscar a cotação automática agora. Você pode informar o valor manualmente.', 'warning');
        }
    } finally {
        isSearchingQuote.value = false;
    }
};

const previewPnlBrl = computed(() => {
    const pos = totalPositionBrl.value > 0
        ? totalPositionBrl.value
        : Number(quantity.value || 0) * Number(currentPrice.value || 0);
    const cost = Number(quantity.value || 0) * Number(averagePrice.value || 0);
    if (pos <= 0 || cost <= 0) return 0;
    return Math.round((pos - cost) * 100) / 100;
});

const previewPnlPct = computed(() => {
    const cost = Number(quantity.value || 0) * Number(averagePrice.value || 0);
    if (cost <= 0) return 0;
    return Math.round((previewPnlBrl.value / cost) * 10000) / 100;
});

const formatCurrency = (val: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

const handleSave = async () => {
    if (!ticker.value.trim()) {
        showAlert('Informe o Ticker do ativo.', 'warning');
        goToStep(1);
        return;
    }
    if (quantity.value <= 0) {
        showAlert('Informe uma quantidade maior que zero.', 'warning');
        goToStep(2);
        return;
    }

    isSaving.value = true;
    try {
        const resolvedCurrentPrice = (totalPositionBrl.value > 0 && quantity.value > 0)
            ? (totalPositionBrl.value / Number(quantity.value))
            : (Number(currentPrice.value) || Number(averagePrice.value) || 0);

        const payload = {
            ticker: ticker.value.trim().toUpperCase(),
            name: name.value.trim() || null,
            asset_class: assetClass.value,
            broker: broker.value,
            quantity: Number(quantity.value),
            average_price: Number(averagePrice.value) || resolvedCurrentPrice || 0,
            current_price: resolvedCurrentPrice,
            staking_apy: assetClass.value === 'CRIPTO' && stakingApy.value ? Number(stakingApy.value) : null,
            last_dividend_per_share: lastDividendPerShare.value,
            last_dividend_date: lastDividendDate.value,
            currency: 'BRL'
        };

        if (isEditing.value && props.assetToEdit) {
            await assetsStore.updateAsset(props.assetToEdit.id_asset, payload);
            showAlert(`${payload.ticker} atualizado na carteira!`, 'success');
        } else {
            await assetsStore.createAsset(payload);
            showAlert(`${payload.ticker} adicionado à carteira!`, 'success');
        }
        emit('close');
    } catch (err: any) {
        showAlert(err?.message || 'Erro ao salvar ativo na carteira.', 'error');
    } finally {
        isSaving.value = false;
    }
};
</script>

<template>
    <div class="story-overlay" @mousedown.self="$emit('close')">
        <div
            class="story-card"
            :style="{ '--story-accent': currentClassMeta.color }"
            @touchstart="onTouchStart"
            @touchend="onTouchEnd"
        >
            <div class="story-ambient-glow"></div>

            <!-- 1. BARRAS DE PROGRESSO ESTILO STORIES -->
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

            <!-- 2. CABEÇALHO DO STORY -->
            <div class="story-top-header">
                <div class="story-author">
                    <div class="story-ticker-avatar" :style="{ backgroundColor: `${currentClassMeta.color}22`, color: currentClassMeta.color }">
                        <PhCoins v-if="assetClass === 'CRIPTO'" size="18" weight="duotone" />
                        <PhBuildings v-else-if="assetClass === 'FII'" size="18" weight="duotone" />
                        <PhGlobeHemisphereWest v-else-if="assetClass === 'BDR' || assetClass === 'ETF'" size="18" weight="duotone" />
                        <PhTrendUp v-else size="18" weight="bold" />
                    </div>
                    <div class="story-author-meta">
                        <strong>{{ ticker ? ticker.toUpperCase() : currentClassMeta.label }}</strong>
                        <span>{{ broker }} • Etapa {{ currentStep + 1 }} de {{ TOTAL_STEPS }}</span>
                    </div>
                </div>

                <button type="button" class="story-close-btn" @click="$emit('close')" aria-label="Fechar">
                    <PhX size="20" weight="bold" />
                </button>
            </div>

            <!-- 3. PALCO CENTRAL DO CARROSSEL -->
            <div class="story-stage">
                <Transition :name="slideDirection === 'next' ? 'story-slide-next' : 'story-slide-prev'" mode="out-in">
                    <!-- SLIDE 1: QUAL É A CLASSE DO ATIVO? -->
                    <div v-if="currentStep === 0" key="step-0" class="story-slide">
                        <div class="slide-question">
                            <span class="slide-kicker">1. Classe do Ativo</span>
                            <h2>O que você quer adicionar?</h2>
                            <p>Escolha a categoria na sua carteira de Renda Variável</p>
                        </div>

                        <div class="classes-story-list">
                            <button
                                v-for="cls in ASSET_CLASSES"
                                :key="cls.value"
                                type="button"
                                class="class-story-tile"
                                :class="{ selected: assetClass === cls.value }"
                                @click="assetClass = cls.value"
                            >
                                <span class="cst-dot" :style="{ backgroundColor: cls.color }"></span>
                                <div class="cst-text">
                                    <strong>{{ cls.label }}</strong>
                                    <span>{{ cls.desc }} ({{ cls.hint }})</span>
                                </div>
                                <span v-if="assetClass === cls.value" class="cst-check">
                                    <PhCheck size="12" weight="bold" />
                                </span>
                            </button>
                        </div>
                    </div>

                    <!-- SLIDE 2: QUAL É O TICKER / CÓDIGO? -->
                    <div v-else-if="currentStep === 1" key="step-1" class="story-slide">
                        <div class="slide-question">
                            <span class="slide-kicker">2. Código & Cotação B3 / Binance</span>
                            <h2>Qual é o código do ativo?</h2>
                            <p>Digite o ticker ou toque num atalho para puxar a cotação ao vivo</p>
                        </div>

                        <div class="ticker-hero-row">
                            <input
                                v-model="ticker"
                                type="text"
                                :placeholder="currentClassMeta.hint"
                                class="ticker-hero-input"
                                @keyup.enter="handleLookupQuote(false)"
                            />
                            <button
                                type="button"
                                class="btn-story-quote"
                                :disabled="isSearchingQuote"
                                @click="handleLookupQuote(false)"
                            >
                                <PhMagnifyingGlass size="16" weight="bold" />
                                <span>{{ isSearchingQuote ? 'Buscando...' : 'Cotação Ao Vivo' }}</span>
                            </button>
                        </div>

                        <div class="popular-tickers-wrap">
                            <span class="pt-label">Populares em {{ currentClassMeta.label }}:</span>
                            <div class="pt-chips">
                                <button
                                    v-for="code in POPULAR_TICKERS_BY_CLASS[assetClass]"
                                    :key="code"
                                    type="button"
                                    class="pt-chip"
                                    :class="{ active: ticker.toUpperCase() === code }"
                                    @click="pickQuickTicker(code)"
                                >
                                    {{ code }}
                                </button>
                            </div>
                        </div>

                        <div v-if="currentPrice > 0" class="live-quote-found-pill">
                            <PhSparkle size="15" weight="fill" />
                            <span>
                                Cotação carregada: <strong>{{ formatCurrency(currentPrice) }}</strong>
                                <template v-if="name"> ({{ name }})</template>
                            </span>
                        </div>
                    </div>

                    <!-- SLIDE 3: QUANTIDADE & VALOR DA POSIÇÃO -->
                    <div v-else-if="currentStep === 2" key="step-2" class="story-slide">
                        <div class="slide-question">
                            <span class="slide-kicker">3. Sua Posição em {{ ticker ? ticker.toUpperCase() : 'Carteira' }}</span>
                            <h2>Quantas {{ assetClass === 'CRIPTO' ? 'unidades' : 'cotas/ações' }} você tem?</h2>
                            <p>Informe a quantidade e ajuste o saldo total ou preço médio se quiser</p>
                        </div>

                        <div class="story-grid-2">
                            <div class="story-field-box">
                                <label>Quantidade {{ assetClass === 'CRIPTO' ? '(aceita frações)' : '(cotas/ações)' }}</label>
                                <input
                                    v-model.number="quantity"
                                    type="number"
                                    min="0"
                                    :step="assetClass === 'CRIPTO' ? '0.00000001' : '1'"
                                    placeholder="Ex: 114"
                                    class="story-num-input highlight"
                                    @input="onQuantityOrPriceInput"
                                />
                            </div>

                            <div class="story-field-box">
                                <label>Preço Médio de Compra (R$)</label>
                                <input
                                    v-model.number="averagePrice"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="0,00"
                                    class="story-num-input"
                                />
                            </div>

                            <div class="story-field-box">
                                <label>Cotação Unitária Hoje (R$)</label>
                                <input
                                    v-model.number="currentPrice"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="0,00"
                                    class="story-num-input"
                                    @input="onQuantityOrPriceInput"
                                />
                            </div>

                            <div class="story-field-box">
                                <label>Saldo / Valor Total Hoje (R$)</label>
                                <input
                                    v-model.number="totalPositionBrl"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="Ex: 1031,70"
                                    class="story-num-input highlight"
                                    @input="onTotalPositionInput"
                                />
                            </div>
                        </div>

                        <div v-if="quantity > 0 && totalPositionBrl > 0" class="live-quote-found-pill" :class="{ negative: previewPnlBrl < 0 }">
                            <PhTrendUp size="15" weight="bold" />
                            <span>
                                Posição: <strong>{{ formatCurrency(totalPositionBrl) }}</strong>
                                <template v-if="averagePrice > 0">
                                    • Resultado: <strong>{{ previewPnlBrl >= 0 ? '+' : '' }}{{ formatCurrency(previewPnlBrl) }} ({{ previewPnlPct >= 0 ? '+' : '' }}{{ String(previewPnlPct).replace('.', ',') }}%)</strong>
                                </template>
                            </span>
                        </div>
                    </div>

                    <!-- SLIDE 4: CORRETORA / CUSTÓDIA -->
                    <div v-else key="step-3" class="story-slide">
                        <div class="slide-question">
                            <span class="slide-kicker">4. Custódia & Detalhes</span>
                            <h2>Em qual corretora está guardado?</h2>
                            <p>Selecione a corretora ou exchange onde você mantém {{ ticker.toUpperCase() }}</p>
                        </div>

                        <div class="brokers-story-grid">
                            <button
                                v-for="b in BROKERS"
                                :key="b"
                                type="button"
                                class="broker-tile"
                                :class="{ selected: broker === b }"
                                @click="broker = b"
                            >
                                <img
                                    v-if="getBankLogoUrl(b)"
                                    :src="getBankLogoUrl(b) ?? undefined"
                                    :alt="b"
                                    class="br-logo"
                                />
                                <span>{{ b }}</span>
                            </button>
                        </div>

                        <div v-if="assetClass === 'CRIPTO'" class="story-field-box">
                            <label>Rende Staking / Earn? (% APY ao ano — opcional)</label>
                            <input
                                v-model.number="stakingApy"
                                type="number"
                                min="0"
                                step="0.1"
                                placeholder="Ex: 6.5 (ou 0 se for apenas Hold)"
                                class="story-num-input"
                            />
                        </div>
                    </div>
                </Transition>
            </div>

            <!-- 4. RODAPÉ DE NAVEGAÇÃO -->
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
                    :disabled="isSaving"
                    @click="handleSave"
                >
                    <PhTrendUp size="16" weight="bold" />
                    <span>{{ isSaving ? 'Salvando...' : (isEditing ? 'Salvar' : 'Concluir') }}</span>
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
    --story-accent: #10B981;
    position: relative;
    overflow: hidden;
    background: var(--bg-card);
    border: 1px solid color-mix(in srgb, var(--story-accent) 40%, var(--border-color));
    border-radius: 24px;
    width: 100%;
    max-width: 480px;
    min-height: 530px;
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
    background: radial-gradient(circle, color-mix(in srgb, var(--story-accent) 26%, transparent) 0%, transparent 72%);
    pointer-events: none;
    transition: background 0.35s ease;
}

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
}

.story-bar-fill {
    display: block;
    height: 100%;
    width: 0%;
    border-radius: 99px;
    background: var(--story-accent);
    transition: width 0.3s ease;
}

.story-bar-segment.is-done .story-bar-fill,
.story-bar-segment.is-active .story-bar-fill {
    width: 100%;
}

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

.story-ticker-avatar {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 800;
}

.story-author-meta {
    display: flex;
    flex-direction: column;
}

.story-author-meta strong {
    font-size: 0.88rem;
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
}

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
    gap: 1rem;
}

.slide-question {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
}

.slide-kicker {
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--story-accent);
}

.slide-question h2 {
    margin: 0;
    font-size: 1.32rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-primary);
}

.slide-question p {
    margin: 0;
    font-size: 0.8rem;
    color: var(--text-secondary);
}

/* SLIDE 1: CLASSES */
.classes-story-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
}

.class-story-tile {
    position: relative;
    background: var(--bg-elevated);
    border: 1.5px solid var(--border-color);
    border-radius: 13px;
    padding: 0.75rem 0.95rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    text-align: left;
    cursor: pointer;
    font-family: inherit;
    transition: all 0.15s ease;
}

.class-story-tile.selected {
    border-color: var(--story-accent);
    background: color-mix(in srgb, var(--story-accent) 12%, var(--bg-elevated));
}

.cst-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
}

.cst-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
}

.cst-text strong {
    font-size: 0.85rem;
    color: var(--text-primary);
}

.cst-text span {
    font-size: 0.72rem;
    color: var(--text-secondary);
}

.cst-check {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--story-accent);
    color: #052E16;
    display: flex;
    align-items: center;
    justify-content: center;
}

/* SLIDE 2: TICKER + COTAÇÃO AO VIVO */
.ticker-hero-row {
    display: flex;
    gap: 0.55rem;
}

.ticker-hero-input {
    flex: 1;
    min-width: 0;
    padding: 0.8rem 1rem;
    font-size: 1.25rem;
    font-weight: 800;
    text-transform: uppercase;
    border-radius: 13px;
    border: 1.5px solid var(--border-color);
    background: var(--bg-elevated);
    color: var(--text-primary);
}

.btn-story-quote {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--primary-color);
    color: white;
    border: none;
    border-radius: 13px;
    padding: 0 1rem;
    font-family: inherit;
    font-size: 0.8rem;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
}

.popular-tickers-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
}

.pt-label {
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--text-secondary);
}

.pt-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
}

.pt-chip {
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
    color: var(--text-primary);
    padding: 5px 11px;
    border-radius: 99px;
    font-size: 0.75rem;
    font-weight: 700;
    cursor: pointer;
    font-family: inherit;
    transition: all 0.15s;
}

.pt-chip:hover,
.pt-chip.active {
    border-color: var(--story-accent);
    background: color-mix(in srgb, var(--story-accent) 16%, var(--bg-elevated));
}

.live-quote-found-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--success-bg);
    color: var(--success-text);
    border: 1px solid rgba(16, 185, 129, 0.3);
    padding: 0.55rem 0.9rem;
    border-radius: 12px;
    font-size: 0.78rem;
}

.live-quote-found-pill.negative {
    background: var(--danger-bg);
    color: var(--danger-color);
    border-color: rgba(239, 68, 68, 0.3);
}

/* SLIDE 3: QUANTIDADE & SALDO */
.story-grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
}

.story-field-box {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
}

.story-field-box label {
    font-size: 0.74rem;
    font-weight: 600;
    color: var(--text-secondary);
}

.story-num-input {
    width: 100%;
    padding: 0.7rem 0.85rem;
    border-radius: 12px;
    border: 1px solid var(--border-color);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font-size: 1rem;
    font-weight: 700;
    font-feature-settings: "tnum";
}

.story-num-input.highlight {
    border-color: var(--story-accent);
}

/* SLIDE 4: CORRETORAS */
.brokers-story-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    max-height: 240px;
    overflow-y: auto;
}

.broker-tile {
    background: var(--bg-elevated);
    border: 1.5px solid var(--border-color);
    border-radius: 12px;
    padding: 0.65rem 0.75rem;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    cursor: pointer;
    font-family: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-primary);
    text-align: left;
}

.broker-tile.selected {
    border-color: var(--story-accent);
    background: color-mix(in srgb, var(--story-accent) 14%, var(--bg-elevated));
}

.br-logo {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    object-fit: contain;
    background: white;
    padding: 2px;
    flex-shrink: 0;
}

/* FOOTER */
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
    background: var(--story-accent);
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
}

.story-nav-btn.prev {
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
    color: var(--text-secondary);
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

@media (max-width: 520px) {
    .story-grid-2,
    .brokers-story-grid {
        grid-template-columns: 1fr;
    }
}
</style>
