<script setup lang="ts">
    import { ref, computed } from 'vue';
    import { 
        PhX, PhMoon, PhSun, PhHeart, PhUser,
        PhArrowsClockwise, PhGear, PhQuestion, PhInfo, PhSignOut, PhTag,
        PhHouse, PhListDashes, PhTrendUp, PhSparkle, PhChartBar, PhDeviceMobile, PhDownloadSimple
    } from '@phosphor-icons/vue';
    import { useRouter, useRoute } from 'vue-router';
    import { storeToRefs } from 'pinia';
    import { supabase } from '../services/supabase';
    import { isBiometricEnabled } from '../services/biometricAuth';
    import { useProfileStore } from '../stores/useProfileStore';
    import { useCoupleStore } from '../stores/useCoupleStore';
    import { useAppDownload } from '../composables/useAppDownload';
    import logoUrl from '../assets/somma-logo.svg';

    declare const __APP_VERSION__: string;
    const appVersion = typeof __APP_VERSION__ !== 'undefined' ? `v${__APP_VERSION__}` : 'v2.0.3';

    defineProps<{ isOpen: boolean }>();
    const emit = defineEmits(['close']);
    const router = useRouter();
    const route = useRoute();

    const profileStore = useProfileStore();
    const coupleStore = useCoupleStore();
    const { userName, avatarUrl } = storeToRefs(profileStore);
    const { hasActiveCouple, isCoupleMode, partnerFirstName } = storeToRefs(coupleStore);
    const { isAndroidWeb, latestVersion, apkDownloadUrl } = useAppDownload();

    const navigateTo = (path: string) => {
        emit('close');
        router.push(path);
    };

    const isDarkMode = ref(document.body.classList.contains('dark') || localStorage.getItem('theme') !== 'light');

    const setTheme = (dark: boolean) => {
        isDarkMode.value = dark;
        if (dark) {
            document.body.classList.add('dark');
            localStorage.setItem('theme', 'dark');
        } else {
            document.body.classList.remove('dark');
            localStorage.setItem('theme', 'light');
        }
    };

    const handleLogout = async () => {
        try {
            emit('close');
            // Se a biometria está ativa neste aparelho, faz logout 'local' para manter o refresh_token válido no servidor
            // e permitir voltar imediatamente clicando em "Entrar com Digital / Face ID" na tela /login!
            if (isBiometricEnabled()) {
                await supabase.auth.signOut({ scope: 'local' });
            } else {
                await supabase.auth.signOut();
            }
        } catch (error) {
            console.error('Erro ao fazer logout:', error);
        }
    };

    const userInitials = computed(() => {
        if (!userName.value) return 'U';
        const parts = userName.value.trim().split(' ').filter(Boolean);
        const first = parts[0] || 'U';
        const last = parts[parts.length - 1] || first;
        if (parts.length >= 2) {
            return ((first[0] || '') + (last[0] || '')).toUpperCase();
        }
        return first.substring(0, 2).toUpperCase();
    });

    const primaryNav = [
        { icon: PhHouse, title: 'Visão Geral', route: '/' },
        { icon: PhChartBar, title: 'Análises', route: '/dashboard' },
        { icon: PhListDashes, title: 'Registros', route: '/records' },
        { icon: PhTrendUp, title: 'Investimentos', route: '/investments' },
        { icon: PhSparkle, title: 'Copilot', route: '/copilot', isFeatured: true },
    ];

    const accountNav = [
        { icon: PhArrowsClockwise, title: 'Assinaturas', route: '/assinaturas' },
        { icon: PhTag, title: 'Categorias', route: '/categorias' },
        { icon: PhHeart, title: 'Modo Casal', route: '/casal' },
        { icon: PhGear, title: 'Configurações', route: '/config' },
    ];

    const supportNav = [
        { icon: PhQuestion, title: 'Central de Ajuda', route: '/ajuda' },
        { icon: PhInfo, title: 'Sobre o Somma', route: '/sobre' },
    ];

    const isRouteActive = (itemRoute: string) => {
        if (itemRoute === '/') return route.path === '/';
        return route.path.startsWith(itemRoute);
    };
