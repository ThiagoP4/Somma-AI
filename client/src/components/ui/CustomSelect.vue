<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { PhCaretDown, PhCheck } from '@phosphor-icons/vue';

export interface SelectOption {
    value: string | number;
    label: string;
    meta?: string;
    color?: string;
    group?: string;
}

const props = withDefaults(defineProps<{
    modelValue: string | number | null | undefined;
    options: SelectOption[];
    placeholder?: string;
    disabled?: boolean;
    compact?: boolean;
}>(), {
    placeholder: 'Selecione...',
    disabled: false,
    compact: false
});

const emit = defineEmits<{
    (e: 'update:modelValue', val: string | number): void;
}>();

const isOpen = ref(false);
const rootRef = ref<HTMLElement | null>(null);

const selectedOption = computed(() =>
    props.options.find((opt) => String(opt.value) === String(props.modelValue ?? '')) || null
);

const groupedOptions = computed(() => {
    const groups: Array<{ name: string | null; items: SelectOption[] }> = [];
    const map = new Map<string, SelectOption[]>();

    for (const opt of props.options) {
        const key = opt.group || '__default__';
        if (!map.has(key)) {
            map.set(key, []);
            groups.push({ name: opt.group || null, items: map.get(key)! });
        }
        map.get(key)!.push(opt);
    }
    return groups;
});

const toggle = () => {
    if (props.disabled) return;
    isOpen.value = !isOpen.value;
};

const selectOpt = (opt: SelectOption) => {
    emit('update:modelValue', opt.value);
    isOpen.value = false;
};

const onClickOutside = (e: MouseEvent) => {
    if (!isOpen.value) return;
    if (rootRef.value && !rootRef.value.contains(e.target as Node)) {
        isOpen.value = false;
    }
};

const onKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && isOpen.value) {
        isOpen.value = false;
    }
};

onMounted(() => {
    window.addEventListener('click', onClickOutside);
    window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
    window.removeEventListener('click', onClickOutside);
    window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
    <div ref="rootRef" class="cs-root" :class="{ open: isOpen, compact, disabled }">
        <button
            type="button"
            class="cs-trigger"
            :class="{ placeholder: !selectedOption }"
            :disabled="disabled"
            @click.stop="toggle"
        >
            <span class="cs-label">
                <i
                    v-if="selectedOption?.color"
                    class="cs-dot"
                    :style="{ backgroundColor: selectedOption.color }"
                ></i>
                <span class="cs-text">{{ selectedOption ? selectedOption.label : placeholder }}</span>
            </span>
            <PhCaretDown size="14" weight="bold" class="cs-caret" />
        </button>

        <div v-if="isOpen" class="cs-menu" @click.stop>
            <template v-for="grp in groupedOptions" :key="grp.name || '__default__'">
                <div v-if="grp.name" class="cs-group-label">{{ grp.name }}</div>
                <button
                    v-for="opt in grp.items"
                    :key="String(opt.value)"
                    type="button"
                    class="cs-item"
                    :class="{ active: String(opt.value) === String(modelValue ?? '') }"
                    @click="selectOpt(opt)"
                >
                    <span class="cs-item-main">
                        <i v-if="opt.color" class="cs-dot" :style="{ backgroundColor: opt.color }"></i>
                        <span>{{ opt.label }}</span>
                        <small v-if="opt.meta" class="cs-meta">{{ opt.meta }}</small>
                    </span>
                    <PhCheck
                        v-if="String(opt.value) === String(modelValue ?? '')"
                        size="14"
                        weight="bold"
                        class="cs-check"
                    />
                </button>
            </template>
            <div v-if="options.length === 0" class="cs-empty">Nenhuma opção disponível</div>
        </div>
    </div>
</template>

<style scoped>
.cs-root {
    position: relative;
    width: 100%;
    min-width: 0;
}

.cs-trigger {
    width: 100%;
    padding: 0.65rem 0.85rem;
    border-radius: 10px;
    border: 1px solid var(--border-color);
    background-color: var(--bg-input);
    color: var(--text-primary);
    font-family: inherit;
    font-size: 0.9rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    cursor: pointer;
    text-align: left;
    transition: border-color 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease;
}

.cs-root.compact .cs-trigger {
    padding: 0.5rem 0.75rem;
    font-size: 0.84rem;
    border-radius: 9px;
}

.cs-trigger.placeholder {
    color: var(--text-muted);
}

.cs-trigger:hover:not(:disabled) {
    border-color: rgba(148, 163, 184, 0.38);
}

.cs-root.open .cs-trigger {
    border-color: var(--primary-color);
    background-color: var(--bg-card);
    box-shadow: 0 0 0 3px var(--primary-subtle);
}

.cs-trigger:disabled {
    opacity: 0.55;
    cursor: not-allowed;
}

.cs-label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
}

.cs-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cs-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
    display: inline-block;
}

.cs-caret {
    color: var(--text-muted);
    flex-shrink: 0;
    transition: transform 0.18s ease, color 0.18s ease;
}

.cs-root.open .cs-caret {
    transform: rotate(180deg);
    color: var(--primary-color);
}

.cs-menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    right: 0;
    min-width: 190px;
    max-height: 240px;
    overflow-y: auto;
    background: var(--bg-card);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    padding: 5px;
    z-index: 200;
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.35);
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.cs-group-label {
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    padding: 6px 10px 3px;
}

.cs-item {
    width: 100%;
    padding: 0.52rem 0.68rem;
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

.cs-item:hover {
    background: var(--bg-elevated);
}

.cs-item.active {
    background: var(--primary-subtle);
    color: var(--primary-color);
    font-weight: 600;
}

.cs-item-main {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex-wrap: wrap;
}

.cs-meta {
    font-size: 0.72rem;
    color: var(--text-muted);
    font-weight: 500;
}

.cs-check {
    color: var(--primary-color);
    flex-shrink: 0;
}

.cs-empty {
    padding: 0.75rem;
    text-align: center;
    font-size: 0.8rem;
    color: var(--text-muted);
}
</style>
