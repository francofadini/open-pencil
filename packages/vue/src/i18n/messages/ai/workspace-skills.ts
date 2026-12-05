import { params } from '@nanostores/i18n'

/** Sharing agent skills with Cloud workspaces from Settings › Skills, and what came of it. */
export const workspaceSkillMessageDefaults = {
  skillsWorkspaceSource: params('Workspace: {name}'),
  skillsNoWorkspaceSkills: 'No skills shared with this workspace yet.',
  skillsWorkspaceOff: 'Skills from this workspace are turned off.',
  skillsShareTitle: 'Share with a workspace',
  skillsShareDescription:
    'Everyone in the workspace gets it in OpenPencil’s AI chat. A skill with the same name there is replaced.',
  skillsShareWith: params('Share with {workspace}'),
  skillsShared: params('Shared with {workspace}.'),
  skillsShareFailed: params('Could not share with {workspace}'),
  skillsUpdateFromFile: 'Update from file…',
  skillsRemoveFromWorkspace: 'Remove from workspace',
  skillsRemoveFromWorkspaceDescription: params(
    '“{name}” will be removed from {workspace} for everyone in it.'
  ),
  skillsRemoveFailed: params('Could not remove the skill from {workspace}'),
  skillsChangeSignedOut: 'Sign in to the workspace’s server again, then try once more.',
  skillsChangeForbidden: 'Only the workspace’s editors and admins can share skills.',
  skillsChangeRejected: 'The server refused the skill. A skill may hold up to 2 MB of text.',
  skillsChangeLimit: 'The workspace already shares as many skills as it can.',
  skillsChangeNotFound: 'The workspace or the skill no longer exists.',
  skillsChangeOtherName: 'The file holds a skill with another name.',
  skillsChangeFailed: 'The server could not be reached. Try again.'
}