</script>

<template>
    <!-- Backdrop apenas no Mobile quando o drawer está aberto -->
    <Transition name="fade">
        <div v-if="isOpen" class="sidebar-backdrop" @click="emit('close')"></div>
    </Transition>

    <aside class="sidebar" :class="{ 'is-open': isOpen }" aria-label="Menu principal">
        <!-- Topo: Marca -->
        <div class="sidebar-header">
            <div
                class="brand"
                role="button"
                tabindex="0"
                aria-label="Ir para Visão Geral Somma AI"
                @click="navigateTo('/')"
                @keydown.enter="navigateTo('/')"
            >
                <img :src="logoUrl" alt="Somma Logo" class="logo-img" />
                <div class="brand-info">
                    <div class="brand-row">
                        <span class="brand-name">Somma</span>
                        <span class="brand-badge">AI</span>
                    </div>
                    <span class="brand-plan">Workspace • {{ appVersion }}</span>
                </div>
            </div>
            <button class="close-btn mobile-only" @click="emit('close')" title="Fechar menu" aria-label="Fechar menu">
                <PhX size="20" />
            </button>
        </div>

        <!-- Switcher de Ambiente (Pessoal vs. Casal) — só aparece quando há vínculo ativo -->
        <div v-if="hasActiveCouple" class="workspace-switcher-wrap">
            <div class="workspace-switcher" role="group" aria-label="Alternar ambiente Pessoal ou Casal">
                <button
                    type="button"
                    class="ws-btn"
                    :class="{ active: !isCoupleMode }"
                    @click="coupleStore.setWorkspace('personal')"
                >
                    <PhUser size="14" :weight="!isCoupleMode ? 'fill' : 'regular'" />
                    <span>Pessoal</span>
                </button>
                <button
                    type="button"
                    class="ws-btn is-couple"
                    :class="{ active: isCoupleMode }"
                    @click="coupleStore.setWorkspace('couple')"
                    :title="`Ambiente isolado com ${partnerFirstName}`"
                >
                    <PhHeart size="14" :weight="isCoupleMode ? 'fill' : 'regular'" />
                    <span>Casal</span>
                </button>
            </div>
        </div>

        <!-- Navegação Scrollável -->
        <div class="sidebar-scroll">
            <!-- Grupo 1: Principal -->
            <div class="nav-group">
                <span class="group-label">Principal</span>
                <nav class="nav-list">
                    <button
                        v-for="item in primaryNav"
                        :key="item.route"
                        class="nav-item"
                        :class="{ active: isRouteActive(item.route) }"
                        @click="navigateTo(item.route)"
                    >
                        <component
                            :is="item.icon"
                            size="18"
                            :weight="isRouteActive(item.route) ? 'fill' : (item.isFeatured ? 'duotone' : 'regular')"
                            class="nav-icon"
                            :class="{ 'featured-icon': item.isFeatured }"
                        />
                        <span class="nav-label">{{ item.title }}</span>
                    </button>
                </nav>
            </div>

            <!-- Grupo 2: Conta & Gestão -->
            <div class="nav-group">
                <span class="group-label">Conta & Gestão</span>
                <nav class="nav-list">
                    <button
                        v-for="item in accountNav"
                        :key="item.route"
                        class="nav-item"
                        :class="{ active: isRouteActive(item.route) }"
                        @click="navigateTo(item.route)"
                    >
                        <component
                            :is="item.icon"
                            size="18"
                            :weight="isRouteActive(item.route) ? 'fill' : 'regular'"
                            class="nav-icon"
                        />
                        <span class="nav-label">{{ item.title }}</span>
                    </button>
                </nav>
            </div>

            <!-- Grupo 3: Suporte -->
            <div class="nav-group">
                <span class="group-label">Ajuda</span>
                <nav class="nav-list">
                    <button
                        v-for="item in supportNav"
                        :key="item.route"
                        class="nav-item"
                        :class="{ active: isRouteActive(item.route) }"
                        @click="navigateTo(item.route)"
                    >
                        <component :is="item.icon" size="18" class="nav-icon" />
                        <span class="nav-label">{{ item.title }}</span>
                    </button>
                </nav>
            </div>
        </div>

        <!-- Seletor de Tema no Rodapé (junto ao Perfil) -->
        <div class="sidebar-theme-dock">
            <div class="theme-segment" role="group" aria-label="Tema de aparência">
                <button
                    type="button"
                    class="theme-seg-btn light"
                    :class="{ active: !isDarkMode }"
                    :aria-pressed="!isDarkMode"
                    @click="setTheme(false)"
                >
                    <PhSun size="14" :weight="!isDarkMode ? 'fill' : 'regular'" />
                    <span>Claro</span>
                </button>
                <button
                    type="button"
                    class="theme-seg-btn dark"
                    :class="{ active: isDarkMode }"
                    :aria-pressed="isDarkMode"
                    @click="setTheme(true)"
                >
                    <PhMoon size="14" :weight="isDarkMode ? 'fill' : 'regular'" />
                    <span>Escuro</span>
                </button>
            </div>
        </div>

        <!-- Banner Discreto de Download do App Android (apenas quando aberto no navegador de um celular Android) -->
        <div v-if="isAndroidWeb" class="sidebar-download-wrap">
            <a
                :href="apkDownloadUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="sidebar-download-card"
                title="Baixar APK Android do Somma AI"
            >
                <div class="sd-icon">
                    <PhDeviceMobile size="18" weight="duotone" />
                </div>
                <div class="sd-text">
                    <strong>Baixar App Android</strong>
                    <span>APK Direto • {{ latestVersion }}</span>
                </div>
                <PhDownloadSimple size="16" weight="bold" class="sd-arrow" />
            </a>
        </div>

        <!-- Rodapé: Perfil do Usuário + Logout -->
        <div class="sidebar-footer">
            <div
                class="user-card"
                role="button"
                tabindex="0"
                :class="{ 'is-active': isRouteActive('/profile') }"
                @click="navigateTo('/profile')"
                @keydown.enter="navigateTo('/profile')"
                title="Acessar Meu Perfil"
                aria-label="Acessar Meu Perfil"
            >
                <div class="user-avatar">
                    <img v-if="avatarUrl" :src="avatarUrl" alt="Avatar" />
                    <span v-else>{{ userInitials }}</span>
                </div>
                <div class="user-meta">
                    <span class="user-name">{{ userName || 'Thiago Silva' }}</span>
                    <span class="user-email">Ver meu perfil →</span>
                </div>
            </div>
            <button class="logout-pill-btn" @click="handleLogout" title="Sair da conta" aria-label="Sair da conta">
                <PhSignOut size="15" weight="bold" />
                <span>Sair</span>
            </button>
        </div>
    </aside>
