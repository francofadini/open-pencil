import { describe, expect, test } from 'bun:test'

import { contractClient, outcome } from '#cloud-tests/helpers/contract'
import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { createMemoryObjectStore } from '#cloud-tests/helpers/objects'
import {
  WORKSPACE_SKILL_LIMIT,
  WORKSPACE_SKILL_MAX_CHARACTERS,
  type PutWorkspaceSkillInput,
  type WorkspaceRole
} from '#cloud/contract'
import {
  createBetterAuthAdapter,
  createCloudApp,
  parseCloudServerConfig,
  type CloudActor
} from '#cloud/server'

const config = parseCloudServerConfig({
  deployment: 'self-hosted',
  publicURL: 'http://localhost:8787',
  databaseURL: 'postgresql://test:test@localhost/test',
  authSecret: 'integration-test-secret-at-least-32-characters',
  s3Endpoint: 'http://localhost:9000',
  s3Region: 'us-east-1',
  s3Bucket: 'openpencil',
  s3AccessKeyId: 'openpencil',
  s3SecretAccessKey: 'openpencil-secret'
})

const alice: CloudActor = { userId: 'alice', email: 'alice@example.com', name: 'Alice' }
const bob: CloudActor = { userId: 'bob', email: 'bob@example.com', name: 'Bob' }
const carol: CloudActor = { userId: 'carol', email: 'carol@example.com', name: 'Carol' }

function skill(overrides: Partial<PutWorkspaceSkillInput> = {}): PutWorkspaceSkillInput {
  return {
    description: 'Write in the brand voice.',
    skillFile: '---\nname: brand-voice\ndescription: Write in the brand voice.\n---\nBe brief.',
    files: [{ path: 'references/tone.md', content: 'Warm, never cute.' }],
    ...overrides
  }
}

async function testApp() {
  const runtime = await createCloudTestDatabase()
  let actor = alice
  const app = createCloudApp({
    config,
    database: runtime.database,
    auth: createBetterAuthAdapter(config, runtime.database),
    objects: createMemoryObjectStore().store,
    resolveSession: async () => actor
  })
  const api = contractClient(app)
  const { workspace } = await api.workspaces.create({ body: { name: 'Studio' } })
  return {
    runtime,
    api,
    workspaceId: workspace.id,
    signIn(next: CloudActor) {
      actor = next
    },
    async join(person: CloudActor, role: WorkspaceRole) {
      await runtime.database
        .insertInto('workspaceMember')
        .values({ workspaceId: workspace.id, userId: person.userId, role })
        .execute()
    }
  }
}

