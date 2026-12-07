<script setup lang="ts">
    import { ref, computed, onMounted, watch } from 'vue';
    import { useRouter } from 'vue-router';
    import {
        PhHeart, PhCopy, PhCheck, PhLink, PhLinkBreak, PhArrowsLeftRight,
        PhScales, PhSparkle, PhArrowRight, PhUser, PhWarning
    } from '@phosphor-icons/vue';
    import { storeToRefs } from 'pinia';
    import { supabase } from '../services/supabase';
    import { useProfileStore } from '../stores/useProfileStore';
    import { useCoupleStore, type CoupleSplitMethod } from '../stores/useCoupleStore';
    import { useFilterStore } from '../stores/useFilterStore';
    import { useAlertStore } from '../stores/useAlertStore';
    import ConfirmModal from '../components/ConfirmModal.vue';

    interface CoupleExpenseItem {
        id: number;
        title: string;
        value: number;
        date: string;
        category: string;
        paidByMe: boolean;
        fromPersonal: boolean;
    }

    const router = useRouter();
    const profileStore = useProfileStore();
    const coupleStore = useCoupleStore();
    const filterStore = useFilterStore();
    const { showAlert } = useAlertStore();

    const { userName, userId } = storeToRefs(profileStore);
    const {
        couple,
        hasActiveCouple,
        hasPendingInvite,
        isCoupleMode,
        activeCoupleId,
        partnerDisplayName,
        partnerFirstName,
        migrationMissing
    } = storeToRefs(coupleStore);
    const { selectedMonth, selectedYear } = storeToRefs(filterStore);

    const inviteInput = ref('');
    const actionLoading = ref(false);
    const copiedCode = ref(false);
    const isConfirmingLeave = ref(false);

    const loadingSummary = ref(false);
    const monthExpenses = ref<CoupleExpenseItem[]>([]);
    const myMonthIncome = ref(0);
    const partnerMonthIncome = ref(0);

    const firstUserName = computed(() => {
        const n = (userName.value || 'Você').trim();
        return n.split(' ')[0] || 'Você';
    });

    const splitMethod = computed<CoupleSplitMethod>(() => couple.value?.split_method || 'equal');

    const formatCurrency = (val: number) =>
        new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

    const formatBrDate = (iso: string) => {
        const clean = String(iso || '').slice(0, 10);
        const parts = clean.split('-');
        return parts.length === 3 ? `${parts[2]}/${parts[1]}` : clean;
    };

    const loadCoupleMonthSummary = async () => {
        if (!hasActiveCouple.value || !activeCoupleId.value) {
            monthExpenses.value = [];
            myMonthIncome.value = 0;
            partnerMonthIncome.value = 0;
            return;
        }
        loadingSummary.value = true;
        try {
            const startDate = new Date(selectedYear.value, selectedMonth.value, 1).toISOString().split('T')[0];
            const endDate = new Date(selectedYear.value, selectedMonth.value + 1, 0).toISOString().split('T')[0];

            const [{ data: instRows }, { data: incRows }] = await Promise.all([
                supabase
                    .from('fin_installment')
                    .select('idInstallment, value, dueDate, installmentNumber, fin_purchase!inner(title, user_id, couple_id, include_in_personal, total_installments, fin_category(description))')
                    .eq('fin_purchase.couple_id', activeCoupleId.value)
                    .gte('dueDate', startDate)
                    .lte('dueDate', endDate)
                    .order('dueDate', { ascending: false }),
                supabase
                    .from('fin_income')
                    .select('value, user_id')
                    .eq('couple_id', activeCoupleId.value)
                    .gte('date', startDate)
                    .lte('date', endDate)
            ]);

            monthExpenses.value = ((instRows || []) as any[]).map((r) => {
                const p = r.fin_purchase || {};
                const multi = Number(p.total_installments || 1) > 1 ? ` (${r.installmentNumber}/${p.total_installments}x)` : '';
                return {
                    id: r.idInstallment,
                    title: `${p.title || 'Despesa'}${multi}`,
                    value: Number(r.value || 0),
                    date: r.dueDate,
                    category: p.fin_category?.description || 'Sem categoria',
                    paidByMe: p.user_id === userId.value,
                    fromPersonal: p.include_in_personal !== false
                };
            });

            let mine = 0;
            let theirs = 0;
            for (const row of (incRows || []) as any[]) {
                const v = Number(row.value || 0);
                if (row.user_id === userId.value) mine += v;
                else theirs += v;
            }
            myMonthIncome.value = Math.round(mine * 100) / 100;
            partnerMonthIncome.value = Math.round(theirs * 100) / 100;
        } catch (err) {
            console.warn('[CoupleMode] Erro ao carregar resumo do casal:', err);
        } finally {
            loadingSummary.value = false;
        }
    };

    const totalSharedExpenses = computed(() =>
        monthExpenses.value.reduce((acc, e) => acc + e.value, 0)
    );

    const totalPaidByMe = computed(() =>
        monthExpenses.value.filter(e => e.paidByMe).reduce((acc, e) => acc + e.value, 0)
    );

    const totalPaidByPartner = computed(() =>
        monthExpenses.value.filter(e => !e.paidByMe).reduce((acc, e) => acc + e.value, 0)
    );

    const myShareRatio = computed(() => {
        if (splitMethod.value === 'equal') return 0.5;
        const sumInc = myMonthIncome.value + partnerMonthIncome.value;
        if (sumInc <= 0) return 0.5;
        return myMonthIncome.value / sumInc;
    });

    const myFairQuota = computed(() => totalSharedExpenses.value * myShareRatio.value);
    const settlementDiff = computed(() => Math.round((totalPaidByMe.value - myFairQuota.value) * 100) / 100);

    const handleGenerateInvite = async () => {
        actionLoading.value = true;
        try {
            await coupleStore.generateInviteCode();
            showAlert('Código de convite gerado! Envie para o seu parceiro(a).', 'success');
        } catch (err: any) {
            showAlert(err?.message || 'Não foi possível gerar o código agora.', 'error');
        } finally {
            actionLoading.value = false;
        }
    };

    const handleCopyCode = async () => {
        if (!couple.value?.invite_code) return;
        try {
            await navigator.clipboard.writeText(couple.value.invite_code);
            copiedCode.value = true;
            showAlert('Código copiado!', 'success');
            setTimeout(() => { copiedCode.value = false; }, 2000);
        } catch {
            showAlert('Copie o código manualmente.', 'warning');
        }
    };

    const handleAcceptInvite = async () => {
        if (!inviteInput.value.trim()) {
            showAlert('Digite o código de convite recebido.', 'warning');
            return;
        }
        actionLoading.value = true;
        try {
            await coupleStore.acceptInviteCode(inviteInput.value);
            inviteInput.value = '';
            showAlert('Contas vinculadas! Agora vocês têm um ambiente isolado de Casal.', 'success');
            await loadCoupleMonthSummary();
        } catch (err: any) {
            showAlert(err?.message || 'Código inválido ou expirado.', 'error');
        } finally {
            actionLoading.value = false;
        }
    };

    const handleChangeSplit = async (method: CoupleSplitMethod) => {
        try {
            await coupleStore.updateSplitMethod(method);
            showAlert('Método de divisão atualizado!', 'success');
        } catch (err: any) {
            showAlert(err?.message || 'Erro ao atualizar divisão.', 'error');
        }
    };

    const handleEnterCoupleWorkspace = () => {
        coupleStore.setWorkspace('couple');
        router.push('/');
    };

    const handleReturnPersonalWorkspace = () => {
        coupleStore.setWorkspace('personal');
        router.push('/');
    };

    const handleConfirmLeave = async () => {
        isConfirmingLeave.value = false;
        actionLoading.value = true;
        try {
            await coupleStore.leaveCouple();
            monthExpenses.value = [];
            showAlert('Vínculo de casal encerrado.', 'info');
        } catch (err: any) {
            showAlert(err?.message || 'Não foi possível desvincular agora.', 'error');
        } finally {
            actionLoading.value = false;
        }
    };

    onMounted(async () => {
        await coupleStore.fetchCoupleState();
        await loadCoupleMonthSummary();
    });

    watch([selectedMonth, selectedYear, activeCoupleId], () => {
        loadCoupleMonthSummary();
    });
