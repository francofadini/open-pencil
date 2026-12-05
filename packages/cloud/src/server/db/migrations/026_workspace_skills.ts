import type { Kysely } from 'kysely'

import { dropTables, now, required } from './schema'

/**
 * Agent skills a workspace shares: each is a SKILL.md and the other text files of its folder,
 * named by the name the skill gives itself, which every member's editor offers its chat.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('workspace_skill')
    .addColumn('workspace_id', 'uuid', (column) =>
      column.notNull().references('workspace.id').onDelete('cascade')
    )
    .addColumn('name', 'text', required)
    .addColumn('description', 'text', required)
    .addColumn('skill_file', 'text', required)
    // The other files as `[{ path, content }]`, written as JSON text.
    .addColumn('files', 'jsonb', required)
    // Account IDs are text and never foreign keys, as Better Auth's tables come after Cloud's.
    .addColumn('created_by', 'text', required)
    .addColumn('updated_by', 'text', required)
    .addColumn('created_at', 'timestamptz', now)
    .addColumn('updated_at', 'timestamptz', now)
    .addPrimaryKeyConstraint('workspace_skill_pkey', ['workspace_id', 'name'])
    .execute()
}

export async function down(database: Kysely<unknown>): Promise<void> {
  await dropTables(database, ['workspace_skill'])
}
