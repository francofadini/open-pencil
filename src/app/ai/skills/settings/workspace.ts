import { computed, ref, shallowRef } from 'vue'

import { skillWorkspaces } from '../library'
import {
  removeWorkspaceSkill,
  shareSkillWithWorkspace,
  shareUploadWithWorkspace,
  type WorkspaceSkillOutcome
} from '../sharing'
import type { Skill, SkillWorkspace } from '../types'

/** What the last share or removal did, and where, for Settings to say. */
export interface WorkspaceSkillResult {
  action: 'shared' | 'removed'
  workspace: SkillWorkspace
  outcome: WorkspaceSkillOutcome
}

/**
 * Sharing skills with the signed-in accounts' Cloud workspaces from Settings › Skills: a skill
 * the person has, a picked file, a workspace skill's new version, or its removal. Only workspaces
 * the person edits or administers take skills.
 */
export function useWorkspaceSkillSharing() {
  /** The workspace a change is under way for, by key. */
  const busy = ref<string | null>(null)
  const result = shallowRef<WorkspaceSkillResult | null>(null)

  const targets = computed(() =>
    skillWorkspaces.value.filter((workspace) => workspace.role !== 'viewer')
  )

  async function run(
    action: WorkspaceSkillResult['action'],
    workspace: SkillWorkspace,
    change: () => Promise<WorkspaceSkillOutcome>
  ): Promise<boolean> {
    busy.value = workspace.key
    result.value = null
    try {
      const outcome = await change().catch((): WorkspaceSkillOutcome => ({
        ok: false,
        reason: 'failed'
      }))
      result.value = { action, workspace, outcome }
      return outcome.ok
    } finally {
      busy.value = null
    }
  }

  return {
    targets,
    busy,
    result,
    clear: () => {
      result.value = null
    },
    share: (skill: Skill, workspace: SkillWorkspace) =>
      run('shared', workspace, () => shareSkillWithWorkspace(skill, workspace)),
    /** A picked file, as a new skill or, with `name`, that skill's new version. */
    upload: (file: File, workspace: SkillWorkspace, name?: string) =>
      run('shared', workspace, () => shareUploadWithWorkspace(file, workspace, name)),
    remove: (skill: Skill) =>
      skill.workspace
        ? run('removed', skill.workspace, () => removeWorkspaceSkill(skill))
        : Promise.resolve(false)
  }
}