describe('Cloud workspace skills', () => {
  test('shares a skill with every member and replaces it under the same name', async () => {
    const context = await testApp()
    try {
      const { api, workspaceId } = context
      const shared = await api.skills.put({
        params: { workspaceId, name: 'brand-voice' },
        body: skill()
      })
      expect(shared.skill).toMatchObject({
        name: 'brand-voice',
        description: 'Write in the brand voice.',
        files: [{ path: 'references/tone.md', content: 'Warm, never cute.' }]
      })

      await context.join(bob, 'viewer')
      context.signIn(bob)
      const listed = await api.skills.list({ params: { workspaceId } })
      expect(listed.skills.map((entry) => [entry.name, entry.skillFile])).toEqual([
        ['brand-voice', skill().skillFile]
      ])

      context.signIn(alice)
      await api.skills.put({
        params: { workspaceId, name: 'brand-voice' },
        body: skill({ description: 'Write as the brand does.', files: [] })
      })
      const replaced = await api.skills.list({ params: { workspaceId } })
      expect(replaced.skills).toHaveLength(1)
      expect(replaced.skills[0]).toMatchObject({
        description: 'Write as the brand does.',
        files: []
      })
    } finally {
      await context.runtime.close()
    }
  })

  test('lets editors share and remove skills, and viewers only read them', async () => {
    const context = await testApp()
    try {
      const { api, workspaceId } = context
      await context.join(bob, 'viewer')
      await context.join(carol, 'editor')

      context.signIn(bob)
      expect(
        await outcome(
          api.skills.put({ params: { workspaceId, name: 'brand-voice' }, body: skill() })
        )
      ).toEqual({ status: 403, code: 'forbidden' })

      context.signIn(carol)
      await api.skills.put({ params: { workspaceId, name: 'brand-voice' }, body: skill() })

      context.signIn(bob)
      expect(
        await outcome(api.skills.remove({ params: { workspaceId, name: 'brand-voice' } }))
      ).toEqual({ status: 403, code: 'forbidden' })

      context.signIn(carol)
      expect(
        await outcome(api.skills.remove({ params: { workspaceId, name: 'brand-voice' } }))
      ).toBe('ok')
      expect(
        await outcome(api.skills.remove({ params: { workspaceId, name: 'brand-voice' } }))
      ).toEqual({ status: 404, code: 'not_found' })
      expect((await api.skills.list({ params: { workspaceId } })).skills).toEqual([])
    } finally {
      await context.runtime.close()
    }
  })

  test('hides a workspace’s skills from anyone outside it', async () => {
    const context = await testApp()
    try {
      const { api, workspaceId } = context
      await api.skills.put({ params: { workspaceId, name: 'brand-voice' }, body: skill() })
      context.signIn(bob)
      expect(await outcome(api.skills.list({ params: { workspaceId } }))).toEqual({
        status: 404,
        code: 'not_found'
      })
      expect(
        await outcome(api.skills.put({ params: { workspaceId, name: 'other' }, body: skill() }))
      ).toEqual({ status: 404, code: 'not_found' })
    } finally {
      await context.runtime.close()
    }
  })

  test('refuses paths outside the skill and skills past their size', async () => {
    const context = await testApp()
    try {
      const { api, workspaceId } = context
      const params = { workspaceId, name: 'brand-voice' }
      for (const path of ['../secrets.md', '/etc/passwd', 'a//b.md', 'SKILL.md', 'a\\b.md']) {
        expect(
          await outcome(
            api.skills.put({ params, body: skill({ files: [{ path, content: 'x' }] }) })
          )
        ).toEqual({ status: 400, code: 'invalid_request' })
      }
      expect(
        await outcome(
          api.skills.put({
            params,
            body: skill({ skillFile: 'x'.repeat(WORKSPACE_SKILL_MAX_CHARACTERS + 1) })
          })
        )
      ).toEqual({ status: 400, code: 'invalid_request' })
      expect(
        await outcome(
          api.skills.put({
            params,
            body: skill({
              files: [
                { path: 'a.md', content: 'x' },
                { path: 'a.md', content: 'y' }
              ]
            })
          })
        )
      ).toEqual({ status: 400, code: 'invalid_request' })
    } finally {
      await context.runtime.close()
    }
  })

  test('stops at the workspace’s limit, though a skill it has can still change', async () => {
    const context = await testApp()
    try {
      const { api, workspaceId } = context
      await context.runtime.database
        .insertInto('workspaceSkill')
        .values(
          Array.from({ length: WORKSPACE_SKILL_LIMIT }, (_, index) => ({
            workspaceId,
            name: `skill-${index}`,
            description: 'A skill.',
            skillFile: '---\ndescription: A skill.\n---\n',
            files: '[]',
            createdBy: alice.userId,
            updatedBy: alice.userId
          }))
        )
        .execute()
      expect(
        await outcome(api.skills.put({ params: { workspaceId, name: 'one-more' }, body: skill() }))
      ).toEqual({ status: 409, code: 'skill_limit_reached' })
      expect(
        await outcome(api.skills.put({ params: { workspaceId, name: 'skill-0' }, body: skill() }))
      ).toBe('ok')
    } finally {
      await context.runtime.close()
    }
  })

  test('go with the workspace when it is deleted', async () => {
    const context = await testApp()
    try {
      const { api, workspaceId } = context
      await api.skills.put({ params: { workspaceId, name: 'brand-voice' }, body: skill() })
      await api.workspaces.remove({ params: { workspaceId } })
      const left = await context.runtime.database
        .selectFrom('workspaceSkill')
        .select('name')
        .execute()
      expect(left).toEqual([])
    } finally {
      await context.runtime.close()
    }
  })
})
