/**
 * Phase 4 DoD: "a saved view persists and syncs". The same scenarios run against the fake server (CI) and a
 * real local Supabase (nightly), like the 15 scenarios of doc 08 8.2.
 */
import { filterDefinitionSchema } from '@cadence/shared';
import type { SyncWorld } from '@/test/syncWorld';

/** `env.row` reads raw SQLite rows, where a JSON column is its stored text. */
const asJson = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);

export function defineSavedViewSync(label: string, makeWorld: () => Promise<SyncWorld>): void {
  let world: SyncWorld;
  beforeEach(async () => {
    world = await makeWorld();
  });
  afterEach(async () => {
    await world.closeAll();
  });

  const definition = filterDefinitionSchema.parse({
    where: { priorities: [3, 4], text: 'report', date: { field: 'due', preset: 'next7' } },
    sort: 'due',
    groupBy: 'priority',
  });

  describe(`saved views sync, ${label}`, () => {
    it('a view made offline on device A reaches the server and device B, definition intact', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      a.transport.online = false;
      const view = a.env.repos.savedFilters.create({
        name: 'Urgent reports',
        icon: 'flag',
        definition,
      }).value;
      await a.sync();
      expect(a.env.outbox().length).toBeGreaterThan(0);

      a.transport.online = true;
      await a.sync();
      expect(a.env.outbox()).toHaveLength(0);
      const onServer = await world.server.get('saved_filters', view.id);
      expect(onServer).toMatchObject({ name: 'Urgent reports', icon: 'flag' });
      expect(onServer!.definition).toEqual(definition);

      await b.sync();
      const onB = b.env.row('saved_filters', view.id)!;
      expect(onB).toMatchObject({ name: 'Urgent reports', icon: 'flag' });
      expect(asJson(onB.definition)).toEqual(definition);
    });

    it('a rename on B and a definition change on A both survive (field-level merge)', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      const view = a.env.repos.savedFilters.create({ name: 'View', definition }).value;
      await a.sync();
      await b.sync();

      a.env.repos.savedFilters.update(view.id, {
        definition: { ...definition, sort: 'priority' },
      });
      b.env.repos.savedFilters.update(view.id, { name: 'Renamed' });
      await a.sync();
      await world.later();
      await b.sync();
      await a.sync();

      for (const d of [a, b]) {
        expect(d.env.row('saved_filters', view.id)).toMatchObject({ name: 'Renamed' });
        expect(
          (asJson(d.env.row('saved_filters', view.id)!.definition) as { sort: string }).sort,
        ).toBe('priority');
      }
    });

    it('deleting a view on one device removes it from the other', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      const view = a.env.repos.savedFilters.create({ name: 'Temp', definition }).value;
      await a.sync();
      await b.sync();
      expect(b.env.row('saved_filters', view.id)).toBeDefined();

      a.env.repos.savedFilters.remove(view.id);
      await a.sync();
      await b.sync();
      expect(b.env.row('saved_filters', view.id)).toBeUndefined();
      expect(await world.server.live('saved_filters')).toHaveLength(0);
    });
  });
}