</template>

<style scoped>
    .fade-enter-active, .fade-leave-active {
        transition: opacity 0.25s ease;
    }
    .fade-enter-from, .fade-leave-to {
        opacity: 0;
    }

    .sidebar-backdrop {
        display: none;
    }

    .sidebar {
        width: 256px;
        height: 100vh;
        position: sticky;
        top: 0;
        flex-shrink: 0;
        background-color: var(--bg-card);
        border-right: 1px solid var(--border-color);
        display: flex;
        flex-direction: column;
        z-index: 200;
        user-select: none;
    }

    /* === TOPO / BRAND === */
    .sidebar-header {
        height: 64px;
        padding: 0 1.25rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        border-bottom: 1px solid var(--border-subtle);
    }

    .brand {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        cursor: pointer;
    }

    .logo-img {
        width: 32px;
        height: 32px;
        object-fit: contain;
        flex-shrink: 0;
    }

    .brand-info {
        display: flex;
        flex-direction: column;
        gap: 1px;
    }

    .brand-row {
        display: flex;
        align-items: center;
        gap: 0.35rem;
    }

    .brand-name {
        font-size: 1.05rem;
        font-weight: 700;
        letter-spacing: -0.02em;
        color: var(--text-primary);
    }

    .brand-badge {
        font-size: 0.65rem;
        font-weight: 700;
        letter-spacing: 0.04em;
        padding: 1px 5px;
        border-radius: 5px;
        background: var(--primary-subtle);
        color: var(--primary-color);
        border: 1px solid rgba(99, 102, 241, 0.25);
    }

    .brand-plan {
        font-size: 0.7rem;
        color: var(--text-muted);
        font-weight: 500;
    }

    .mobile-only {
        display: none;
    }

    .close-btn {
        background: transparent;
        border: none;
        color: var(--text-secondary);
        width: 30px;
        height: 30px;
        border-radius: 8px;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }

    .close-btn:hover {
        background-color: var(--bg-hover);
        color: var(--text-primary);
    }

    /* === ÁREA DE NAVEGAÇÃO === */
    .workspace-switcher-wrap {
        padding: 0.75rem 0.85rem 0.15rem;
    }

    .workspace-switcher {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 4px;
        padding: 3px;
        border-radius: 11px;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
    }

    .ws-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 0.46rem 0.55rem;
        border-radius: 8px;
        border: none;
        background: transparent;
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.16s ease;
    }

    .ws-btn:hover {
        color: var(--text-primary);
    }

    .ws-btn.active {
        background: var(--bg-card);
        color: var(--text-primary);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);
    }

    .ws-btn.is-couple.active {
        background: linear-gradient(135deg, rgba(236, 72, 153, 0.2), rgba(244, 63, 94, 0.16));
        color: #F472B6;
        border: 1px solid rgba(236, 72, 153, 0.35);
    }

    .sidebar-scroll {
        flex: 1;
        overflow-y: auto;
        padding: 1.15rem 0.85rem;
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
        scrollbar-width: thin;
        scrollbar-color: var(--border-color) transparent;
    }

    .nav-group {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    .group-label {
        font-size: 0.72rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-secondary);
        padding: 0 0.65rem;
        margin-bottom: 0.2rem;
    }

    .featured-icon {
        color: var(--primary-color) !important;
    }

    .logout-pill-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 0.42rem 0.65rem;
        border-radius: 8px;
        border: 1px solid var(--border-color);
        background: var(--bg-elevated);
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.75rem;
        font-weight: 600;
        cursor: pointer;
        flex-shrink: 0;
        transition: all 0.15s ease;
    }

    .logout-pill-btn:hover {
        color: var(--danger-color);
        border-color: rgba(239, 68, 68, 0.35);
        background: var(--danger-bg);
    }

    .nav-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .nav-item {
        display: flex;
        align-items: center;
        gap: 0.7rem;
        width: 100%;
        padding: 0.55rem 0.65rem;
        border-radius: 9px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--text-secondary);
        font-family: inherit;
        font-size: 0.875rem;
        font-weight: 500;
        cursor: pointer;
        text-align: left;
        transition: all 0.15s ease;
    }

    .nav-item:hover {
        background-color: var(--bg-hover);
        color: var(--text-primary);
    }

    .nav-icon {
        flex-shrink: 0;
        color: var(--text-muted);
        transition: color 0.15s ease;
    }

    .nav-item:hover .nav-icon {
        color: var(--text-primary);
    }

    .nav-item.active {
        background-color: var(--primary-subtle);
        color: var(--text-primary);
        font-weight: 600;
        border-color: rgba(99, 102, 241, 0.2);
    }

    .nav-item.active .nav-icon {
        color: var(--primary-color);
    }

    .nav-label {
        flex: 1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .item-badge {
        font-size: 0.65rem;
        font-weight: 700;
        padding: 1px 6px;
        border-radius: 99px;
        background: var(--primary-gradient);
        color: white;
    }

    .soon-pill {
        font-size: 0.65rem;
        font-weight: 600;
        padding: 1px 6px;
        border-radius: 6px;
        background-color: var(--bg-elevated);
        color: var(--text-muted);
        border: 1px solid var(--border-color);
    }

    /* === SELETOR SEGMENTADO DE TEMA NO RODAPÉ === */
    .sidebar-theme-dock {
        padding: 0 0.85rem 0.65rem;
    }

    .theme-segment {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 3px;
        padding: 3px;
        border-radius: 10px;
        background-color: var(--bg-elevated);
        border: 1px solid var(--border-color);
    }

    .theme-seg-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 0.42rem 0.5rem;
        border-radius: 7px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--text-muted);
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.16s ease;
    }

    .theme-seg-btn:hover:not(.active) {
        color: var(--text-primary);
    }

    .theme-seg-btn.active {
        background-color: var(--bg-card);
        color: var(--text-primary);
        border-color: var(--border-color);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);
    }

    .theme-seg-btn.light.active svg {
        color: #F59E0B;
    }

    .theme-seg-btn.dark.active svg {
        color: #818CF8;
    }

    /* === DOWNLOAD APP BANNER (WEB ONLY) === */
    .sidebar-download-wrap {
        padding: 0 0.85rem 0.75rem;
    }

    .sidebar-download-card {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        padding: 0.6rem 0.75rem;
        border-radius: 11px;
        background: var(--primary-subtle);
        border: 1px solid rgba(99, 102, 241, 0.25);
        text-decoration: none;
        color: var(--text-primary);
        transition: all 0.15s ease;
    }

    .sidebar-download-card:hover {
        background: rgba(99, 102, 241, 0.22);
        border-color: var(--primary-color);
        transform: translateY(-1px);
    }

    .sd-icon {
        width: 30px;
        height: 30px;
        border-radius: 8px;
        background: var(--primary-color);
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .sd-text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        line-height: 1.25;
    }

    .sd-text strong {
        font-size: 0.78rem;
        font-weight: 700;
        color: var(--text-primary);
    }

    .sd-text span {
        font-size: 0.68rem;
        color: var(--text-secondary);
    }

    .sd-arrow {
        color: var(--primary-color);
        flex-shrink: 0;
    }

    /* === RODAPÉ DO USUÁRIO === */
    .sidebar-footer {
        padding: 0.85rem;
        border-top: 1px solid var(--border-color);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .user-card {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        flex: 1;
        min-width: 0;
        padding: 0.35rem 0.45rem;
        border-radius: 9px;
        cursor: pointer;
        transition: background-color 0.15s ease;
    }

    .user-card:hover {
        background-color: var(--bg-hover);
    }

    .user-card.is-active {
        background-color: var(--primary-subtle);
        border: 1px solid rgba(99, 102, 241, 0.25);
    }

    .user-card.is-active .user-email {
        color: var(--primary-color);
        font-weight: 600;
    }

    .user-avatar {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        background: var(--primary-gradient);
        color: white;
        font-weight: 700;
        font-size: 0.8rem;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        overflow: hidden;
    }

    .user-avatar img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    .user-meta {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .user-name {
        font-size: 0.825rem;
        font-weight: 600;
        color: var(--text-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .user-email {
        font-size: 0.7rem;
        color: var(--text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .logout-icon-btn {
        width: 34px;
        height: 34px;
        border-radius: 8px;
        background: transparent;
        border: 1px solid transparent;
        color: var(--text-muted);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: all 0.15s ease;
    }

    .logout-icon-btn:hover {
        background-color: var(--danger-bg);
        color: var(--danger-color);
    }

    /* === RESPONSIVIDADE MOBILE (< 1024px vira Drawer) === */
    @media (max-width: 1024px) {
        .sidebar-backdrop {
            display: block;
            position: fixed;
            inset: 0;
            background-color: rgba(0, 0, 0, 0.55);
            backdrop-filter: blur(2px);
            z-index: 9998;
        }

        .sidebar {
            position: fixed;
            top: 0;
            left: 0;
            width: min(280px, 85vw);
            height: 100vh;
            height: 100dvh;
            z-index: 9999;
            transform: translateX(-100%);
            transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
            box-shadow: var(--shadow-md);
        }

        .sidebar-footer {
            padding-bottom: calc(0.85rem + env(safe-area-inset-bottom, 0px));
        }

        .nav-item {
            min-height: 44px;
        }

        .close-btn {
            width: 38px;
            height: 38px;
        }

        .sidebar.is-open {
            transform: translateX(0);
        }

        .mobile-only {
            display: flex;
        }
    }
</style>
