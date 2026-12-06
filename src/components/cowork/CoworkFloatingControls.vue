<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import { coworkPanelHidden } from '@/app/cowork/profile'
import { useEditorStore } from '@/app/editor/active-store'
import CoworkHistoryButtons from '@/components/cowork/CoworkHistoryButtons.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

/** What floats over the canvas's top left while cowork's left panel is hidden. */
const cowork = useMessages('panels/cowork')
const chip = 'rounded-full border border-border bg-panel shadow-(--floating-bar-shadow)'
const store = useEditorStore()

/** Brings the panel back, also after the whole interface was hidden with its shortcut. */
function showPanel() {
  coworkPanelHidden.value = false
  store.state.showUI = true
}
</script>

<template>
  <div
    data-canvas-obstacle
    data-test-id="cowork-floating-controls"
    class="absolute inset-s-8 top-8 z-10 flex gap-1.5"
  >
    <IconButton
      data-test-id="cowork-show-panel"
      size="sm"
      :class="chip"
      :label="cowork.showPanel"
      side="bottom"
      @click="showPanel"
    >
      <icon-lucide-panel-left-open class="size-3.5" />
    </IconButton>
    <div :class="['flex', chip]">
      <CoworkHistoryButtons size="sm" />
    </div>
  </div>
</template>
