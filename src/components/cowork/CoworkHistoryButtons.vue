<script setup lang="ts">
import { useEditorCommands } from '@open-pencil/vue/editor/commands'
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'

/**
 * Undo and redo, for cowork's panel header and, each with its own `buttonClass`, for the controls
 * that float when the panel is hidden.
 */
const { size = 'xs', buttonClass } = defineProps<{ size?: 'xs' | 'sm'; buttonClass?: string }>()
const { getCommand } = useEditorCommands()
const commands = useMessages('commands')
const undo = getCommand('edit.undo')
const redo = getCommand('edit.redo')
</script>

<template>
  <IconButton
    data-test-id="cowork-undo"
    :size="size"
    :class="buttonClass"
    :label="commands.undo"
    side="bottom"
    :disabled="!undo.enabled.value"
    @click="undo.run()"
  >
    <icon-lucide-undo-2 class="size-3.5" />
  </IconButton>
  <IconButton
    data-test-id="cowork-redo"
    :size="size"
    :class="buttonClass"
    :label="commands.redo"
    side="bottom"
    :disabled="!redo.enabled.value"
    @click="redo.run()"
  >
    <icon-lucide-redo-2 class="size-3.5" />
  </IconButton>
</template>
