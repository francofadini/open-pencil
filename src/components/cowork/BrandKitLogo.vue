<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import { computed } from 'vue'

/** A Brand Kit logo as its library drew it, as wide as it is, never cropped. */
const { png, alt } = defineProps<{ png?: Uint8Array; alt: string }>()

const url = useObjectUrl(
  computed(() => (png ? new Blob([new Uint8Array(png)], { type: 'image/png' }) : null))
)
</script>

<template>
  <img
    v-if="url"
    :src="url"
    :alt="alt"
    class="max-h-full max-w-full object-contain"
    draggable="false"
  />
  <icon-lucide-component v-else class="size-4 text-component" />
</template>
