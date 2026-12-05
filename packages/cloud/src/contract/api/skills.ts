import { oc } from '@orpc/contract'
import * as v from 'valibot'

import { putWorkspaceSkillSchema, workspaceSkillNameSchema, workspaceSkillSchema } from '../skills'
import { SKILL_ERRORS } from './errors'
import { uuidParamSchema, workspaceParamsSchema } from './params'
import { at } from './route'

const route = oc.errors(SKILL_ERRORS)

const skillParamsSchema = v.object({
  workspaceId: uuidParamSchema,
  name: workspaceSkillNameSchema
})

/**
 * A workspace's agent skills: SKILL.md folders its editors and administrators shared, which
 * every member's editor offers its chat. Viewers read them; only editors and administrators
 * share, replace, or remove one.
 */
export const skillsContract = {
  list: route
    .meta(at('GET', '/workspaces/{workspaceId}/skills'))
    .input(v.object({ params: workspaceParamsSchema }))
    .output(v.object({ skills: v.array(workspaceSkillSchema) })),
  put: route
    .meta(at('PUT', '/workspaces/{workspaceId}/skills/{name}'))
    .input(v.object({ params: skillParamsSchema, body: putWorkspaceSkillSchema }))
    .output(v.object({ skill: workspaceSkillSchema })),
  remove: route
    .meta(at('DELETE', '/workspaces/{workspaceId}/skills/{name}', { successStatus: 204 }))
    .input(v.object({ params: skillParamsSchema }))
}
