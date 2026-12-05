import type { PutWorkspaceSkillInput, WorkspaceSkill } from '#cloud/contract'

import type { CloudContractClient } from './contract'

/** The agent skills a workspace shares: listing them, and sharing or removing one. */
export function createSkillRequests(contract: CloudContractClient['skills']) {
  return {
    /** The workspace's skills, by name, with their files. */
    async listWorkspaceSkills(workspaceId: string): Promise<WorkspaceSkill[]> {
      return (await contract.list({ params: { workspaceId } })).skills
    },
    /** Shares a skill with the workspace, replacing the one it has under the same name. */
    async putWorkspaceSkill(
      workspaceId: string,
      name: string,
      input: PutWorkspaceSkillInput
    ): Promise<WorkspaceSkill> {
      return (await contract.put({ params: { workspaceId, name }, body: input })).skill
    },
    async removeWorkspaceSkill(workspaceId: string, name: string): Promise<void> {
      await contract.remove({ params: { workspaceId, name } })
    }
  }
}
