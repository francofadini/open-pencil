import { skillsContract, type CloudAPIErrorCode } from '#cloud/contract'
import { skillTokenRoutes } from '#cloud/server/api/tokens'
import { grantReach, type SignedInProcedureContext } from '#cloud/server/tokens'
import { ORPCError } from '@orpc/client'
import { implement } from '@orpc/server'

import { WorkspaceForbiddenError, WorkspaceNotFoundError } from '../members'
import {
  WorkspaceSkillLimitError,
  WorkspaceSkillNotFoundError,
  type WorkspaceSkillService
} from './service'

/** The code a workspace skill's domain error answers with, or null for any other error. */
function skillErrorCode(error: unknown): CloudAPIErrorCode | null {
  if (error instanceof WorkspaceNotFoundError || error instanceof WorkspaceSkillNotFoundError) {
    return 'not_found'
  }
  if (error instanceof WorkspaceForbiddenError) return 'forbidden'
  if (error instanceof WorkspaceSkillLimitError) return 'skill_limit_reached'
  return null
}

async function skillErrors<T>(options: { next: () => Promise<T> }): Promise<T> {
  try {
    return await options.next()
  } catch (error) {
    const code = skillErrorCode(error)
    if (code) throw new ORPCError(code, { cause: error })
    throw error
  }
}

/** A workspace's skills, as the contract describes them, for the signed-in actor. */
export function createWorkspaceSkillProcedures(service: WorkspaceSkillService) {
  const routes = implement(skillsContract)
    .$context<SignedInProcedureContext>()
    .use(grantReach(skillTokenRoutes))
    .use(skillErrors)
  return routes.router({
    list: routes.list.handler(async ({ context, input }) => ({
      skills: await service.list(context.actor.userId, input.params.workspaceId)
    })),
    put: routes.put.handler(async ({ context, input }) => ({
      skill: await service.put(
        context.actor.userId,
        input.params.workspaceId,
        input.params.name,
        input.body
      )
    })),
    remove: routes.remove.handler(async ({ context, input }) => {
      await service.remove(context.actor.userId, input.params.workspaceId, input.params.name)
    })
  })
}
