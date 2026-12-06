<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { canvasRootId } from '@open-pencil/core'
import { cycleSafeParent } from '@open-pencil/scene-graph/instances'
import { focusStyles } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import { askForBrandKitFile, brandKit, LOGO_NAME } from '@/app/cowork/brand-kit'
import { useEditorStore } from '@/app/editor/active-store'
import { useLibraryService } from '@/app/libraries'
import AssetThumbnail from '@/components/assets-panel/AssetThumbnail.vue'
import BrandKitLogo from '@/components/cowork/BrandKitLogo.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { ASSET_GRID_THUMBNAIL_SIZE } from '@/constants'

/**
 * cowork's Brand Kit tab: the colors, text styles, logos, and components of the project's Brand
 * Kit library alone, and a link to its own file, which cowork opens. A click on a logo or a
 * component places it on the design.
 */
const editor = useEditorStore()
const service = useLibraryService()
const cowork = useMessages('panels/cowork')
const inserting = ref<string | null>(null)

const assets = computed(() => {
  const kit = brandKit.value
  if (!kit) return []
  return service.enabledAssets.value.filter((entry) => entry.libraryId === kit.libraryId)
})
/** The kit's logos, by their names, shown apart from the rest of its components. */
const logos = computed(() => assets.value.filter((entry) => LOGO_NAME.test(entry.asset.name)))
const components = computed(() => assets.value.filter((entry) => !LOGO_NAME.test(entry.asset.name)))

onMounted(() => {
  void service.refresh(editor)
})

/** Places the component in the middle of the view, as the Assets panel does. */
async function insert(entry: (typeof assets.value)[number]) {
  if (inserting.value) return
  inserting.value = entry.asset.key
  try {
    const { componentId } = await service.materialize(
      editor,
      entry.libraryId,
      entry.revisionId,
      entry.asset.key
    )
    const component = editor.graph.getNode(componentId)
    if (!component) return
    const parentId = cycleSafeParent(
      editor.graph,
      editor.state.enteredContainerId ?? canvasRootId(editor.graph, editor.state),
      [componentId]
    )
    const center = editor.viewportCanvasCenter()
    const point = editor.screenToCanvas(center.x, center.y)
    const offset =
      parentId === editor.state.currentPageId
        ? { x: 0, y: 0 }
        : editor.graph.getAbsolutePosition(parentId)
    editor.createInstanceFromComponent(
      componentId,
      point.x - offset.x - component.width / 2,
      point.y - offset.y - component.height / 2,
      parentId
    )
    editor.requestRender()
  } finally {
    inserting.value = null
  }
}
</script>

<template>
  <section
    data-test-id="cowork-brand-kit"
    class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-3 text-xs text-surface"
  >
    <template v-if="brandKit">
      <button
        type="button"
        data-test-id="cowork-open-brand-kit"
        :class="[
          'flex cursor-pointer items-center gap-1 self-start border-none bg-transparent p-0 text-xs text-muted hover:text-surface',
          focusStyles.ring
        ]"
        @click="askForBrandKitFile()"
      >
        {{ cowork.openBrandKit }}
        <icon-lucide-external-link class="size-3" />
      </button>

      <section v-if="brandKit.colors.length > 0">
        <h2 class="mb-2 text-2xs font-semibold text-muted">{{ cowork.colors }}</h2>
        <ul class="grid grid-cols-[repeat(auto-fill,minmax(3rem,1fr))] gap-x-1 gap-y-2">
          <Tip
            v-for="color in brandKit.colors"
            :key="color.name"
            as-child
            :label="`${color.name} ${color.hex}`"
          >
            <li class="flex min-w-0 flex-col items-center gap-1">
              <span
                class="size-7 rounded-full border border-border"
                :style="{ background: color.hex }"
              />
              <span class="w-full truncate text-center text-3xs text-muted">
                {{ color.name.split('/').at(-1) }}
              </span>
            </li>
          </Tip>
        </ul>
      </section>

      <section v-if="brandKit.texts.length > 0 || brandKit.fonts.length > 0">
        <h2 class="mb-2 text-2xs font-semibold text-muted">{{ cowork.text }}</h2>
        <ul class="flex flex-col gap-1.5">
          <li
            v-for="text in brandKit.texts"
            :key="text.name"
            class="flex items-baseline justify-between gap-2"
          >
            <span class="truncate" :style="{ fontFamily: text.fontFamily }">{{ text.name }}</span>
            <span class="shrink-0 text-3xs text-muted">{{ text.fontFamily }}</span>
          </li>
          <!-- A kit without text styles shows its text layers' families, the largest for titles. -->
          <template v-if="brandKit.texts.length === 0">
            <li
              v-for="(family, index) in brandKit.fonts"
              :key="family"
              class="flex items-baseline justify-between gap-2"
            >
              <span class="truncate" :style="{ fontFamily: family }">
                {{ [cowork.titles, cowork.bodyText][index] ?? family }}
              </span>
              <span v-if="index < 2" class="shrink-0 text-3xs text-muted">{{ family }}</span>
            </li>
          </template>
        </ul>
      </section>

      <section v-if="logos.length > 0">
        <h2 class="mb-2 text-2xs font-semibold text-muted">{{ cowork.logo }}</h2>
        <div class="flex flex-wrap gap-2">
          <Tip v-for="entry in logos" :key="entry.asset.key" :label="entry.asset.name">
            <button
              type="button"
              data-test-id="cowork-brand-kit-logo"
              :aria-busy="inserting === entry.asset.key"
              :aria-label="`${cowork.insertComponent}: ${entry.asset.name}`"
              :class="[
                'flex h-12 max-w-full min-w-12 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-border bg-hover px-2 py-1.5',
                focusStyles.ring
              ]"
              @click="insert(entry)"
            >
              <BrandKitLogo :png="entry.asset.thumbnail" :alt="entry.asset.name" />
            </button>
          </Tip>
        </div>
      </section>

      <section v-if="components.length > 0">
        <h2 class="mb-2 text-2xs font-semibold text-muted">{{ cowork.components }}</h2>
        <div class="grid grid-cols-2 gap-2">
          <button
            v-for="entry in components"
            :key="entry.asset.key"
            type="button"
            data-test-id="cowork-brand-kit-component"
            :aria-busy="inserting === entry.asset.key"
            :aria-label="`${cowork.insertComponent}: ${entry.asset.name}`"
            :class="[
              'flex min-w-0 cursor-pointer flex-col items-start gap-1 border-none bg-transparent p-0 text-start text-xs text-surface',
              focusStyles.ring
            ]"
            @click="insert(entry)"
          >
            <span
              class="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-md bg-hover"
            >
              <AssetThumbnail
                :png="entry.asset.thumbnail"
                :alt="entry.asset.name"
                :size="ASSET_GRID_THUMBNAIL_SIZE"
              />
            </span>
            <span class="w-full truncate">{{ entry.asset.name }}</span>
          </button>
        </div>
      </section>
    </template>
    <div v-else data-test-id="cowork-no-brand-kit" class="flex flex-col gap-1 text-muted">
      <p>{{ cowork.noBrandKit }}</p>
      <p>{{ cowork.noBrandKitHint }}</p>
    </div>
  </section>
</template>
