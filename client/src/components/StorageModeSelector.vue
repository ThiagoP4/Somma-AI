<script setup lang="ts">
    import { ref, onMounted } from 'vue';
    import { storeToRefs } from 'pinia';
    import {
        PhCloud, PhHardDrive, PhGoogleLogo, PhCheckCircle, PhWarningCircle,
        PhDownloadSimple, PhUploadSimple, PhShieldCheck, PhArrowsClockwise
    } from '@phosphor-icons/vue';
    import { useStorageStore, type StorageMode } from '../stores/useStorageStore';
    import { useAlertStore } from '../stores/useAlertStore';

    defineProps<{
        compact?: boolean;
        readonly?: boolean;
    }>();

    const storageStore = useStorageStore();
    const { showAlert } = useAlertStore();
    const {
        mode,
        lastBackupAt,
        localRecordCount,
        auditEntryCount,
        sqliteSizeKb,
        lastIntegrityOk,
        isExporting,
        isImporting,
        isSyncingDrive,
        gdriveConnected,
        gdriveCoupleFolderId,
        gdriveFolderUrl
    } = storeToRefs(storageStore);

    const fileInputRef = ref<HTMLInputElement | null>(null);
    const coupleFolderInput = ref(gdriveCoupleFolderId.value || '');

    const options: Array<{
        id: StorageMode;
        badge: string;
        title: string;
        subtitle: string;
        icon: any;
        accent: string;
        pros: string[];
        cons: string[];
    }> = [
        {
            id: 'cloud',
            badge: 'Mais prático',
            title: 'Somma Cloud',
            subtitle: 'Salvo na nuvem do Somma',
            icon: PhCloud,
            accent: '#6366F1',
            pros: [
                'Sincronização instantânea entre PC e celular',
                'Bot do WhatsApp e alertas automáticos de fatura',
                'Modo Casal em tempo real entre duas contas'
            ],
            cons: [
                'Seus dados ficam armazenados no servidor do Somma (protegidos por conta)'
            ]
        },
        {
            id: 'gdrive',
            badge: 'Privacidade + Sync',
            title: 'Seu Google Drive',
            subtitle: 'Salvo na sua própria conta Google',
            icon: PhGoogleLogo,
            accent: '#10B981',
            pros: [
                'Seus dados nunca passam pelo servidor do Somma',
                'Sincroniza entre PC e celular usando seu próprio Google Drive',
                'Histórico protegido contra perdas e alterações indevidas'
            ],
            cons: [
                'Sem bot do WhatsApp e sem alertas automáticos em segundo plano',
                'Modo Casal funciona por pasta compartilhada no Drive'
            ]
        },
        {
            id: 'local',
            badge: '100% Offline',
            title: 'Só neste Dispositivo',
            subtitle: 'Salvo apenas neste aparelho',
            icon: PhHardDrive,
            accent: '#F59E0B',
            pros: [
                'Máxima privacidade: nada sai do seu aparelho',
                'Funciona mesmo sem internet',
                'Você pode baixar uma cópia de segurança quando quiser'
            ],
            cons: [
                'Sem sincronização automática entre aparelhos',
                'Sem WhatsApp, alertas ou Modo Casal — faça backup periódico'
            ]
        }
    ];

    const handleExportSqlite = async () => {
        try {
            const res = await storageStore.exportSqliteBackup();
            showAlert(`Banco "${res.filename}" (${res.sizeKb} KB • ${res.totalRecords} registros) baixado com sucesso!`, 'success');
        } catch (err: any) {
            showAlert(err?.message || 'Não foi possível gerar o banco SQLite agora.', 'error');
        }
    };

    const triggerImport = () => {
        fileInputRef.value?.click();
    };

    const handleFileSelected = async (e: Event) => {
        const input = e.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) return;
        try {
            const res = await storageStore.importSqliteBackupFile(file);
            showAlert(
                `Banco SQLite restaurado (${res.totalRecords} registros • ${res.auditEntries} eventos no audit_log • ${res.chainValid ? 'integridade 100% válida' : 'atenção na cadeia'})!`,
                res.chainValid ? 'success' : 'warning'
            );
        } catch (err: any) {
            showAlert(err?.message || 'Arquivo SQLite inválido.', 'error');
        } finally {
            input.value = '';
        }
    };

    const handleVerifyIntegrity = async () => {
        try {
            const res = await storageStore.checkSqliteIntegrity();
            if (res.valid) {
                showAlert(`Integridade verificada! SQLite OK e cadeia SHA-256 íntegra (${res.totalEntries} registro(s) no audit_log).`, 'success');
            } else {
                showAlert(`Atenção: divergência detectada no audit_log (ID ${res.brokenAtId ?? 'desconhecido'}).`, 'error');
            }
        } catch (err: any) {
            showAlert(err?.message || 'Falha ao verificar integridade.', 'error');
        }
    };

    const handleConnectDrive = async () => {
        try {
            await storageStore.connectGoogleDrive();
            showAlert('Google Drive conectado com sucesso!', 'success');
        } catch (err: any) {
            showAlert(err?.message || 'Não foi possível conectar ao Google Drive.', 'error');
        }
    };

    const handleUploadDrive = async () => {
        storageStore.setGdriveCoupleFolderId(coupleFolderInput.value);
        try {
            const res = await storageStore.syncUploadToGoogleDrive();
            showAlert(`Banco "${res.filename}" (${res.sizeKb} KB) sincronizado no seu Google Drive!`, 'success');
        } catch (err: any) {
            showAlert(err?.message || 'Falha ao enviar para o Google Drive.', 'error');
        }
    };

    const handleDownloadDrive = async () => {
        storageStore.setGdriveCoupleFolderId(coupleFolderInput.value);
        try {
            const res = await storageStore.syncDownloadFromGoogleDrive();
            showAlert(`Banco baixado do Drive (${res.totalRecords} registros • integridade ${res.chainValid ? 'OK' : 'com alerta'})!`, res.chainValid ? 'success' : 'warning');
        } catch (err: any) {
            showAlert(err?.message || 'Falha ao baixar do Google Drive.', 'error');
        }
    };

    const formatDateTime = (iso: string | null) => {
        if (!iso) return 'Nenhum backup realizado ainda';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return 'Recente';
        return d.toLocaleString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    onMounted(() => {
        storageStore.refreshLocalStats();
    });
</script>

<template>
    <div class="storage-selector" :class="{ compact }">
        <!-- MODO COMPARATIVO (exibido no modal explicativo da tela de Login) -->
        <template v-if="readonly">
            <div class="modes-grid">
                <div
                    v-for="opt in options"
                    :key="opt.id"
                    class="mode-card"
                    :style="{ '--mode-accent': opt.accent }"
                >
                    <div class="mc-top">
                        <div class="mc-icon">
                            <component :is="opt.icon" size="20" weight="duotone" />
                        </div>
                        <span class="mc-badge">{{ opt.badge }}</span>
                    </div>

                    <div class="mc-title-block">
                        <h3>{{ opt.title }}</h3>
                        <p>{{ opt.subtitle }}</p>
                    </div>

                    <div class="mc-list pros">
                        <span class="list-heading">Vantagens</span>
                        <ul>
                            <li v-for="(pro, idx) in opt.pros" :key="idx">
                                <PhCheckCircle size="14" weight="fill" class="li-icon ok" />
                                <span>{{ pro }}</span>
                            </li>
                        </ul>
                    </div>

                    <div class="mc-list cons">
                        <span class="list-heading">Pontos de atenção</span>
                        <ul>
                            <li v-for="(con, idx) in opt.cons" :key="idx">
                                <PhWarningCircle size="14" weight="fill" class="li-icon warn" />
                                <span>{{ con }}</span>
                            </li>
                        </ul>
                    </div>
                </div>
            </div>
        </template>

        <!-- PAINEL DO AMBIENTE ATIVO (exibido dentro de Configurações — sem misturar modos!) -->
        <template v-else>
            <div class="active-env-banner" :class="`env-${mode}`">
                <div class="aeb-left">
                    <div class="aeb-icon">
                        <PhCloud v-if="mode === 'cloud'" size="20" weight="duotone" />
                        <PhGoogleLogo v-else-if="mode === 'gdrive'" size="20" weight="bold" />
                        <PhHardDrive v-else size="20" weight="duotone" />
                    </div>
                    <div>
                        <div class="aeb-title-row">
                            <strong>{{ storageStore.modeLabel }}</strong>
                            <span class="aeb-pill">Ambiente ativo</span>
                        </div>
                        <p v-if="mode === 'cloud'">
                            Sua conta está usando a nuvem do Somma (com WhatsApp, Alertas e Modo Casal em tempo real). Para usar Google Drive ou SQLite offline, saia da conta e escolha direto na tela inicial.
                        </p>
                        <p v-else-if="mode === 'gdrive'">
                            Seus dados ficam 100% em um banco SQLite privado sincronizado automaticamente na sua conta Google. Nada é salvo no servidor do Somma.
                        </p>
                        <p v-else>
                            Seus dados ficam 100% no banco SQLite local deste aparelho, com integridade ACID e trilha imutável. Lembre-se de baixar uma cópia de segurança periodicamente.
                        </p>
                    </div>
                </div>
            </div>

            <!-- Controles do Google Drive (apenas se a sessão atual for Google Drive) -->
            <div v-if="mode === 'gdrive'" class="gdrive-panel">
                <div class="gp-head">
                    <div class="gp-title">
                        <PhGoogleLogo size="18" weight="bold" />
                        <strong>Sincronização com seu Google Drive</strong>
                    </div>
                    <span class="gp-status" :class="gdriveConnected ? 'ready' : 'pending'">
                        {{ gdriveConnected ? 'Auto-sync ativo' : 'Reconectar sessão Google' }}
                    </span>
                </div>
                <div class="gp-controls">
                    <input
                        v-model="coupleFolderInput"
                        type="text"
                        class="gp-folder-input"
                        placeholder="Opcional: ID da pasta compartilhada no Drive (Modo Casal)"
                        @blur="storageStore.setGdriveCoupleFolderId(coupleFolderInput)"
                    />
                    <div class="gp-actions">
                        <button
                            v-if="!gdriveConnected"
                            type="button"
                            class="pb-btn primary"
                            :disabled="isSyncingDrive"
                            @click="handleConnectDrive"
                        >
                            <PhGoogleLogo size="15" weight="bold" />
                            <span>{{ isSyncingDrive ? 'Conectando...' : 'Reconectar Google Drive' }}</span>
                        </button>
                        <button
                            type="button"
                            class="pb-btn primary"
                            :disabled="isSyncingDrive"
                            @click="handleUploadDrive"
                        >
                            <PhUploadSimple size="15" weight="bold" />
                            <span>{{ isSyncingDrive ? 'Sincronizando...' : 'Sincronizar agora' }}</span>
                        </button>
                        <button
                            type="button"
                            class="pb-btn"
                            :disabled="isSyncingDrive"
                            @click="handleDownloadDrive"
                        >
                            <PhDownloadSimple size="15" weight="bold" />
                            <span>Baixar do Drive</span>
                        </button>
                        <a
                            v-if="gdriveFolderUrl"
                            :href="gdriveFolderUrl"
                            target="_blank"
                            rel="noopener noreferrer"
                            class="pb-btn"
                        >
                            <PhGoogleLogo size="15" weight="bold" />
                            <span>Abrir pasta no Drive</span>
                        </a>
                    </div>
                </div>
            </div>

            <!-- Barra de Backup & Auditoria -->
            <div class="portability-bar">
                <div class="pb-info">
                    <div class="pb-title">
                        <PhShieldCheck size="17" weight="duotone" />
                        <strong>{{ mode === 'cloud' ? 'Cópia de Segurança Portátil (.sqlite)' : 'Banco SQLite & Auditoria SHA-256' }}</strong>
                    </div>
                    <span class="pb-meta">
                        Último backup: {{ formatDateTime(lastBackupAt) }}
                        <template v-if="mode !== 'cloud' && localRecordCount > 0"> • {{ localRecordCount }} registros ({{ sqliteSizeKb }} KB)</template>
                        <template v-if="mode !== 'cloud' && auditEntryCount > 0"> • {{ auditEntryCount }} evento(s) no audit_log</template>
                        <template v-if="lastIntegrityOk === true"> • Cadeia SHA-256 OK ✓</template>
                    </span>
                </div>

                <div class="pb-actions">
                    <button
                        type="button"
                        class="pb-btn primary"
                        :disabled="isExporting"
                        @click="handleExportSqlite"
                    >
                        <PhDownloadSimple size="15" weight="bold" />
                        <span>{{ isExporting ? 'Gerando...' : 'Baixar cópia (.sqlite)' }}</span>
                    </button>
                    <button
                        v-if="mode !== 'cloud'"
                        type="button"
                        class="pb-btn"
                        :disabled="isImporting"
                        @click="triggerImport"
                    >
                        <PhUploadSimple size="15" weight="bold" />
                        <span>{{ isImporting ? 'Validando...' : 'Restaurar (.sqlite)' }}</span>
                    </button>
                    <button
                        v-if="mode !== 'cloud'"
                        type="button"
                        class="pb-btn"
                        @click="handleVerifyIntegrity"
                        title="Verifica PRAGMA integrity_check e cadeia de hashes SHA-256 do audit_log"
                    >
                        <PhArrowsClockwise size="15" weight="bold" />
                        <span>Auditar Cadeia</span>
                    </button>
                    <input
                        ref="fileInputRef"
                        type="file"
                        accept=".sqlite,.db,application/vnd.sqlite3,application/x-sqlite3"
                        class="hidden-file-input"
                        @change="handleFileSelected"
                    />
                </div>
            </div>
        </template>
    </div>
</template>

<style scoped>
    .storage-selector {
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }

    .active-env-banner {
        padding: 1rem 1.15rem;
        border-radius: 13px;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
    }

    .active-env-banner.env-gdrive {
        border-color: rgba(16, 185, 129, 0.35);
        background: rgba(16, 185, 129, 0.07);
    }

    .active-env-banner.env-local {
        border-color: rgba(245, 158, 11, 0.35);
        background: rgba(245, 158, 11, 0.07);
    }

    .aeb-left {
        display: flex;
        align-items: flex-start;
        gap: 0.85rem;
    }

    .aeb-icon {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        color: var(--primary-color);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .aeb-title-row {
        display: flex;
        align-items: center;
        gap: 0.55rem;
        flex-wrap: wrap;
        margin-bottom: 4px;
    }

    .aeb-title-row strong {
        color: var(--text-primary);
        font-size: 0.94rem;
    }

    .aeb-pill {
        font-size: 0.68rem;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 99px;
        background: rgba(16, 185, 129, 0.16);
        color: #10B981;
    }

    .aeb-left p {
        margin: 0;
        font-size: 0.8rem;
        color: var(--text-secondary);
        line-height: 1.45;
    }

    .modes-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 0.9rem;
    }

    .mode-card {
        background: var(--bg-elevated);
        border: 1.5px solid var(--border-color);
        border-radius: 14px;
        padding: 1.05rem;
        display: flex;
        flex-direction: column;
        gap: 0.8rem;
        transition: border-color 0.16s ease, transform 0.14s ease, box-shadow 0.16s ease;
    }

    .mode-card.interactive {
        cursor: pointer;
    }

    .mode-card.interactive:hover {
        border-color: color-mix(in srgb, var(--mode-accent) 55%, var(--border-color));
        transform: translateY(-2px);
    }

    .mode-card.active {
        border-color: var(--mode-accent);
        background: color-mix(in srgb, var(--mode-accent) 7%, var(--bg-card));
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
    }

    .mc-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .mc-icon {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: color-mix(in srgb, var(--mode-accent) 16%, transparent);
        color: var(--mode-accent);
    }

    .mc-badge {
        font-size: 0.68rem;
        font-weight: 700;
        padding: 3px 8px;
        border-radius: 99px;
        background: color-mix(in srgb, var(--mode-accent) 14%, transparent);
        color: var(--mode-accent);
    }

    .mc-title-block h3 {
        margin: 0;
        font-size: 0.98rem;
        color: var(--text-primary);
    }

    .mc-title-block p {
        margin: 2px 0 0;
        font-size: 0.76rem;
        color: var(--text-secondary);
    }

    .mc-list {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    .list-heading {
        font-size: 0.68rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted);
    }

    .mc-list ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    .mc-list li {
        display: flex;
        align-items: flex-start;
        gap: 6px;
        font-size: 0.77rem;
        color: var(--text-secondary);
        line-height: 1.35;
    }

    .li-icon {
        flex-shrink: 0;
        margin-top: 2px;
    }

    .li-icon.ok {
        color: #10B981;
    }

    .li-icon.warn {
        color: #F59E0B;
    }

    .mc-footer {
        margin-top: auto;
        padding-top: 0.65rem;
        border-top: 1px solid var(--border-color);
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .mc-selected-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 0.76rem;
        font-weight: 700;
        color: var(--mode-accent);
    }

    .mc-select-cta {
        font-size: 0.76rem;
        font-weight: 600;
        color: var(--text-secondary);
    }

    .format-explainer {
        display: flex;
        align-items: flex-start;
        gap: 0.65rem;
        padding: 0.8rem 1rem;
        border-radius: 12px;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        font-size: 0.79rem;
        color: var(--text-secondary);
        line-height: 1.45;
    }

    .format-explainer p {
        margin: 0;
    }

    .format-explainer strong {
        color: var(--text-primary);
    }

    .fe-icon {
        color: var(--primary-color);
        flex-shrink: 0;
        margin-top: 2px;
    }

    .gdrive-panel {
        padding: 1rem 1.1rem;
        border-radius: 12px;
        background: rgba(16, 185, 129, 0.07);
        border: 1px solid rgba(16, 185, 129, 0.28);
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
    }

    .gp-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        flex-wrap: wrap;
    }

    .gp-title {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        color: var(--text-primary);
        font-size: 0.88rem;
    }

    .gp-status {
        font-size: 0.7rem;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 99px;
    }

    .gp-status.ready {
        background: rgba(16, 185, 129, 0.18);
        color: #10B981;
    }

    .gp-status.pending {
        background: rgba(245, 158, 11, 0.16);
        color: #F59E0B;
    }

    .gp-desc {
        margin: 0;
        font-size: 0.8rem;
        color: var(--text-secondary);
        line-height: 1.45;
    }

    .gp-controls {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
        padding-top: 0.25rem;
    }

    .gp-folder-input {
        width: 100%;
        padding: 0.52rem 0.78rem;
        border-radius: 9px;
        border: 1px solid var(--border-color);
        background: var(--bg-card);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 0.78rem;
    }

    .gp-actions {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
    }

    .gp-couple-tip {
        display: flex;
        align-items: flex-start;
        gap: 6px;
        font-size: 0.77rem;
        color: var(--text-secondary);
        padding-top: 0.45rem;
        border-top: 1px solid rgba(16, 185, 129, 0.2);
    }

    .gp-couple-tip svg {
        color: #F472B6;
        flex-shrink: 0;
        margin-top: 2px;
    }

    .portability-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
        padding: 0.9rem 1.05rem;
        border-radius: 12px;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
    }

    .pb-info {
        display: flex;
        flex-direction: column;
        gap: 3px;
    }

    .pb-title {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--text-primary);
        font-size: 0.86rem;
    }

    .pb-title svg {
        color: #10B981;
    }

    .pb-meta {
        font-size: 0.74rem;
        color: var(--text-muted);
    }

    .pb-actions {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
    }

    .pb-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 0.52rem 0.88rem;
        border-radius: 9px;
        border: 1px solid var(--border-color);
        background: var(--bg-card);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.14s ease;
    }

    .pb-btn.primary {
        background: var(--primary-color);
        border-color: var(--primary-color);
        color: #FFFFFF;
    }

    .pb-btn:hover:not(:disabled) {
        opacity: 0.92;
    }

    .pb-btn:disabled {
        opacity: 0.55;
        cursor: not-allowed;
    }

    .hidden-file-input {
        display: none;
    }

    @media (max-width: 900px) {
        .modes-grid {
            grid-template-columns: 1fr;
        }
    }
</style>
