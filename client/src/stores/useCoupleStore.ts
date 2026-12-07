import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { supabase } from '../services/supabase';
import { useProfileStore } from './useProfileStore';

export type WorkspaceMode = 'personal' | 'couple';
export type CoupleSplitMethod = 'equal' | 'proportional';

export interface CoupleInfo {
    id: string;
    status: 'pending' | 'active';
    invite_code: string;
    split_method: CoupleSplitMethod;
    is_owner: boolean;
    partner_id: string | null;
    partner_name: string | null;
    created_at?: string;
}

const WORKSPACE_STORAGE_PREFIX = 'somma_active_workspace_v1_';

export const useCoupleStore = defineStore('couple', () => {
    const profileStore = useProfileStore();

    const couple = ref<CoupleInfo | null>(null);
    const activeWorkspace = ref<WorkspaceMode>('personal');
    const isLoading = ref(false);
    const hasLoaded = ref(false);
    const migrationMissing = ref(false);
    const workspaceVersion = ref(0);

    const hasActiveCouple = computed(() =>
        Boolean(couple.value && couple.value.status === 'active' && couple.value.id)
    );

    const hasPendingInvite = computed(() =>
        Boolean(couple.value && couple.value.status === 'pending' && couple.value.invite_code)
    );

    const activeCoupleId = computed<string | null>(() =>
        hasActiveCouple.value ? couple.value!.id : null
    );

    const isCoupleMode = computed(() =>
        hasActiveCouple.value && activeWorkspace.value === 'couple'
    );

    const partnerDisplayName = computed(() => {
        const raw = (couple.value?.partner_name || '').trim();
        return raw || 'Parceiro(a)';
    });

    const partnerFirstName = computed(() =>
        partnerDisplayName.value.split(' ')[0] || 'Parceiro(a)'
    );

    const getStorageKey = () =>
        `${WORKSPACE_STORAGE_PREFIX}${profileStore.userId || 'anon'}`;

    const setWorkspace = (mode: WorkspaceMode) => {
        const next: WorkspaceMode = mode === 'couple' && hasActiveCouple.value ? 'couple' : 'personal';
        if (activeWorkspace.value === next) return;
        activeWorkspace.value = next;
        workspaceVersion.value += 1;
        try {
            localStorage.setItem(getStorageKey(), next);
        } catch {
            // ignora erro de storage
        }
    };

    const toggleWorkspace = () => {
        if (!hasActiveCouple.value) return;
        setWorkspace(isCoupleMode.value ? 'personal' : 'couple');
    };

    const fetchCoupleState = async () => {
        isLoading.value = true;
        try {
            if (!profileStore.userId) {
                await profileStore.fetchProfileData();
            }
            if (!profileStore.userId) {
                couple.value = null;
                activeWorkspace.value = 'personal';
                return null;
            }

            const { data, error } = await supabase.rpc('get_my_couple_info');
            if (error) {
                const msg = String(error.message || '').toLowerCase();
                if (msg.includes('could not find the function') || msg.includes('does not exist')) {
                    migrationMissing.value = true;
                }
                couple.value = null;
                activeWorkspace.value = 'personal';
                return null;
            }

            migrationMissing.value = false;
            couple.value = (data as CoupleInfo) || null;

            if (hasActiveCouple.value) {
                try {
                    const saved = localStorage.getItem(getStorageKey());
                    if (saved === 'couple' || saved === 'personal') {
                        activeWorkspace.value = saved;
                    }
                } catch {
                    // fallback
                }
            } else {
                activeWorkspace.value = 'personal';
            }

            return couple.value;
        } catch (err) {
            console.warn('[CoupleStore] Erro ao carregar estado do casal:', err);
            couple.value = null;
            activeWorkspace.value = 'personal';
            return null;
        } finally {
            isLoading.value = false;
            hasLoaded.value = true;
        }
    };

    const generateInviteCode = async (): Promise<CoupleInfo> => {
        const { data, error } = await supabase.rpc('create_couple_invite');
        if (error) throw error;
        couple.value = data as CoupleInfo;
        return couple.value;
    };

    const acceptInviteCode = async (code: string): Promise<CoupleInfo> => {
        const clean = String(code || '').trim().toUpperCase();
        if (!clean) throw new Error('Informe o código de convite.');
        const { data, error } = await supabase.rpc('accept_couple_invite', { p_code: clean });
        if (error) throw error;
        couple.value = data as CoupleInfo;
        workspaceVersion.value += 1;
        return couple.value;
    };

    const updateSplitMethod = async (method: CoupleSplitMethod) => {
        if (!couple.value?.id) return;
        const { error } = await supabase
            .from('usr_couple')
            .update({ split_method: method, updated_at: new Date().toISOString() })
            .eq('id', couple.value.id);
        if (error) throw error;
        couple.value = { ...couple.value, split_method: method };
    };

    const leaveCouple = async () => {
        const { error } = await supabase.rpc('leave_couple');
        if (error) throw error;
        couple.value = null;
        activeWorkspace.value = 'personal';
        workspaceVersion.value += 1;
        try {
            localStorage.setItem(getStorageKey(), 'personal');
        } catch {
            // ignora
        }
    };

    /**
     * Filtra registros em memória de acordo com o ambiente ativo:
     * - Casal: apenas registros com couple_id === activeCoupleId
     * - Pessoal: apenas registros do usuário onde couple_id é null OU include_in_personal !== false
     */
    const matchesCurrentWorkspace = (
        row: { user_id?: string | null; couple_id?: string | null; include_in_personal?: boolean | null } | null | undefined,
        myUserId?: string
    ): boolean => {
        if (!row) return false;
        if (isCoupleMode.value) {
            return Boolean(activeCoupleId.value && row.couple_id === activeCoupleId.value);
        }
        const uid = myUserId || profileStore.userId;
        if (uid && row.user_id && row.user_id !== uid) {
            return false;
        }
        if (row.couple_id && row.include_in_personal === false) {
            return false;
        }
        return true;
    };

    /**
     * Monta os campos de workspace para INSERT/UPDATE:
     * - Dentro do Modo Casal: exclusivo do casal (couple_id = activeCoupleId, include_in_personal = false)
     * - Dentro do Pessoal com flag marcada: aparece nos dois (couple_id = activeCoupleId, include_in_personal = true)
     * - Dentro do Pessoal sem flag: 100% pessoal (couple_id = null, include_in_personal = true)
     */
    const getInsertWorkspacePayload = (shareWithCouple = false) => {
        if (isCoupleMode.value && activeCoupleId.value) {
            return {
                couple_id: activeCoupleId.value,
                include_in_personal: false
            };
        }
        if (hasActiveCouple.value && shareWithCouple && activeCoupleId.value) {
            return {
                couple_id: activeCoupleId.value,
                include_in_personal: true
            };
        }
        return {
            couple_id: null as string | null,
            include_in_personal: true
        };
    };

    const isCoupleColumnMissingError = (error: any): boolean => {
        const msg = String(error?.message || '').toLowerCase();
        return msg.includes('couple_id') || msg.includes('include_in_personal');
    };

    return {
        couple,
        activeWorkspace,
        isLoading,
        hasLoaded,
        migrationMissing,
        workspaceVersion,
        hasActiveCouple,
        hasPendingInvite,
        activeCoupleId,
        isCoupleMode,
        partnerDisplayName,
        partnerFirstName,
        setWorkspace,
        toggleWorkspace,
        fetchCoupleState,
        generateInviteCode,
        acceptInviteCode,
        updateSplitMethod,
        leaveCouple,
        matchesCurrentWorkspace,
        getInsertWorkspacePayload,
        isCoupleColumnMissingError
    };
});
