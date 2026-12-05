import { compact } from 'es-toolkit'

import {
  removeCloudWorkspaceSkill,
  shareCloudWorkspaceSkill,
  type CloudSkillChangeFailure
} from '@/app/cloud/integration'

import { refreshWorkspaceSkills } from './library'
import { parseSkill } from './parse'
import { skillFromUpload, type SkillUploadFailure, type StoredSkillFile } from './sources/uploaded'
import type { Skill, SkillWorkspace } from './types'

/**
 * How sharing a skill with a workspace, or removing one, went: done, refused by the server or
 * out of its reach, a new version under another name, or a picked file that holds no skill.
 */
export type WorkspaceSkillOutcome =
  | { ok: true }
  | { ok: false; reason: CloudSkillChangeFailure | 'other-name' }
  | { ok: false; reason: 'upload'; upload: SkillUploadFailure }

/** A skill's text files besides SKILL.md; one that cannot be read as text is left out. */
async function readSkillFiles(skill: Skill): Promise<StoredSkillFile[]> {
  const files = await Promise.all(
    skill.files.map(async (path) => {
      try {
        return { path, content: await skill.readFile(path) }
      } catch {
        return null
      }
    })
  )
  return compact(files)
}

async function shareWith(
  workspace: SkillWorkspace,
  name: string,
  input: { description: string; skillFile: string; files: StoredSkillFile[] }
): Promise<WorkspaceSkillOutcome> {
  const change = await shareCloudWorkspaceSkill(workspace, name, input)
  if (change.ok) await refreshWorkspaceSkills()
  return change
}

/**
 * Shares a skill read from a folder, an upload, or another workspace with `workspace`, under its
 * own name, replacing the one the workspace has under it.
 */
export async function shareSkillWithWorkspace(
  skill: Skill,
  workspace: SkillWorkspace
): Promise<WorkspaceSkillOutcome> {
  if (skill.skillFile === undefined) return { ok: false, reason: 'rejected' }
  return shareWith(workspace, skill.name, {
    description: skill.description,
    skillFile: skill.skillFile,
    files: await readSkillFiles(skill)
  })
}

/**
 * Shares a picked file, a ZIP of a skill's folder or a SKILL.md, with a workspace, replacing the
 * skill it has under the same name. With `name`, the file must be that skill's new version.
 */
export async function shareUploadWithWorkspace(
  file: File,
  workspace: SkillWorkspace,
  name?: string
): Promise<WorkspaceSkillOutcome> {
  const upload = await skillFromUpload(file)
  if (!upload.ok) return { ok: false, reason: 'upload', upload }
  const { skill } = upload
  if (name !== undefined && skill.name !== name) return { ok: false, reason: 'other-name' }
  const parsed = parseSkill(skill.skillFile, skill.name)
  if (!parsed.ok) {
    return { ok: false, reason: 'upload', upload: { reason: 'invalid', error: parsed.error } }
  }
  return shareWith(workspace, skill.name, {
    description: parsed.skill.description,
    skillFile: skill.skillFile,
    files: skill.files
  })
}

/** Stops sharing a workspace's skill with its members. */
export async function removeWorkspaceSkill(skill: Skill): Promise<WorkspaceSkillOutcome> {
  if (!skill.workspace) return { ok: false, reason: 'not-found' }
  const change = await removeCloudWorkspaceSkill(skill.workspace, skill.name)
  if (change.ok) await refreshWorkspaceSkills()
  return change
}