</script>

<template>
    <div class="couple-page">
        <header class="couple-header">
            <div class="ch-title">
                <div class="ch-icon">
                    <PhHeart size="22" weight="fill" />
                </div>
                <div>
                    <h1>Modo Casal</h1>
                    <p>Ambiente financeiro 100% isolado para dois, com compartilhamento seletivo de gastos pessoais.</p>
                </div>
            </div>

            <div v-if="hasActiveCouple" class="ch-actions">
                <button
                    v-if="!isCoupleMode"
                    type="button"
                    class="btn-couple-primary"
                    @click="handleEnterCoupleWorkspace"
                >
                    <PhHeart size="16" weight="fill" />
                    <span>Entrar no Ambiente Casal</span>
                    <PhArrowRight size="15" weight="bold" />
                </button>
                <button
                    v-else
                    type="button"
                    class="btn-couple-outline"
                    @click="handleReturnPersonalWorkspace"
                >
                    <PhUser size="16" weight="bold" />
                    <span>Voltar para Pessoal</span>
                </button>
            </div>
        </header>

        <!-- Alerta se a migration SQL ainda não foi aplicada no Supabase -->
        <div v-if="migrationMissing" class="migration-banner">
            <PhWarning size="20" weight="fill" />
            <div>
                <strong>Falta rodar a migration SQL do Modo Casal no Supabase.</strong>
                <span>Execute o arquivo <code>supabase/migrations/20261207_couple_workspace.sql</code> no SQL Editor e recarregue a página.</span>
            </div>
        </div>

        <!-- ESTADO 1: NÃO VINCULADO -->
        <section v-else-if="!hasActiveCouple" class="onboarding-grid">
            <div class="couple-card">
                <div class="card-badge">Opção 1 • Convidar</div>
                <h2>Gerar código de convite</h2>
                <p class="card-desc">
                    Gere um código exclusivo e envie no WhatsApp para quem vai dividir o ambiente Casal com você.
                </p>

                <div v-if="hasPendingInvite && couple?.invite_code" class="code-box">
                    <span class="code-label">Seu código ativo</span>
                    <div class="code-row">
                        <strong class="invite-code">{{ couple.invite_code }}</strong>
                        <button type="button" class="btn-copy" @click="handleCopyCode">
                            <PhCheck v-if="copiedCode" size="16" weight="bold" />
                            <PhCopy v-else size="16" />
                            <span>{{ copiedCode ? 'Copiado' : 'Copiar' }}</span>
                        </button>
                    </div>
                    <p class="code-hint">Aguardando seu parceiro(a) colar este código na conta dele(a)...</p>
                    <button type="button" class="btn-link-danger" :disabled="actionLoading" @click="isConfirmingLeave = true">
                        Cancelar convite
                    </button>
                </div>

                <button
                    v-else
                    type="button"
                    class="btn-couple-primary full"
                    :disabled="actionLoading"
                    @click="handleGenerateInvite"
                >
                    <PhSparkle size="16" weight="fill" />
                    <span>{{ actionLoading ? 'Gerando...' : 'Gerar código de convite' }}</span>
                </button>
            </div>

            <div class="couple-card">
                <div class="card-badge alt">Opção 2 • Aceitar</div>
                <h2>Tenho um código de convite</h2>
                <p class="card-desc">
                    Recebeu um código no formato <strong>SM-XXXX</strong>? Cole abaixo para conectar as duas contas.
                </p>

                <form class="accept-form" @submit.prevent="handleAcceptInvite">
                    <input
                        v-model="inviteInput"
                        type="text"
                        class="code-input"
                        placeholder="Ex: SM-4829"
                        maxlength="12"
                        autocomplete="off"
                    />
                    <button type="submit" class="btn-couple-primary full" :disabled="actionLoading || !inviteInput.trim()">
                        <PhLink size="16" weight="bold" />
                        <span>{{ actionLoading ? 'Vinculando...' : 'Vincular contas' }}</span>
                    </button>
                </form>

                <div class="privacy-note">
                    Seus lançamentos pessoais continuam 100% privados — só entram no Casal os itens criados dentro do ambiente Casal ou os pessoais que você marcar manualmente.
                </div>
            </div>
        </section>

        <!-- ESTADO 2: CASAL CONECTADO -->
        <template v-else>
            <section class="connected-banner">
                <div class="cb-left">
                    <span class="cb-status-dot"></span>
                    <div>
                        <strong>Casal conectado: {{ firstUserName }} &amp; {{ partnerDisplayName }}</strong>
                        <span>Use o seletor <b>Pessoal | Casal</b> na barra lateral para alternar todas as telas do Somma.</span>
                    </div>
                </div>

                <div class="cb-right">
                    <div class="split-toggle" role="group" aria-label="Método de divisão">
                        <button
                            type="button"
                            class="split-btn"
                            :class="{ active: splitMethod === 'equal' }"
                            @click="handleChangeSplit('equal')"
                        >
                            <PhScales size="14" /> 50 / 50
                        </button>
                        <button
                            type="button"
                            class="split-btn"
                            :class="{ active: splitMethod === 'proportional' }"
                            @click="handleChangeSplit('proportional')"
                        >
                            Proporcional
                        </button>
                    </div>

                    <button type="button" class="btn-unlink" @click="isConfirmingLeave = true" title="Desvincular casal">
                        <PhLinkBreak size="15" />
                        <span>Desvincular</span>
                    </button>
                </div>
            </section>

            <!-- KPIs do Acerto do Mês -->
            <section class="couple-kpis">
                <div class="kpi-box">
                    <span class="kpi-label">Total do Casal no Mês</span>
                    <strong class="kpi-value">{{ formatCurrency(totalSharedExpenses) }}</strong>
                    <span class="kpi-sub">{{ monthExpenses.length }} lançamento(s) compartilhado(s)</span>
                </div>

                <div class="kpi-box">
                    <span class="kpi-label">Pago por {{ firstUserName }}</span>
                    <strong class="kpi-value">{{ formatCurrency(totalPaidByMe) }}</strong>
                    <span class="kpi-sub">Parte justa: {{ formatCurrency(myFairQuota) }} ({{ Math.round(myShareRatio * 100) }}%)</span>
                </div>

                <div class="kpi-box">
                    <span class="kpi-label">Pago por {{ partnerFirstName }}</span>
                    <strong class="kpi-value">{{ formatCurrency(totalPaidByPartner) }}</strong>
                    <span class="kpi-sub">Parte justa: {{ formatCurrency(totalSharedExpenses - myFairQuota) }} ({{ Math.round((1 - myShareRatio) * 100) }}%)</span>
                </div>

                <div class="kpi-box highlight">
                    <span class="kpi-label"><PhArrowsLeftRight size="13" /> Acerto do Mês</span>
                    <strong class="kpi-value">
                        {{ Math.abs(settlementDiff) < 0.01 ? 'Tudo zerado!' : formatCurrency(Math.abs(settlementDiff)) }}
                    </strong>
                    <span class="kpi-sub">
                        <template v-if="Math.abs(settlementDiff) < 0.01">Ninguém deve nada neste mês.</template>
                        <template v-else-if="settlementDiff > 0">{{ partnerFirstName }} transfere para {{ firstUserName }}</template>
                        <template v-else>{{ firstUserName }} transfere para {{ partnerFirstName }}</template>
                    </span>
                </div>
            </section>

            <!-- Lista de despesas do Casal no mês -->
            <section class="couple-list-card">
                <div class="clc-header">
                    <h3>Lançamentos do Casal neste mês</h3>
                    <span class="clc-hint">Inclui despesas criadas no ambiente Casal e despesas pessoais marcadas como Casal</span>
                </div>

                <div v-if="loadingSummary" class="clc-empty">Carregando lançamentos do casal...</div>
                <div v-else-if="monthExpenses.length === 0" class="clc-empty">
                    Nenhum lançamento compartilhado neste mês ainda. Entre no <strong>Ambiente Casal</strong> ou marque uma compra pessoal como <strong>Casal</strong>.
                </div>
                <div v-else class="clc-rows">
                    <div v-for="exp in monthExpenses" :key="exp.id" class="clc-row">
                        <div class="clc-info">
                            <strong>{{ exp.title }}</strong>
                            <div class="clc-meta">
                                <span class="clc-pill">{{ exp.category }}</span>
                                <span class="clc-pill payer">{{ exp.paidByMe ? firstUserName : partnerFirstName }}</span>
                                <span v-if="exp.fromPersonal" class="clc-pill origin">Do pessoal</span>
                                <span class="clc-date">{{ formatBrDate(exp.date) }}</span>
                            </div>
                        </div>
                        <strong class="clc-val">{{ formatCurrency(exp.value) }}</strong>
                    </div>
                </div>
            </section>
        </template>

        <ConfirmModal
            :isOpen="isConfirmingLeave"
            :title="hasActiveCouple ? 'Desvincular casal?' : 'Cancelar convite?'"
            :message="hasActiveCouple
                ? 'Vocês deixarão de compartilhar o ambiente de Casal. Os registros existentes não serão apagados, mas ficarão apenas com quem os criou.'
                : 'O código de convite atual será invalidado.'"
            @confirm="handleConfirmLeave"
            @cancel="isConfirmingLeave = false"
        />
    </div>
