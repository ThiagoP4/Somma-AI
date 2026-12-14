import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { cloudSupabase } from '../services/supabase';
import { useProfileStore } from './useProfileStore';
import {
    isLocalSqliteModeActive,
    activateLocalSqliteSession,
    deactivateLocalSqliteSession,
    setActiveDriveAccessToken
} from '../services/sqliteDataAdapter';
import type { LocalVaultSnapshot } from '../services/localVaultDb';
import {
    hydrateSqliteFromSnapshot,
    exportSqliteBytes,
    importSqliteBytes,
    verifyAuditChain,
    getSqliteStats
} from '../services/sqliteEngine';
import {
    requestGoogleDriveToken,
    uploadSqliteToGoogleDrive,
    downloadSqliteFromGoogleDrive,
    type DriveAuthSession
} from '../services/googleDriveSync';

export type StorageMode = 'cloud' | 'local' | 'gdrive';

const STORAGE_MODE_KEY = 'somma_storage_mode_v1';
const LAST_BACKUP_KEY = 'somma_last_backup_at_v1';
const GDRIVE_FOLDER_KEY = 'somma_gdrive_couple_folder_v1';

export const useStorageStore = defineStore('storage', () => {
    const profileStore = useProfileStore();

    const savedMode = (localStorage.getItem(STORAGE_MODE_KEY) as StorageMode | null) || 'cloud';
    const mode = ref<StorageMode>(
        savedMode === 'local' || savedMode === 'gdrive' || savedMode === 'cloud' ? savedMode : 'cloud'
    );

    const lastBackupAt = ref<string | null>(localStorage.getItem(LAST_BACKUP_KEY));
    const localRecordCount = ref<number>(0);
    const auditEntryCount = ref<number>(0);
    const sqliteSizeKb = ref<number>(0);
    const lastIntegrityOk = ref<boolean | null>(null);

    const isExporting = ref(false);
    const isImporting = ref(false);
    const isSyncingDrive = ref(false);
    const driveSession = ref<DriveAuthSession | null>(null);
    const gdriveCoupleFolderId = ref<string>(localStorage.getItem(GDRIVE_FOLDER_KEY) || '');
    const gdriveFolderUrl = ref<string>(localStorage.getItem('somma_gdrive_folder_url_v1') || '');

    const googleDriveClientId = String(import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID || '').trim();
    const isGoogleDriveConfigured = computed(() => Boolean(googleDriveClientId));
    const gdriveConnected = computed(() =>
        Boolean(driveSession.value && driveSession.value.expiresAt > Date.now())
    );

    const modeLabel = computed(() => {
        if (mode.value === 'local') return 'Privado no Dispositivo (SQLite)';
        if (mode.value === 'gdrive') return 'Privado + Google Drive (SQLite)';
        return 'Somma Cloud (Supabase)';
    });

    const setStorageMode = (nextMode: StorageMode) => {
        mode.value = nextMode;
        if (nextMode === 'local' || nextMode === 'gdrive') {
            activateLocalSqliteSession(nextMode);
        } else {
            deactivateLocalSqliteSession();
        }
    };

    const setGdriveCoupleFolderId = (folderId: string) => {
        gdriveCoupleFolderId.value = folderId.trim();
        try {
            localStorage.setItem(GDRIVE_FOLDER_KEY, gdriveCoupleFolderId.value);
        } catch {
            // ignora
        }
    };

    const markBackupTimestamp = () => {
        const nowIso = new Date().toISOString();
        lastBackupAt.value = nowIso;
        try {
            localStorage.setItem(LAST_BACKUP_KEY, nowIso);
        } catch {
            // ignora
        }
    };

    const refreshLocalStats = async () => {
        try {
            const stats = await getSqliteStats();
            localRecordCount.value = stats.totalRecords;
            auditEntryCount.value = stats.auditEntries;
            sqliteSizeKb.value = stats.sizeKb;
            return stats;
        } catch {
            return { totalRecords: 0, auditEntries: 0, sizeKb: 0 };
        }
    };

    const fetchCloudSnapshot = async (): Promise<LocalVaultSnapshot> => {
        if (!profileStore.userId) {
            await profileStore.fetchProfileData();
        }
        const uid = profileStore.userId;
        if (!uid) {
            throw new Error('Usuário não autenticado para exportar dados da nuvem.');
        }

        const [
            profRes,
            payRes,
            goalRes,
            catRes,
            incRes,
            purRes,
            piggyRes,
            yieldRes,
            subRes
        ] = await Promise.all([
            cloudSupabase.from('usr_profile').select('*').eq('id_profile', uid),
            cloudSupabase.from('usr_payment').select('*').eq('user_id', uid),
            cloudSupabase.from('usr_goal').select('*').eq('user_id', uid),
            cloudSupabase.from('fin_category').select('*').eq('user_id', uid),
            cloudSupabase.from('fin_income').select('*').eq('user_id', uid),
            cloudSupabase.from('fin_purchase').select('*').eq('user_id', uid),
            cloudSupabase.from('fin_piggybank').select('*').eq('user_id', uid),
            cloudSupabase.from('fin_yield').select('*').eq('user_id', uid),
            cloudSupabase.from('opt_subscription').select('*').eq('user_id', uid)
        ]);

        const purchaseIds = ((purRes.data || []) as any[])
            .map(p => p.idPurchase)
            .filter(Boolean);

        let installments: any[] = [];
        if (purchaseIds.length > 0) {
            const instRes = await cloudSupabase
                .from('fin_installment')
                .select('*')
                .in('purchaseId', purchaseIds);
            installments = (instRes.data || []) as any[];
        }

        return {
            schemaVersion: 1,
            exportedAt: new Date().toISOString(),
            ownerEmail: profileStore.userEmail || null,
            tables: {
                usr_profile: profRes.data || [],
                usr_payment: payRes.data || [],
                usr_goal: goalRes.data || [],
                fin_category: catRes.data || [],
                fin_income: incRes.data || [],
                fin_purchase: purRes.data || [],
                fin_installment: installments,
                fin_piggybank: piggyRes.data || [],
                fin_yield: yieldRes.data || [],
                opt_subscription: subRes.data || []
            }
        };
    };

    const prepareLatestSqliteBytes = async (): Promise<{ bytes: Uint8Array; totalRecords: number }> => {
        if (!isLocalSqliteModeActive() && profileStore.userId) {
            const snap = await fetchCloudSnapshot();
            const res = await hydrateSqliteFromSnapshot(snap);
            await refreshLocalStats();
            return res;
        }
        const bytes = await exportSqliteBytes();
        const stats = await refreshLocalStats();
        return { bytes, totalRecords: stats.totalRecords };
    };

    const exportSqliteBackup = async (): Promise<{ filename: string; totalRecords: number; sizeKb: number }> => {
        isExporting.value = true;
        try {
            const { bytes, totalRecords } = await prepareLatestSqliteBytes();
            const dateTag = new Date().toISOString().slice(0, 10);
            const filename = `somma-vault-${dateTag}.sqlite`;
            const copy = new Uint8Array(bytes.byteLength);
            copy.set(bytes);
            const blob = new Blob([copy.buffer], { type: 'application/vnd.sqlite3' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            markBackupTimestamp();
            return {
                filename,
                totalRecords,
                sizeKb: Math.max(1, Math.round(bytes.byteLength / 1024))
            };
        } finally {
            isExporting.value = false;
        }
    };

    const importSqliteBackupFile = async (file: File) => {
        isImporting.value = true;
        try {
            const buf = await file.arrayBuffer();
            const res = await importSqliteBytes(new Uint8Array(buf));
            await refreshLocalStats();
            lastIntegrityOk.value = res.chainValid;
            markBackupTimestamp();
            return res;
        } finally {
            isImporting.value = false;
        }
    };

    const checkSqliteIntegrity = async () => {
        const res = await verifyAuditChain();
        lastIntegrityOk.value = res.valid;
        await refreshLocalStats();
        return res;
    };

    const connectGoogleDrive = async () => {
        isSyncingDrive.value = true;
        try {
            driveSession.value = await requestGoogleDriveToken(googleDriveClientId);
            setActiveDriveAccessToken(driveSession.value.accessToken);
            return true;
        } finally {
            isSyncingDrive.value = false;
        }
    };

    const ensureDriveToken = async (): Promise<string> => {
        if (driveSession.value && driveSession.value.expiresAt > Date.now()) {
            setActiveDriveAccessToken(driveSession.value.accessToken);
            return driveSession.value.accessToken;
        }
        driveSession.value = await requestGoogleDriveToken(googleDriveClientId);
        setActiveDriveAccessToken(driveSession.value.accessToken);
        return driveSession.value.accessToken;
    };

    /**
     * Entrada direta pelo Google Drive na tela de Login (1 clique):
     * Autentica no Google, baixa o `somma-vault.sqlite` se já existir no Drive
     * (ou inicializa um novo banco SQLite local) e ativa o modo 'gdrive'.
     */
    const signInWithGoogleDriveVault = async () => {
        isSyncingDrive.value = true;
        try {
            const token = await ensureDriveToken();
            activateLocalSqliteSession('gdrive');
            mode.value = 'gdrive';

            const existing = await downloadSqliteFromGoogleDrive(token, { filename: 'somma-vault.sqlite' });
            if (existing) {
                gdriveFolderUrl.value = existing.folderUrl;
                localStorage.setItem('somma_gdrive_folder_url_v1', existing.folderUrl);
                const res = await importSqliteBytes(existing.bytes);
                await refreshLocalStats();
                lastIntegrityOk.value = res.chainValid;
                markBackupTimestamp();
                return { restored: true, totalRecords: res.totalRecords, folderUrl: existing.folderUrl };
            } else {
                const bytes = await exportSqliteBytes();
                const uploaded = await uploadSqliteToGoogleDrive(token, bytes, { filename: 'somma-vault.sqlite' });
                gdriveFolderUrl.value = uploaded.folderUrl;
                localStorage.setItem('somma_gdrive_folder_url_v1', uploaded.folderUrl);
                await refreshLocalStats();
                markBackupTimestamp();
                return { restored: false, totalRecords: 0, folderUrl: uploaded.folderUrl };
            }
        } finally {
            isSyncingDrive.value = false;
        }
    };

    const syncUploadToGoogleDrive = async () => {
        isSyncingDrive.value = true;
        try {
            const token = await ensureDriveToken();
            const { bytes, totalRecords } = await prepareLatestSqliteBytes();
            const folderId = gdriveCoupleFolderId.value || undefined;
            const filename = folderId && profileStore.userId
                ? `somma-${profileStore.userId.slice(0, 8)}.sqlite`
                : 'somma-vault.sqlite';

            const uploaded = await uploadSqliteToGoogleDrive(token, bytes, { filename, folderId });
            gdriveFolderUrl.value = uploaded.folderUrl;
            localStorage.setItem('somma_gdrive_folder_url_v1', uploaded.folderUrl);
            markBackupTimestamp();
            return { ...uploaded, totalRecords };
        } finally {
            isSyncingDrive.value = false;
        }
    };

    const syncDownloadFromGoogleDrive = async () => {
        isSyncingDrive.value = true;
        try {
            const token = await ensureDriveToken();
            const folderId = gdriveCoupleFolderId.value || undefined;
            const filename = folderId && profileStore.userId
                ? `somma-${profileStore.userId.slice(0, 8)}.sqlite`
                : 'somma-vault.sqlite';

            const downloaded = await downloadSqliteFromGoogleDrive(token, { filename, folderId });
            if (!downloaded) {
                throw new Error(`Nenhum arquivo "${filename}" encontrado no seu Google Drive ainda.`);
            }
            const res = await importSqliteBytes(downloaded.bytes);
            await refreshLocalStats();
            lastIntegrityOk.value = res.chainValid;
            markBackupTimestamp();
            return { ...res, modifiedTime: downloaded.modifiedTime };
        } finally {
            isSyncingDrive.value = false;
        }
    };

    return {
        mode,
        modeLabel,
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
        gdriveFolderUrl,
        isGoogleDriveConfigured,
        setStorageMode,
        setGdriveCoupleFolderId,
        refreshLocalStats,
        exportSqliteBackup,
        importSqliteBackupFile,
        checkSqliteIntegrity,
        connectGoogleDrive,
        signInWithGoogleDriveVault,
        syncUploadToGoogleDrive,
        syncDownloadFromGoogleDrive
    };
});
