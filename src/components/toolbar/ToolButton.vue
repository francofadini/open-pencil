<script setup lang="ts">
import { ToolbarButton } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'
import type { Component } from 'vue'

import type { ToolbarUI } from '@/components/toolbar/types'
import toolbarTheme from '@/theme/toolbar'

interface ToolButtonProps {
  icon: Component
  label: string
  active?: boolean
  mobile?: boolean
  ui?: ToolbarUI
}

const { icon, label, active = false, mobile = false, ui } = defineProps<ToolButtonProps>()
const toolbar = tv(toolbarTheme)
const styles = computed(() => toolbar({ active, mobile }))

// The click goes on with its event, so a menu trigger wrapped around the button can read it.
const emit = defineEmits<{
  click: [event: MouseEvent]
}>()
</script>

<template>
  <ToolbarButton
    :aria-pressed="active"
    :data-active="active || undefined"
    :data-mobile="mobile || undefined"
    :aria-label="label"
    :class="styles.button({ class: ui?.button })"
    @click="emit('click', $event)"
  >
    <component :is="icon" :class="styles.icon({ class: ui?.icon })" />
  </ToolbarButton>
</template>
