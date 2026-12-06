<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import { coworkPanelHidden } from '@/app/cowork/profile'
import CoworkHistoryButtons from '@/components/cowork/CoworkHistoryButtons.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

/** The top of cowork's left panel, in place of the app menu: hide the panel, undo, and redo. */
const cowork = useMessages('panels/cowork')
</script>

<template>
  <div
    data-test-id="cowork-panel-header"
    class="flex shrink-0 items-center gap-0.5 border-b border-border px-1.5 py-1.5"
  >
    <IconButton
      data-test-id="cowork-hide-panel"
      :label="cowork.hidePanel"
      side="bottom"
      @click="coworkPanelHidden = true"
    >
      <icon-lucide-panel-left-close class="size-3.5" />
    </IconButton>
    <div class="flex-1" />
    <CoworkHistoryButtons />
  </div>
</template>
