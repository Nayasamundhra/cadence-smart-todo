import { z } from 'zod';
import { instantSchema, uuidSchema } from '../schemas/common';
import { SYNCED_TABLE_NAMES, type SyncedTable } from '../sync/tables';

/**
 * The wire contract of the two sync RPCs (docs/04 4.5, docs/06 6.2). The app, the in-process fake server
 * used by tests and the SQL functions all follow it; the SQL side is tested by pgTAP (004_sync_rpcs).
 */

/** Most mutations one push may carry. */
export const MAX_PUSH_BATCH = 100;
/** Most rows one pull page returns, across all tables. */
export const MAX_PULL_LIMIT = 500;

export const syncedTableSchema = z.enum(SYNCED_TABLE_NAMES as [SyncedTable, ...SyncedTable[]]);

export const mutationSchema = z.object({
  /** Idempotency key. */
  id: uuidSchema,
  table: syncedTableSchema,
  op: z.enum(['insert', 'update', 'delete']),
  rowId: uuidSchema,
  /** insert: the full row; update: only the changed columns. */
  data: z.record(z.string(), z.unknown()).optional(),
  /** Apply only if these columns currently equal these values. */
  guard: z.record(z.string(), z.unknown()).optional(),
  clientTs: instantSchema,
});
export type Mutation = z.infer<typeof mutationSchema>;

export const PUSH_STATUSES = [
  'applied',
  'duplicate',
  'missing',
  'ignored_deleted',
  'guard_failed',
  'rejected',
] as const;
export type PushStatus = (typeof PUSH_STATUSES)[number];

export const pushRequestSchema = z.object({
  mutations: z.array(mutationSchema).max(MAX_PUSH_BATCH),
});
export type PushRequest = z.infer<typeof pushRequestSchema>;

export const pushResultSchema = z.object({
  id: z.string(),
  status: z.enum(PUSH_STATUSES),
  /** `rejected` only: a Postgres SQLSTATE (for example `23514`) or one of the server's own tokens. */
  code: z.string().optional(),
});
export type PushResult = z.infer<typeof pushResultSchema>;

export const pushResponseSchema = z.object({ results: z.array(pushResultSchema) });
export type PushResponse = z.infer<typeof pushResponseSchema>;

/** What the client does with the outbox entry for each status: everything except a missing result removes it. */
export const isFinalPushStatus = (status: PushStatus): boolean => PUSH_STATUSES.includes(status);

export const pullRequestSchema = z.object({
  /** Opaque per-table positions from the previous pull. A table without one starts from the beginning. */
  cursors: z.record(z.string(), z.string()).default({}),
  limit: z.number().int().min(1).max(MAX_PULL_LIMIT).optional(),
  /** `push_devices.id` of this device, if it has registered one. */
  deviceId: uuidSchema.optional(),
  /** Rows to bring back whatever the cursors say (after a rejected mutation). Up to 100 ids per table. */
  refetch: z.record(z.string(), z.array(uuidSchema).max(100)).optional(),
});
export type PullRequest = z.input<typeof pullRequestSchema>;

/** Rows come back as plain objects and are validated one by one with the row schemas, so a bad row is skipped alone. */
export const pullResponseSchema = z.object({
  changes: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))).default({}),
  cursors: z.record(z.string(), z.string()),
  hasMore: z.boolean(),
  serverTime: z.string(),
  /** Ids from `refetch` the server does not have (or the user cannot see). */
  missing: z.record(z.string(), z.array(z.string())).default({}),
});
export type PullResponse = z.output<typeof pullResponseSchema>;

/** The SQL function's named arguments (snake_case) for a pull request. */
export function pullRpcArgs(req: PullRequest): Record<string, unknown> {
  return {
    cursors: req.cursors ?? {},
    lim: req.limit ?? MAX_PULL_LIMIT,
    device_id: req.deviceId ?? null,
    refetch: req.refetch && Object.keys(req.refetch).length > 0 ? req.refetch : null,
  };
}
