import {
  WORKSPACE_SKILL_LIMIT,
  type PutWorkspaceSkillInput,
  type WorkspaceRole,
  type WorkspaceSkill
} from '#cloud/contract'
import { userIdText, type CloudDatabase } from '#cloud/server/db'
import { CURRENT_TIMESTAMP, lockForTransaction } from '#cloud/server/db/expressions'
import type { Kysely, Transaction } from 'kysely'

import { WorkspaceForbiddenError, WorkspaceNotFoundError } from '../members'

/** The workspace already shares as many skills as one may. */
export class WorkspaceSkillLimitError extends Error {
  override readonly name = 'WorkspaceSkillLimitError'
}

/** No skill of that name in the workspace. */
export class WorkspaceSkillNotFoundError extends Error {
  override readonly name = 'WorkspaceSkillNotFoundError'
}

type SkillDatabase = Kysely<CloudDatabase> | Transaction<CloudDatabase>

/** Editors and administrators share skills; viewers only read them. */
const SHARES_SKILLS: ReadonlySet<WorkspaceRole> = new Set(['editor', 'admin'])

function toISOString(value: Date | string): string {
  return new Date(value).toISOString()
}

function skillsOf(database: SkillDatabase, workspaceId: string) {
  return database
    .selectFrom('workspaceSkill')
    .leftJoin('user', (join) => join.onRef(userIdText, '=', 'workspaceSkill.updatedBy'))
    .select([
      'workspaceSkill.name',
      'workspaceSkill.description',
      'workspaceSkill.skillFile',
      'workspaceSkill.files',
      'workspaceSkill.updatedBy',
      'workspaceSkill.createdAt',
      'workspaceSkill.updatedAt',
      'user.name as updatedByName'
    ])
    .where('workspaceSkill.workspaceId', '=', workspaceId)
}

type SkillRow = Awaited<ReturnType<ReturnType<typeof skillsOf>['executeTakeFirstOrThrow']>>

function skillOf(row: SkillRow): WorkspaceSkill {
  return {
    name: row.name,
    description: row.description,
    skillFile: row.skillFile,
    files: row.files,
    updatedBy: row.updatedByName === null ? null : { id: row.updatedBy, name: row.updatedByName },
    createdAt: toISOString(row.createdAt),
    updatedAt: toISOString(row.updatedAt)
  }
}

/**
 * The skills a workspace shares with its members' editors. Anyone in the workspace reads them;
 * editors and administrators share, replace, and remove them. A workspace the account is not in
 * is not found, so its ID tells nothing.
 */
export function createWorkspaceSkillService(database: Kysely<CloudDatabase>) {
  async function role(
    executor: SkillDatabase,
    userId: string,
    workspaceId: string
  ): Promise<WorkspaceRole> {
    const member = await executor
      .selectFrom('workspaceMember')
      .select('role')
      .where('workspaceId', '=', workspaceId)
      .where('userId', '=', userId)
      .executeTakeFirst()
    if (!member) throw new WorkspaceNotFoundError()
    return member.role
  }

  async function requireSharer(executor: SkillDatabase, userId: string, workspaceId: string) {
    if (!SHARES_SKILLS.has(await role(executor, userId, workspaceId))) {
      throw new WorkspaceForbiddenError()
    }
  }

  return {
    /** The workspace's skills, by name. */
    async list(userId: string, workspaceId: string): Promise<WorkspaceSkill[]> {
      await role(database, userId, workspaceId)
      const rows = await skillsOf(database, workspaceId).orderBy('workspaceSkill.name').execute()
      return rows.map(skillOf)
    },

    /** Shares a skill under `name`, replacing the one the workspace has under it. */
    async put(
      userId: string,
      workspaceId: string,
      name: string,
      input: PutWorkspaceSkillInput
    ): Promise<WorkspaceSkill> {
      return database.transaction().execute(async (transaction) => {
        await requireSharer(transaction, userId, workspaceId)
        // Shares to one workspace take turns, so two at once never pass its limit together.
        await lockForTransaction(transaction, `workspace-skills:${workspaceId}`)
        const existing = await transaction
          .selectFrom('workspaceSkill')
          .select('name')
          .where('workspaceId', '=', workspaceId)
          .where('name', '=', name)
          .executeTakeFirst()
        if (!existing) {
          const { count } = await transaction
            .selectFrom('workspaceSkill')
            .select((eb) => eb.fn.countAll<string>().as('count'))
            .where('workspaceId', '=', workspaceId)
            .executeTakeFirstOrThrow()
          if (Number(count) >= WORKSPACE_SKILL_LIMIT) throw new WorkspaceSkillLimitError()
        }
        const files = JSON.stringify(input.files)
        await transaction
          .insertInto('workspaceSkill')
          .values({
            workspaceId,
            name,
            description: input.description,
            skillFile: input.skillFile,
            files,
            createdBy: userId,
            updatedBy: userId
          })
          .onConflict((conflict) =>
            conflict.columns(['workspaceId', 'name']).doUpdateSet({
              description: input.description,
              skillFile: input.skillFile,
              files,
              updatedBy: userId,
              updatedAt: CURRENT_TIMESTAMP
            })
          )
          .execute()
        return skillOf(
          await skillsOf(transaction, workspaceId)
            .where('workspaceSkill.name', '=', name)
            .executeTakeFirstOrThrow()
        )
      })
    },

    /** Stops sharing the skill named `name`. */
    async remove(userId: string, workspaceId: string, name: string): Promise<void> {
      await requireSharer(database, userId, workspaceId)
      const result = await database
        .deleteFrom('workspaceSkill')
        .where('workspaceId', '=', workspaceId)
        .where('name', '=', name)
        .executeTakeFirst()
      if (Number(result.numDeletedRows) === 0) throw new WorkspaceSkillNotFoundError()
    }
  }
}

export type WorkspaceSkillService = ReturnType<typeof createWorkspaceSkillService>
