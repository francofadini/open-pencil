import type { WorkspaceSkillFile } from '#cloud/contract'
import type { ColumnType } from 'kysely'

import type { TimestampColumn } from './tables'

/** A skill a workspace shares; see migration 026. */
export interface WorkspaceSkillTable {
  workspaceId: string
  name: string
  description: string
  skillFile: string
  /** Written as JSON text, not a Postgres array. */
  files: ColumnType<WorkspaceSkillFile[], string, string>
  createdBy: string
  updatedBy: string
  createdAt: TimestampColumn
  updatedAt: TimestampColumn
}
