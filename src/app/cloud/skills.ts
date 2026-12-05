import { CloudAPIError, type CloudAPIClient } from '@open-pencil/cloud/client'
import type {
  PutWorkspaceSkillInput,
  WorkspaceRole,
  WorkspaceSkill
} from '@open-pencil/cloud/contract'

import { cloudServers, findCloudServer, type CloudServer } from './servers/store'
import {
  checkedCloudConnection,
  cloudAPIClient,
  cloudConnection,
  type CloudConnection
} from './sessions/connection'

export type { WorkspaceSkill } from '@open-pencil/cloud/contract'

/** A workspace of a signed-in Cloud server, as the skills it shares are listed under. */
export interface CloudSkillWorkspace {
  /** The server and workspace together, which name it in this app's preferences. */
  key: string
  serverId: string
  workspaceId: string
  name: string
  /** The server's host, which tells workspaces with one name on two servers apart. */
  host: string
  role: WorkspaceRole
}

/** The skills one workspace shares, or why they could not be read. */
export type CloudWorkspaceSkills =
  | { workspace: CloudSkillWorkspace; ok: true; skills: WorkspaceSkill[] }
  | { workspace: CloudSkillWorkspace; ok: false }

function skillWorkspaces(server: CloudServer, connection: CloudConnection): CloudSkillWorkspace[] {
  const host = new URL(server.url).host
  return connection.workspaces.map((workspace) => ({
    key: `${server.id}/${workspace.id}`,
    serverId: server.id,
    workspaceId: workspace.id,
    name: workspace.name,
    host,
    role: workspace.role
  }))
}

/**
 * The skills each workspace of every server this app is signed in to shares. A server signed out
 * or never signed in to is not asked; one out of reach, or a workspace that cannot be read, says
 * so in its entry, so the caller can keep what it read last.
 */
export async function listCloudWorkspaceSkills(): Promise<CloudWorkspaceSkills[]> {
  const servers = cloudServers.value.filter((server) => server.account !== null)
  const results = await Promise.all(
    servers.map(async (server) => {
      const connection = await checkedCloudConnection(server).catch(() => null)
      // Out of reach, the workspaces it listed last keep the skills read from them before.
      if (connection?.state === 'unreachable') {
        return skillWorkspaces(server, connection).map((workspace): CloudWorkspaceSkills => ({
          workspace,
          ok: false
        }))
      }
      if (connection?.state !== 'signed-in' || !connection.discovery) return []
      const api = cloudAPIClient(server, connection.discovery)
      return Promise.all(
        skillWorkspaces(server, connection).map(
          async (workspace): Promise<CloudWorkspaceSkills> => {
            try {
              return {
                workspace,
                ok: true,
                skills: await api.listWorkspaceSkills(workspace.workspaceId)
              }
            } catch {
              // A server from before workspace skills answers 404, as one out of reach fails.
              return { workspace, ok: false }
            }
          }
        )
      )
    })
  )
  return results.flat()
}

/** Why a workspace's skills could not be changed. */
export type CloudSkillChangeFailure =
  | 'signed-out'
  | 'forbidden'
  | 'rejected'
  | 'limit'
  | 'not-found'
  | 'failed'

export type CloudSkillChange = { ok: true } | { ok: false; reason: CloudSkillChangeFailure }

function changeFailure(error: unknown): CloudSkillChangeFailure {
  if (!(error instanceof CloudAPIError)) return 'failed'
  switch (error.code) {
    case 'forbidden':
      return 'forbidden'
    case 'invalid_request':
      return 'rejected'
    case 'skill_limit_reached':
      return 'limit'
    case 'not_found':
      return 'not-found'
    case 'unauthorized':
      return 'signed-out'
    default:
      return 'failed'
  }
}

/** Changes the workspace's skills through its server, as the account signed in there. */
async function changeSkills(
  workspace: CloudSkillWorkspace,
  change: (api: CloudAPIClient) => Promise<unknown>
): Promise<CloudSkillChange> {
  const server = findCloudServer(workspace.serverId)
  const { discovery, state } = cloudConnection(workspace.serverId)
  if (!server || !discovery || state !== 'signed-in') return { ok: false, reason: 'signed-out' }
  try {
    await change(cloudAPIClient(server, discovery))
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: changeFailure(error) }
  }
}

/** Shares a skill with a workspace, replacing the one it has under the same name. */
export function shareCloudWorkspaceSkill(
  workspace: CloudSkillWorkspace,
  name: string,
  input: PutWorkspaceSkillInput
): Promise<CloudSkillChange> {
  return changeSkills(workspace, (api) => api.putWorkspaceSkill(workspace.workspaceId, name, input))
}

/** Stops sharing a skill with a workspace. */
export function removeCloudWorkspaceSkill(
  workspace: CloudSkillWorkspace,
  name: string
): Promise<CloudSkillChange> {
  return changeSkills(workspace, (api) => api.removeWorkspaceSkill(workspace.workspaceId, name))
}
