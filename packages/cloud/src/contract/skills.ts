import * as v from 'valibot'

/**
 * How long a workspace skill's name may be. The Agent Skills specification caps names at 64; a
 * skill that departs from it still loads in the editor, so the server takes a little more.
 */
export const WORKSPACE_SKILL_NAME_MAX_LENGTH = 128
/** How long its description may be: twice the specification's cap, for the same reason. */
export const WORKSPACE_SKILL_DESCRIPTION_MAX_LENGTH = 2048
/** How many files besides SKILL.md one skill may hold. */
export const WORKSPACE_SKILL_MAX_FILES = 100
/** How long a file's path inside the skill's folder may be. */
export const WORKSPACE_SKILL_PATH_MAX_LENGTH = 512
/** What one skill's text may add up to, SKILL.md and its other files together, in characters. */
export const WORKSPACE_SKILL_MAX_CHARACTERS = 2 * 1024 * 1024
/** How many skills one workspace may share. */
export const WORKSPACE_SKILL_LIMIT = 200

/**
 * A workspace skill's name, which a route names it by: the name its SKILL.md gives itself, so no
 * slash, and nothing a path would read as a folder.
 */
export const workspaceSkillNameSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(WORKSPACE_SKILL_NAME_MAX_LENGTH),
  v.excludes('/'),
  v.excludes('\\'),
  v.check((name) => name.trim() === name && name !== '.' && name !== '..', 'Invalid skill name')
)

/**
 * A path inside a skill's folder: relative, with no empty, current, or parent part, so the editor
 * never reads it as anything outside the skill.
 */
const workspaceSkillPathSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(WORKSPACE_SKILL_PATH_MAX_LENGTH),
  v.check(
    (path) =>
      path !== 'SKILL.md' &&
      path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..') &&
      !path.includes('\\'),
    'Invalid skill file path'
  )
)

/** A text file of a skill besides its SKILL.md, by its path inside the skill's folder. */
export const workspaceSkillFileSchema = v.object({
  path: workspaceSkillPathSchema,
  content: v.string()
})
export type WorkspaceSkillFile = v.InferOutput<typeof workspaceSkillFileSchema>

/** What an editor sends to share a skill with a workspace, or to replace the one so named. */
export const putWorkspaceSkillSchema = v.pipe(
  v.object({
    description: v.pipe(
      v.string(),
      v.trim(),
      v.minLength(1),
      v.maxLength(WORKSPACE_SKILL_DESCRIPTION_MAX_LENGTH)
    ),
    /** The SKILL.md as written, frontmatter and all, which the editor reads as it reads any. */
    skillFile: v.pipe(v.string(), v.minLength(1)),
    files: v.pipe(v.array(workspaceSkillFileSchema), v.maxLength(WORKSPACE_SKILL_MAX_FILES))
  }),
  v.check(
    (skill) => new Set(skill.files.map((file) => file.path)).size === skill.files.length,
    'Skill file paths must be unique'
  ),
  v.check(
    (skill) =>
      skill.files.reduce((total, file) => total + file.content.length, skill.skillFile.length) <=
      WORKSPACE_SKILL_MAX_CHARACTERS,
    'Skill is too large'
  )
)
export type PutWorkspaceSkillInput = v.InferOutput<typeof putWorkspaceSkillSchema>

/** A skill a workspace shares, which every member's editor offers its chat. */
export const workspaceSkillSchema = v.object({
  name: v.string(),
  description: v.string(),
  skillFile: v.string(),
  files: v.array(v.object({ path: v.string(), content: v.string() })),
  /** Who shared the version the workspace has; null once that account is gone. */
  updatedBy: v.nullable(v.object({ id: v.string(), name: v.string() })),
  createdAt: v.string(),
  updatedAt: v.string()
})
export type WorkspaceSkill = v.InferOutput<typeof workspaceSkillSchema>
