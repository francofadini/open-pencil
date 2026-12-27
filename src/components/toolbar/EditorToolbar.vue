<script setup lang="ts">
import { computed } from 'vue'

import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'
import { ToolbarRoot } from '@open-pencil/vue/primitives/Toolbar'

import { COWORK_DOCK_CORNER, COWORK_DOCK_FIT_ROOM, coworkChatDock } from '@/app/cowork/dock'
import { coworkProfile, coworkToolbarUI } from '@/app/cowork/profile'
import { useEditorStore } from '@/app/editor/active-store'
import { useToolbarCanvasRoom, type ToolbarDock } from '@/app/editor/toolbar/dock'
import { appPreferences, updateToolbarDock } from '@/app/settings/preferences/store'
import CoworkToolbarActions from '@/components/cowork/CoworkToolbarActions.vue'
import { toolIcons } from '@/components/icons'
import { useToolbarContents } from '@/components/toolbar/contents'
import DesktopToolbar from '@/components/toolbar/DesktopToolbar.vue'
import MobileToolbar from '@/components/toolbar/MobileToolbar.vue'
import ToolbarAction from '@/components/toolbar/ToolbarAction.vue'
import ToolbarContextMenu from '@/components/toolbar/ToolbarContextMenu.vue'
import { useMenuUI } from '@/components/ui/menu/menu'

/** A phone's toolbar sits along the bottom, wherever the desktop one is docked. */
const PHONE_DOCK: Readonly<ToolbarDock> = { side: 'bottom', align: 'center' }

const store = useEditorStore()
const { isMobile } = useViewportKind()
const { toolLabels, toolShortcuts, items, tools, actions, hiddenActions, customizable } =
  useToolbarContents(store)

useToolbarCanvasRoom(
  store,
  () => (isMobile.value ? PHONE_DOCK : appPreferences.value.toolbarDock),
  coworkChatDock ? COWORK_DOCK_FIT_ROOM : undefined
)

const flyoutMenuCls = useMenuUI({ content: 'min-w-32' })
const toolbarUI = computed(() => ({
  flyoutContent: flyoutMenuCls.content,
  ...(coworkProfile ? coworkToolbarUI.value : {})
}))
</script>

<template>
  <ToolbarRoot
    v-slot="{ activeTool, flyoutSelections, actions: toolbar }"
    :tools="tools"
    :side="appPreferences.toolbarDock.side"
    :align="appPreferences.toolbarDock.align"
    @update:side="updateToolbarDock({ side: $event })"
    @update:align="updateToolbarDock({ align: $event })"
  >
    <ToolbarContextMenu :disabled="!customizable" :dockable="!isMobile">
      <DesktopToolbar
        v-if="!isMobile"
        :items="items"
        :active-tool="activeTool"
        :flyout-selections="flyoutSelections"
        :tool-icons="toolIcons"
        :tool-labels="toolLabels"
        :tool-shortcuts="toolShortcuts"
        :side="appPreferences.toolbarDock.side"
        :align="appPreferences.toolbarDock.align"
        :ui="toolbarUI"
        @set-tool="toolbar.setTool"
      >
        <template #action="{ action, side, align }">
          <ToolbarAction :action="action" :side="side" :align="align" :ui="toolbarUI" />
        </template>
        <template v-if="coworkProfile" #end>
          <CoworkToolbarActions />
        </template>
        <template #hidden="{ side, align }">
          <ToolbarAction
            v-for="action in hiddenActions"
            :key="action"
            :action="action"
            anchored
            :side="side"
            :align="align"
          />
        </template>
      </DesktopToolbar>

      <MobileToolbar
        v-else
        :tools="tools"
        :active-tool="activeTool"
        :flyout-selections="flyoutSelections"
        :tool-icons="toolIcons"
        :tool-labels="toolLabels"
        :tool-shortcuts="toolShortcuts"
        :ui="toolbarUI"
        :tools-only="coworkProfile"
        :corner="coworkChatDock ? COWORK_DOCK_CORNER : undefined"
        @set-tool="toolbar.setTool"
      >
        <template v-if="!coworkProfile" #end>
          <ToolbarAction
            v-for="action in actions"
            :key="action"
            :action="action"
            mobile
            :ui="toolbarUI"
          />
          <ToolbarAction v-for="action in hiddenActions" :key="action" :action="action" anchored />
        </template>
      </MobileToolbar>
    </ToolbarContextMenu>
  </ToolbarRoot>
</template>
