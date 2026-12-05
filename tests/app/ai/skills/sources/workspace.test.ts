import { describe, expect, test } from 'bun:test'

import {
  enabledSkillsFrom,
  skillPreferenceKey,
  type SkillPreferences
} from '@/app/ai/skills/preferences'
import { BUILT_IN_SKILLS } from '@/app/ai/skills/sources/builtin'
import { skillsFromWorkspace, workspaceSkillsRead } from '@/app/ai/skills/sources/workspace'
import type { SkillWorkspace } from '@/app/ai/skills/types'
import type { WorkspaceSkill } from '@/app/cloud/integration'

import { skillFixture } from '#tests/helpers/chat/skills'

const studio: SkillWorkspace = {
  key: 'server-1/workspace-1',
  serverId: 'server-1',
  workspaceId: 'workspace-1',
  name: 'Studio',
  host: 'cloud.example.com',
  role: 'editor'
}
const agency: SkillWorkspace = { ...studio, key: 'server-1/workspace-2', name: 'Agency' }

const none: SkillPreferences = { sources: {}, skills: {}, trustedFolders: {}, pickedSources: {} }

function shared(overrides: Partial<WorkspaceSkill> = {}): WorkspaceSkill {
  const name = overrides.name ?? 'brand-voice'
  return {
    name,
    description: 'Write in the brand voice.',
    skillFile: `---\nname: ${name}\ndescription: Write in the brand voice.\n---\nBe brief.`,
    files: [{ path: 'references/tone.md', content: 'Warm, never cute.' }],
    updatedBy: { id: 'alice', name: 'Alice' },
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides
  }
}

describe('skillsFromWorkspace', () => {
  test('reads a shared skill and its files as the chat reads any skill', async () => {
    const { skills, problems } = skillsFromWorkspace(studio, [shared()])
    expect(problems).toEqual([])
    const [skill] = skills
    expect(skill).toMatchObject({
      name: 'brand-voice',
      source: 'workspace',
      workspace: studio,
      location: 'cloud.example.com/Studio/brand-voice',
      instructions: 'Be brief.',
      files: ['references/tone.md']
    })
    expect(await skill?.readFile('references/tone.md')).toBe('Warm, never cute.')
    expect(skill?.readFile('missing.md')).rejects.toThrow()
  })

  test('lists a SKILL.md that cannot be read as a problem of its workspace', () => {
    const { skills, problems } = skillsFromWorkspace(studio, [
      shared({ skillFile: 'no frontmatter' })
    ])
    expect(skills).toEqual([])
    expect(problems).toMatchObject([{ source: 'workspace', workspace: studio }])
  })
})

describe('workspaceSkillsRead', () => {
  test('keeps what the last read found of a workspace that could not be read now', () => {
    const before = workspaceSkillsRead(
      [
        { workspace: studio, ok: true, skills: [shared()] },
        { workspace: agency, ok: true, skills: [shared({ name: 'pitch' })] }
      ],
      { skills: [], problems: [] }
    )
    const after = workspaceSkillsRead(
      [
        { workspace: studio, ok: false },
        { workspace: agency, ok: true, skills: [] }
      ],
      before.scan
    )
    expect(after.workspaces).toEqual([studio, agency])
    expect(after.scan.skills.map((skill) => [skill.workspace?.name, skill.name])).toEqual([
      ['Studio', 'brand-voice']
    ])
  })

  test('has nothing when no server is signed in', () => {
    expect(workspaceSkillsRead([], { skills: [], problems: [] })).toEqual({
      workspaces: [],
      scan: { skills: [], problems: [] }
    })
  })
})

describe('workspace skills in the chat', () => {
  test('are on by default, each workspace switched apart', () => {
    const [studioSkill] = skillsFromWorkspace(studio, [shared()]).skills
    const [agencySkill] = skillsFromWorkspace(agency, [shared({ name: 'pitch' })]).skills
    const skills = [studioSkill, agencySkill].filter((skill) => skill !== undefined)
    expect(enabledSkillsFrom(skills, none)).toEqual(skills)
    expect(
      enabledSkillsFrom(skills, { ...none, sources: { [`workspace/${studio.key}`]: false } })
    ).toEqual(skills.slice(1))
    expect(skills.map(skillPreferenceKey)).toEqual([
      'workspace/server-1/workspace-1/brand-voice',
      'workspace/server-1/workspace-2/pitch'
    ])
  })

  test('give way to the user’s own skill of the same name, and win over built-in ones', () => {
    const [workspaceSkill] = skillsFromWorkspace(studio, [
      shared(),
      shared({
        name: 'design-to-code',
        skillFile: '---\nname: design-to-code\ndescription: Our way.\n---\nUse Vue.'
      })
    ]).skills
    const [teamCodegen] = skillsFromWorkspace(studio, [
      shared({
        name: 'design-to-code',
        skillFile: '---\nname: design-to-code\ndescription: Our way.\n---\nUse Vue.'
      })
    ]).skills
    const own = skillFixture({ name: 'brand-voice', source: 'openpencil' })
    // In the order the library reads sources: the user's, the workspaces', then built in.
    const ordered = [own, workspaceSkill, teamCodegen, ...BUILT_IN_SKILLS].filter(
      (skill) => skill !== undefined
    )
    const offered = enabledSkillsFrom(ordered, none)
    expect(offered).toContain(own)
    expect(offered).not.toContain(workspaceSkill)
    expect(offered).toContain(teamCodegen)
    expect(offered.filter((skill) => skill.name === 'design-to-code')).toEqual(
      teamCodegen ? [teamCodegen] : []
    )
  })
})
