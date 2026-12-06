<script setup lang="ts">
import { ToolbarButton, ToolbarSeparator } from 'reka-ui'
import IconDownload from '~icons/lucide/download'
import IconScan from '~icons/lucide/scan'

import { resolveEditorProfile } from '@open-pencil/core'
import { focusStyles } from '@open-pencil/theme'
import { useEditorCommands } from '@open-pencil/vue/editor/commands'
import { useMessages } from '@open-pencil/vue/i18n'

import { exportCurrentPage } from '@/app/cowork/export'
import { coworkToolbarCompact, coworkToolbarCramped, coworkToolbarUI } from '@/app/cowork/profile'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import ToolButton from '@/components/toolbar/ToolButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

/** cowork's toolbar end: zoom to fit, download the page as a picture, and present. */
const store = useEditorStore()
const { getCommand } = useEditorCommands()
const commands = useMessages('commands')
const slides = useMessages('slides')
const cowork = useMessages('panels/cowork')

async function download() {
  try {
    await exportCurrentPage(store)
  } catch (error) {
    console.error('[cowork] Export failed', error)
    toast.error(cowork.value.exportFailed)
  }
}

/**
 * A deck presents from the slide on the stage; a design or a board presents the frames selected,
 * else every frame on the page, and plays its design when it has none.
 */
function present() {
  if (resolveEditorProfile(store.state).filmstrip) {
    store.present(store.state.focusedSlideId)
    return
  }
  const page = store.graph.getNode(store.state.currentPageId)
  const frames = store.state.selectedIds.size > 0 ? store.state.selectedIds : (page?.childIds ?? [])
  if (!store.presentFrames(frames)) store.togglePlay()
}
</script>

<template>
  <ToolbarSeparator
    :class="[coworkToolbarCompact ? 'mx-0.5' : 'mx-1', 'my-1.5 w-px self-stretch bg-border']"
  />
  <Tip :label="commands.zoomToFit">
    <ToolButton
      data-test-id="cowork-zoom-fit"
      :icon="IconScan"
      :label="commands.zoomToFit"
      :ui="coworkToolbarUI"
      @click="getCommand('view.zoomFit').run()"
    />
  </Tip>
  <Tip :label="cowork.exportPicture">
    <ToolButton
      data-test-id="cowork-export"
      :icon="IconDownload"
      :label="cowork.exportPicture"
      :ui="coworkToolbarUI"
      @click="download"
    />
  </Tip>
  <ToolbarButton
    data-test-id="cowork-present"
    :class="[
      'ms-0.5 flex cursor-pointer items-center rounded-lg border-none bg-accent text-xs font-medium whitespace-nowrap text-on-accent transition-opacity hover:opacity-90',
      coworkToolbarCramped ? 'h-7' : 'h-8',
      coworkToolbarCompact ? 'gap-1 px-2' : 'gap-1.5 px-3',
      focusStyles.ring
    ]"
    @click="present"
  >
    <icon-lucide-play class="size-3.5" />
    {{ slides.present }}
  </ToolbarButton>
</template>
