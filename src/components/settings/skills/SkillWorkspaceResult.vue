<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { WorkspaceSkillResult } from '@/app/ai/skills/settings/workspace'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

import { useSkillMessages } from './messages'

/** What sharing a skill with a workspace, or removing it, came to. */
const { result } = defineProps<{ result: WorkspaceSkillResult }>()

const shared = useMessages('ai/workspace-skills')
const messages = useSkillMessages()

const workspace = computed(() => result.workspace.name)
const heading = computed(() => {
  if (result.outcome.ok) return shared.value.skillsShared({ workspace: workspace.value })
  return result.action === 'removed'
    ? shared.value.skillsRemoveFailed({ workspace: workspace.value })
    : shared.value.skillsShareFailed({ workspace: workspace.value })
})
</script>

<template>
  <AppAlert
    :tone="result.outcome.ok ? 'success' : 'error'"
    :heading="heading"
    :description="messages.workspaceFailure(result.outcome) || undefined"
  />
</template>
