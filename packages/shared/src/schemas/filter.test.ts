import { describe, expect, it } from 'vitest';
import {
  createSavedFilterInput,
  emptyFilter,
  filterDefinitionSchema,
  isFilterEmpty,
  isSmartListId,
  parseFilterDefinition,
  resolveDateRange,
  SMART_LISTS,
  smartListDefinition,
} from './filter';

const ID = '11111111-1111-4111-8111-111111111111';

describe('filter definition', () => {
  it('fills defaults: open tasks, manual order, no grouping', () => {
    const f = emptyFilter();
    expect(f).toEqual({
      where: { status: 'open', tagMode: 'any', includeArchived: false },
      sort: 'manual',
      groupBy: 'none',
    });
    expect(isFilterEmpty(f.where)).toBe(true);
  });

  it('accepts every condition of screen 24', () => {
    const parsed = filterDefinitionSchema.parse({
      where: {
        text: ' report ',
        status: 'all',
        date: { field: 'planned', preset: 'next7' },
        priorities: [3, 4],
        workspaceId: ID,
        projectIds: [ID, 'inbox'],
        categoryIds: [ID],
        tagIds: [ID],
        tagMode: 'all',
        hasReminder: true,
        recurring: false,
        hasAttachment: true,
        includeArchived: true,
      },
      sort: 'priority',
      groupBy: 'project',
    });
    expect(parsed.where.text).toBe('report');
    expect(isFilterEmpty(parsed.where)).toBe(false);
  });

  it.each([
    ['unknown status', { where: { status: 'nope' } }],
    ['priority out of range', { where: { priorities: [5] } }],
    ['bad project id', { where: { projectIds: ['x'] } }],
    ['bad day', { where: { date: { preset: 'custom', from: '2026-13-40' } } }],
    ['unknown sort', { where: {}, sort: 'random' }],
    ['text too long', { where: { text: 'a'.repeat(201) } }],
  ])('rejects %s', (_name, value) => {
    expect(filterDefinitionSchema.safeParse(value).success).toBe(false);
  });

  it('strips unknown fields (a newer app wrote them) instead of failing', () => {
    const f = parseFilterDefinition({ where: { future: 1 }, extra: true });
    expect(f).not.toBeNull();
    expect(f!.where).not.toHaveProperty('future');
  });

  it('reports a damaged definition as null, never throwing', () => {
    expect(parseFilterDefinition(null)).toBeNull();
    expect(parseFilterDefinition({ where: { status: 7 } })).toBeNull();
  });

  it('validates a saved view: name 1 to 60 characters', () => {
    const base = { definition: emptyFilter() };
    expect(createSavedFilterInput.safeParse({ ...base, name: 'Work' }).success).toBe(true);
    expect(createSavedFilterInput.safeParse({ ...base, name: '  ' }).success).toBe(false);
    expect(createSavedFilterInput.safeParse({ ...base, name: 'x'.repeat(61) }).success).toBe(false);
    expect(createSavedFilterInput.safeParse({ ...base, name: 'A', icon: 'Bad Icon' }).success).toBe(
      false,
    );
  });
});

describe('resolveDateRange', () => {
  const today = '2026-12-01';
  it('resolves presets against the day it is opened', () => {
    expect(resolveDateRange({ field: 'due', preset: 'today' }, today)).toEqual({
      from: today,
      to: today,
    });
    expect(resolveDateRange({ field: 'due', preset: 'next7' }, today)).toEqual({
      from: '2026-12-01',
      to: '2026-12-07',
    });
    expect(resolveDateRange({ field: 'due', preset: 'next30' }, '2026-12-15')).toEqual({
      from: '2026-12-15',
      to: '2027-01-13',
    });
    expect(
      resolveDateRange(
        { field: 'due', preset: 'custom', from: '2026-12-02', to: '2026-12-09' },
        today,
      ),
    ).toEqual({ from: '2026-12-02', to: '2026-12-09' });
    expect(resolveDateRange({ field: 'due', preset: 'custom', from: '2026-12-02' }, today)).toEqual(
      {
        from: '2026-12-02',
        to: null,
      },
    );
  });

  it('overdue and no date have no range (the query handles them)', () => {
    expect(resolveDateRange({ field: 'due', preset: 'overdue' }, today)).toBeNull();
    expect(resolveDateRange({ field: 'due', preset: 'nodate' }, today)).toBeNull();
  });
});

describe('smart lists', () => {
  it('each built-in list is a valid definition', () => {
    for (const s of SMART_LISTS) {
      expect(isSmartListId(s.id)).toBe(true);
      expect(filterDefinitionSchema.safeParse(smartListDefinition(s.id)).success).toBe(true);
    }
    expect(isSmartListId('today')).toBe(false);
  });

  it('are the doc 01 lists that have no screen of their own', () => {
    expect(SMART_LISTS.map((s) => s.title)).toEqual([
      'Overdue',
      'High priority',
      'No date',
      'Recently completed',
    ]);
    expect(smartListDefinition('high-priority').where.priorities).toEqual([3, 4]);
    expect(smartListDefinition('recently-completed').where.status).toBe('completed');
  });
});
