import { getTableColumns, getTableName } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { SWATCH_KEYS, SYNCED_TABLE_NAMES, TABLES, type ColumnType } from '@cadence/shared';
import { swatches } from '@/design/tokens';
import { openTestDb } from '@/test/memoryDb';
import { SYNCED } from './schema';

const SQLITE_TYPE: Record<ColumnType, string> = {
  uuid: 'string', text: 'string', date: 'string', time: 'string', timestamptz: 'string',
  integer: 'number', boolean: 'boolean', json: 'json', 'text[]': 'json', 'integer[]': 'json', 'time[]': 'json',
}; // prettier-ignore

describe('local schema matches the shared table registry', () => {
  it('has a Drizzle table for every synced table and no others', () => {
    expect(Object.keys(SYNCED).sort()).toEqual([...SYNCED_TABLE_NAMES].sort());
    for (const [name, table] of Object.entries(SYNCED)) expect(getTableName(table)).toBe(name);
  });

  it.each(SYNCED_TABLE_NAMES)('%s: columns, types and nullability match', (name) => {
    const registry = TABLES[name].columns;
    const columns = getTableColumns(SYNCED[name]) as Record<string, SQLiteColumn>;
    // Local-only columns start with "_" (doc 05 5.4) and are not in the registry.
    const mirrored = Object.keys(columns).filter((c) => !c.startsWith('_'));
    expect(mirrored.sort()).toEqual(Object.keys(registry).sort());
    for (const [col, def] of Object.entries(registry)) {
      const c = columns[col]!;
      if (col !== 'id') expect(c.notNull).toBe(!def.nullable);
      const kind = c.dataType === 'json' ? 'json' : c.dataType;
      expect(kind).toBe(SQLITE_TYPE[def.type]);
    }
  });
});

describe('local migrations', () => {
  it('apply to an empty database and create every table', async () => {
    const t = await openTestDb();
    const names = t.raw
      .prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'")
      .all()
      .map((r) => (r as { name: string }).name);
    for (const table of SYNCED_TABLE_NAMES) expect(names).toContain(table);
    for (const table of ['_outbox', '_sync_meta', '_attachment_queue', '__drizzle_migrations']) {
      expect(names).toContain(table);
    }
    t.close();
  });

  it('create the indexes doc 05 5.4 lists', async () => {
    const t = await openTestDb();
    const index = (table: string) =>
      t.raw
        .prepare(`select name from pragma_index_list('${table}')`)
        .all()
        .map((r) => (r as { name: string }).name);
    expect(index('tasks')).toEqual(
      expect.arrayContaining([
        'tasks_due_date_idx', 'tasks_planned_date_idx', 'tasks_project_position_idx',
        'tasks_parent_idx', 'tasks_completed_at_idx',
      ]),
    ); // prettier-ignore
    expect(index('task_tags')).toContain('task_tags_tag_idx');
    expect(index('task_completions')).toContain('task_completions_completed_at_idx');
    expect(index('habit_logs')).toContain('habit_logs_habit_date_idx');
    expect(index('time_blocks')).toContain('time_blocks_start_at_idx');
    expect(index('reminders')).toContain('reminders_remind_at_idx');
    t.close();
  });

  it('do not enforce foreign keys locally (rows may arrive in any order)', async () => {
    const t = await openTestDb();
    expect(() =>
      t.raw
        .prepare(
          "insert into task_tags (id, user_id, created_at, updated_at, server_updated_at, task_id, tag_id) values ('a','u','x','x','x','missing','missing')",
        )
        .run(),
    ).not.toThrow();
    t.close();
  });
});

describe('design tokens', () => {
  it('keep the swatch keys the database and schemas accept', () => {
    expect(Object.keys(swatches).sort()).toEqual([...SWATCH_KEYS].sort());
  });
});
