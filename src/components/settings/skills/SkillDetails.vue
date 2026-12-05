<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { SelectedSkill } from '@/app/ai/skills/settings/use'
import type { WorkspaceSkillResult } from '@/app/ai/skills/settings/workspace'
import type { SkillWorkspace } from '@/app/ai/skills/types'
import MarkdownContent from '@/components/markdown/MarkdownContent.vue'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

import { useSkillMessages } from './messages'
import SkillWorkspaceResult from './SkillWorkspaceResult.vue'

const {
  entry,
  shareTargets = [],
  busyWorkspace = null,
  result = null
} = defineProps<{
  entry: SelectedSkill
  /** The workspaces the person may share skills with. */
  shareTargets?: readonly SkillWorkspace[]
  /** The workspace a share or removal is under way for, by key. */
  busyWorkspace?: string | null
  result?: WorkspaceSkillResult | null
}>()

const emit = defineEmits<{
  done: []
  remove: []
  'set-enabled': [enabled: boolean]
  share: [workspace: SkillWorkspace]
  update: []
}>()

const ai = useMessages('ai')
const shared = useMessages('ai/workspace-skills')
const common = useMessages('common')
const messages = useSkillMessages()

const skill = computed(() => entry.skill)
const uploaded = computed(() => skill.value.source === 'openpencil')
/** Skills read from a folder or a workspace say where; uploads and built-in skills cannot. */
const located = computed(() => !uploaded.value && skill.value.source !== 'builtin')
/** A workspace's skill its editors and administrators may update or remove. */
const editsWorkspace = computed(() => {
  const role = skill.value.workspace?.role
  return role !== undefined && role !== 'viewer'
})
/** Workspaces it can go to: any the person shares with, but the one it came from. */
const targets = computed(() =>
  skill.value.skillFile === undefined
    ? []
    : shareTargets.filter((workspace) => workspace.key !== skill.value.workspace?.key)
)
const useDescription = computed(() => {
  if (entry.untrusted) return ai.value.skillsFolderUntrusted
  if (!entry.sourceEnabled) {
    return skill.value.workspace ? shared.value.skillsWorkspaceOff : ai.value.skillsSourceOff
  }
  if (entry.shadowed) return ai.value.skillsShadowed
  return ai.value.skillsUseDescription
})
</script>

<template>
  <SettingsPage data-test-id="settings-skill-details">
    <div class="flex flex-col gap-6">
      <SettingsSection>
        <template #title>{{ skill.name }}</template>
        <template #description>{{ skill.description }}</template>
        <SettingsGroup>
          <SettingsRow as="label" :label="ai.skillsUse" :description="useDescription">
            <AppSwitch
              :model-value="entry.enabled"
              :label="ai.skillsUse"
              :disabled="!entry.sourceEnabled"
              @update:model-value="emit('set-enabled', $event)"
            />
          </SettingsRow>
          <SettingsRow v-if="located" :label="ai.skillsLocation">
            <code class="text-2xs break-all text-muted">{{ skill.location }}</code>
          </SettingsRow>
          <SettingsRow v-if="skill.files.length" :label="ai.skillsFiles">
            <template #description>
              <ul class="mt-1 flex flex-col gap-0.5">
                <li v-for="file in skill.files" :key="file">
                  <code class="text-2xs break-all text-muted">{{ file }}</code>
                </li>
              </ul>
            </template>
          </SettingsRow>
          <SettingsRow v-if="editsWorkspace" :label="shared.skillsUpdateFromFile">
            <AppButton
              size="xs"
              variant="outline"
              data-test-id="settings-skill-update-from-file"
              :loading="busyWorkspace === skill.workspace?.key"
              @click="emit('update')"
            >
              <template #leading><icon-lucide-upload class="size-3.5" /></template>
              {{ shared.skillsUpdateFromFile }}
            </AppButton>
          </SettingsRow>
        </SettingsGroup>
        <AppAlert v-if="skill.warnings.length" tone="warning" :heading="ai.skillsWarnings">
          <ul class="flex flex-col gap-0.5">
            <li v-for="warning in skill.warnings" :key="warning">
              {{ messages.warning(warning) }}
            </li>
          </ul>
        </AppAlert>
      </SettingsSection>
      <SettingsSection v-if="targets.length">
        <template #title>{{ shared.skillsShareTitle }}</template>
        <template #description>{{ shared.skillsShareDescription }}</template>
        <SettingsGroup>
          <SettingsRow
            v-for="workspace in targets"
            :key="workspace.key"
            :label="workspace.name"
            :description="workspace.host"
          >
            <AppButton
              size="xs"
              variant="outline"
              data-test-id="settings-skill-share"
              :loading="busyWorkspace === workspace.key"
              :disabled="busyWorkspace !== null"
              @click="emit('share', workspace)"
            >
              <template #leading><icon-lucide-share-2 class="size-3.5" /></template>
              {{ shared.skillsShareWith({ workspace: workspace.name }) }}
            </AppButton>
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
      <SkillWorkspaceResult v-if="result" :result="result" />
      <SettingsSection>
        <template #title>{{ ai.skillsInstructions }}</template>
        <div class="rounded border border-border px-4 py-3">
          <MarkdownContent :content="skill.instructions" />
        </div>
      </SettingsSection>
    </div>
    <template v-if="uploaded || editsWorkspace" #footer-start>
      <AppButton color="error" variant="link" @click="emit('remove')">{{
        editsWorkspace ? shared.skillsRemoveFromWorkspace : ai.skillsDelete
      }}</AppButton>
    </template>
    <template #footer>
      <AppButton color="primary" variant="solid" @click="emit('done')">{{ common.done }}</AppButton>
    </template>
  </SettingsPage>
</template>
