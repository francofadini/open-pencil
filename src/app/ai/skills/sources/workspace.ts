import { partition } from 'es-toolkit'

import type { CloudWorkspaceSkills, WorkspaceSkill } from '@/app/cloud/integration'

import { isSkill, skillFromFolder } from '../folder'
import type { SkillScan, SkillWorkspace } from '../types'

/** The skills a workspace shares, as the chat reads them; each is named by its own name. */
export function skillsFromWorkspace(
  workspace: SkillWorkspace,
  shared: readonly WorkspaceSkill[]
): SkillScan {
  const [skills, problems] = partition(
    shared.map((entry) =>
      skillFromFolder({
        source: 'workspace',
        // The name it was shared under stands in for a folder, as an upload's does.
        folder: entry.name,
        location: `${workspace.host}/${workspace.name}/${entry.name}`,
        workspace,
        skillFile: entry.skillFile,
        files: entry.files.map((file) => file.path),
        readFile: async (path) => {
          const file = entry.files.find((candidate) => candidate.path === path)
          if (!file) throw new Error(`"${path}" is not in the skill.`)
          return file.content
        }
      })
    ),
    isSkill
  )
  return { skills, problems }
}

/** What the last read of each workspace found, kept for one that cannot be read this time. */
export interface WorkspaceSkillsRead {
  workspaces: SkillWorkspace[]
  scan: SkillScan
}

/**
 * The workspaces' skills from this read, a workspace that failed keeping what `previous` found
 * of it, so a server briefly out of reach does not take its skills from the chat.
 */
export function workspaceSkillsRead(
  read: readonly CloudWorkspaceSkills[],
  previous: SkillScan
): WorkspaceSkillsRead {
  const scans = read.map((entry): SkillScan => {
    if (entry.ok) return skillsFromWorkspace(entry.workspace, entry.skills)
    const kept = (candidate: { workspace?: SkillWorkspace }) =>
      candidate.workspace?.key === entry.workspace.key
    return {
      skills: previous.skills.filter(kept),
      problems: previous.problems.filter(kept)
    }
  })
  return {
    workspaces: read.map((entry) => entry.workspace),
    scan: {
      skills: scans.flatMap((scan) => scan.skills),
      problems: scans.flatMap((scan) => scan.problems)
    }
  }
}