</template>

<style scoped>
    .couple-page {
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
    }

    .couple-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
    }

    .ch-title {
        display: flex;
        align-items: center;
        gap: 0.9rem;
    }

    .ch-icon {
        width: 44px;
        height: 44px;
        border-radius: 13px;
        background: linear-gradient(135deg, rgba(236, 72, 153, 0.22), rgba(244, 63, 94, 0.16));
        border: 1px solid rgba(236, 72, 153, 0.35);
        color: #F472B6;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .ch-title h1 {
        margin: 0;
        font-size: 1.45rem;
        color: var(--text-primary);
    }

    .ch-title p {
        margin: 2px 0 0;
        font-size: 0.86rem;
        color: var(--text-secondary);
    }

    .migration-banner {
        display: flex;
        align-items: flex-start;
        gap: 0.75rem;
        padding: 1rem 1.15rem;
        border-radius: 14px;
        background: rgba(245, 158, 11, 0.12);
        border: 1px solid rgba(245, 158, 11, 0.35);
        color: #F59E0B;
        font-size: 0.86rem;
    }

    .migration-banner div {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }

    .migration-banner span {
        color: var(--text-secondary);
    }

    .onboarding-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 1.15rem;
    }

    .couple-card {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        padding: 1.5rem;
        display: flex;
        flex-direction: column;
        gap: 0.9rem;
    }

    .card-badge {
        align-self: flex-start;
        padding: 3px 10px;
        border-radius: 99px;
        font-size: 0.72rem;
        font-weight: 700;
        background: rgba(236, 72, 153, 0.14);
        color: #F472B6;
    }

    .card-badge.alt {
        background: rgba(99, 102, 241, 0.14);
        color: var(--primary-color);
    }

    .couple-card h2 {
        margin: 0;
        font-size: 1.15rem;
        color: var(--text-primary);
    }

    .card-desc {
        margin: 0;
        font-size: 0.86rem;
        color: var(--text-secondary);
        line-height: 1.45;
    }

    .code-box {
        background: var(--bg-elevated);
        border: 1px dashed rgba(236, 72, 153, 0.45);
        border-radius: 13px;
        padding: 1rem;
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
    }

    .code-label {
        font-size: 0.72rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-muted);
    }

    .code-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
    }

    .invite-code {
        font-size: 1.6rem;
        letter-spacing: 0.12em;
        color: #F472B6;
        font-feature-settings: "tnum";
    }

    .btn-copy {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 0.5rem 0.85rem;
        border-radius: 9px;
        border: 1px solid var(--border-color);
        background: var(--bg-card);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 0.8rem;
        font-weight: 600;
        cursor: pointer;
    }

    .code-hint {
        margin: 0;
        font-size: 0.78rem;
        color: var(--text-secondary);
    }

    .btn-link-danger {
        align-self: flex-start;
        background: transparent;
        border: none;
        padding: 0;
        color: var(--danger-color);
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 600;
        cursor: pointer;
    }

    .accept-form {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .code-input {
        padding: 0.78rem 1rem;
        border-radius: 11px;
        border: 1px solid var(--border-color);
        background: var(--bg-elevated);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 1rem;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }

    .code-input:focus {
        outline: none;
        border-color: #EC4899;
    }

    .privacy-note {
        font-size: 0.78rem;
        color: var(--text-muted);
        line-height: 1.45;
        padding-top: 0.4rem;
        border-top: 1px solid var(--border-color);
    }

    .btn-couple-primary {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        padding: 0.72rem 1.15rem;
        border-radius: 11px;
        border: none;
        background: linear-gradient(135deg, #EC4899, #F43F5E);
        color: #FFFFFF;
        font-family: inherit;
        font-size: 0.86rem;
        font-weight: 700;
        cursor: pointer;
        transition: opacity 0.15s ease, transform 0.12s ease;
    }

    .btn-couple-primary:hover:not(:disabled) {
        opacity: 0.94;
        transform: translateY(-1px);
    }

    .btn-couple-primary:disabled {
        opacity: 0.55;
        cursor: not-allowed;
    }

    .btn-couple-primary.full {
        width: 100%;
    }

    .btn-couple-outline {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 0.68rem 1.05rem;
        border-radius: 11px;
        border: 1px solid var(--border-color);
        background: var(--bg-card);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 0.84rem;
        font-weight: 600;
        cursor: pointer;
    }

    .connected-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
        padding: 1rem 1.25rem;
        border-radius: 15px;
        background: var(--bg-card);
        border: 1px solid rgba(236, 72, 153, 0.3);
    }

    .cb-left {
        display: flex;
        align-items: center;
        gap: 0.75rem;
    }

    .cb-status-dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: #10B981;
        box-shadow: 0 0 10px rgba(16, 185, 129, 0.7);
        flex-shrink: 0;
    }

    .cb-left div {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .cb-left strong {
        color: var(--text-primary);
        font-size: 0.94rem;
    }

    .cb-left span {
        color: var(--text-secondary);
        font-size: 0.8rem;
    }

    .cb-right {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        flex-wrap: wrap;
    }

    .split-toggle {
        display: inline-flex;
        padding: 3px;
        border-radius: 10px;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        gap: 3px;
    }

    .split-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 0.38rem 0.7rem;
        border-radius: 7px;
        border: none;
        background: transparent;
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.76rem;
        font-weight: 600;
        cursor: pointer;
    }

    .split-btn.active {
        background: var(--bg-card);
        color: var(--text-primary);
    }

    .btn-unlink {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 0.46rem 0.78rem;
        border-radius: 9px;
        border: 1px solid rgba(239, 68, 68, 0.3);
        background: rgba(239, 68, 68, 0.08);
        color: var(--danger-color);
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 600;
        cursor: pointer;
    }

    .couple-kpis {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 0.9rem;
    }

    .kpi-box {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 14px;
        padding: 1.05rem 1.15rem;
        display: flex;
        flex-direction: column;
        gap: 4px;
    }

    .kpi-box.highlight {
        border-color: rgba(236, 72, 153, 0.35);
        background: linear-gradient(135deg, rgba(236, 72, 153, 0.08), var(--bg-card));
    }

    .kpi-label {
        font-size: 0.74rem;
        font-weight: 600;
        color: var(--text-secondary);
        display: inline-flex;
        align-items: center;
        gap: 4px;
    }

    .kpi-value {
        font-size: 1.25rem;
        font-weight: 800;
        color: var(--text-primary);
        font-feature-settings: "tnum";
    }

    .kpi-sub {
        font-size: 0.74rem;
        color: var(--text-muted);
    }

    .couple-list-card {
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        padding: 1.25rem;
        display: flex;
        flex-direction: column;
        gap: 0.9rem;
    }

    .clc-header h3 {
        margin: 0;
        font-size: 1rem;
        color: var(--text-primary);
    }

    .clc-hint {
        font-size: 0.78rem;
        color: var(--text-muted);
    }

    .clc-empty {
        padding: 2rem 1rem;
        text-align: center;
        color: var(--text-secondary);
        font-size: 0.86rem;
    }

    .clc-rows {
        display: flex;
        flex-direction: column;
    }

    .clc-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        padding: 0.78rem 0;
        border-bottom: 1px solid var(--border-color);
    }

    .clc-row:last-child {
        border-bottom: none;
    }

    .clc-info {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }

    .clc-info strong {
        font-size: 0.9rem;
        color: var(--text-primary);
    }

    .clc-meta {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
    }

    .clc-pill {
        font-size: 0.7rem;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 99px;
        background: var(--bg-elevated);
        color: var(--text-secondary);
    }

    .clc-pill.payer {
        background: rgba(99, 102, 241, 0.14);
        color: var(--primary-color);
    }

    .clc-pill.origin {
        background: rgba(236, 72, 153, 0.14);
        color: #F472B6;
    }

    .clc-date {
        font-size: 0.74rem;
        color: var(--text-muted);
    }

    .clc-val {
        font-size: 0.95rem;
        color: var(--text-primary);
        font-feature-settings: "tnum";
        white-space: nowrap;
    }

    @media (max-width: 960px) {
        .onboarding-grid {
            grid-template-columns: 1fr;
        }
        .couple-kpis {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }
    }

    @media (max-width: 540px) {
        .couple-kpis {
            grid-template-columns: 1fr;
        }
    }
</style>
