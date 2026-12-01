import { dueLabel, type CreateTaskInput, type DateString, type LocalNow } from '@cadence/shared';
import { PRIORITY_LABELS } from '@/components/domain/PriorityPicker';
import type { DateTimeValue } from '@/components/domain/DateTimePickerSheet';
import { summarize } from '@/components/domain/recurrenceChoice';
import { dismissKey, parseQuickAdd, type ParsedToken, type ParseResult } from '@/nlp/parser';

/**
 * How quick add (doc 03 screen 14) turns what the user typed and tapped into one task. Three sources feed
 * every value, in this order: what the user set with a picker (manual), what the parser found in the text,
 * and the screen the sheet was opened from (context). Pure, so it is tested without rendering.
 */

/** Where the sheet was opened from, so a task lands in the right place (doc 03 screen 14). */
export interface QuickAddContext {
  projectId?: string | null;
  sectionId?: string | null;
  /** Today's FAB: the day the user plans to work on it. */
  plannedDate?: DateString | null;
  /** An Upcoming day header's "+": the deadline. */
  dueDate?: DateString | null;
  goalId?: string | null;
}

/** Values the user set explicitly. `undefined` means "not touched", so the parser (or context) decides. */
export interface QuickAddManual {
  dateTime?: DateTimeValue;
  priority?: 0 | 1 | 2 | 3 | 4;
  tagIds: string[];
  /** `null` is an explicit choice of the Inbox. */
  projectId?: string | null;
  /** `null` removes the planned day the screen supplied. */
  plannedDate?: DateString | null;
  notes: string;
}

export const EMPTY_MANUAL: QuickAddManual = { tagIds: [], notes: '' };

export interface QuickAddInput {
  text: string;
  dismissed: readonly string[];
  manual: QuickAddManual;
  context: QuickAddContext;
  now: LocalNow;
  weekStart: 0 | 1 | 6;
  projects: readonly { id: string; name: string }[];
}

export interface QuickAddDraft {
  parsed: ParseResult;
  title: string;
  dateTime: DateTimeValue;
  priority: 0 | 1 | 2 | 3 | 4;
  projectId: string | null;
  sectionId: string | null;
  plannedDate: DateString | null;
  tagNames: string[];
  tagIds: string[];
  notes: string;
  goalId: string | null;
}

export function buildDraft(input: QuickAddInput): QuickAddDraft {
  const parsed = parseQuickAdd(input.text, {
    now: input.now,
    weekStart: input.weekStart,
    projects: input.projects,
    dismissed: input.dismissed,
  });
  const m = input.manual;
  const c = input.context;

  const dateTime: DateTimeValue = m.dateTime ?? {
    date: parsed.due_date ?? c.dueDate ?? null,
    time: parsed.due_time,
    recurrence: parsed.recurrence,
    reminderOffsets: [],
  };

  const projectId =
    m.projectId !== undefined ? m.projectId : (parsed.project_id ?? c.projectId ?? null);
  // A section only means something inside the project it belongs to.
  const sectionId =
    projectId !== null && projectId === (c.projectId ?? null) ? (c.sectionId ?? null) : null;

  return {
    parsed,
    title: parsed.title,
    dateTime,
    priority: m.priority ?? parsed.priority ?? 0,
    projectId,
    sectionId,
    plannedDate: m.plannedDate !== undefined ? m.plannedDate : (c.plannedDate ?? null),
    tagNames: parsed.tags,
    tagIds: m.tagIds,
    notes: m.notes,
    goalId: c.goalId ?? null,
  };
}

/** Can the user add this? Only a title is required (principle 1). */
export const canSubmit = (draft: QuickAddDraft): boolean => draft.title.trim().length > 0;

/**
 * The task to create. Tags typed as `@name` are created first by the caller and passed in as `tagIds`
 * (extra ids from the tag picker are added). Reminders need a due time, so they are dropped without one.
 */
export function toCreateInput(
  draft: QuickAddDraft,
  resolvedTagIds: readonly string[],
): CreateTaskInput {
  const { date, time, recurrence, reminderOffsets } = draft.dateTime;
  return {
    title: draft.title,
    notes: draft.notes.trim() === '' ? undefined : draft.notes,
    priority: draft.priority,
    project_id: draft.projectId,
    section_id: draft.sectionId,
    goal_id: draft.goalId,
    due_date: date,
    due_time: date ? time : null,
    planned_date: draft.plannedDate,
    recurrence: date && recurrence ? recurrence : undefined,
    tag_ids: [...new Set([...resolvedTagIds, ...draft.tagIds])],
    reminders:
      date && time
        ? reminderOffsets.map((offset_min) => ({ kind: 'relative' as const, offset_min }))
        : undefined,
    source: 'quick_add',
  };
}

// ---- the value chips under the title ----------------------------------------------------------------

export type ChipKind = 'date' | 'repeat' | 'priority' | 'tags' | 'reminder' | 'planned';

export interface DraftChip {
  kind: ChipKind;
  label: string;
  /** Where it came from: clearing a parsed one dismisses its text token; a manual one is reset. */
  source: 'parsed' | 'manual' | 'context';
  /** The tokens to dismiss when a parsed chip is cleared. */
  tokens: ParsedToken[];
}

/** Only values that are set appear (doc 03 screen 14). The project is the destination chip, not listed here. */
export function draftChips(input: QuickAddInput, draft: QuickAddDraft): DraftChip[] {
  const chips: DraftChip[] = [];
  const tokensOf = (...kinds: ParsedToken['kind'][]) =>
    draft.parsed.tokens.filter((t) => kinds.includes(t.kind));
  const manualDate = input.manual.dateTime !== undefined;
  const { date, time, recurrence, reminderOffsets } = draft.dateTime;

  if (date) {
    const label = dueLabel(
      {
        due_date: date,
        due_time: time,
        planned_date: null,
        completed_at: null,
        archived_at: null,
        deleted_at: null,
      },
      input.now,
    )!.text;
    const fromContext = !manualDate && draft.parsed.due_date === null;
    chips.push({
      kind: 'date',
      label,
      source: manualDate ? 'manual' : fromContext ? 'context' : 'parsed',
      tokens: tokensOf('date', 'time'),
    });
  }
  if (date && recurrence) {
    chips.push({
      kind: 'repeat',
      label: summarize(recurrence),
      source: manualDate ? 'manual' : 'parsed',
      tokens: tokensOf('recurrence'),
    });
  }
  if (draft.priority > 0) {
    chips.push({
      kind: 'priority',
      label: `${PRIORITY_LABELS[draft.priority]} priority`,
      source: input.manual.priority !== undefined ? 'manual' : 'parsed',
      tokens: tokensOf('priority'),
    });
  }
  const tagCount = draft.tagNames.length + draft.tagIds.length;
  if (tagCount > 0) {
    const first = draft.tagNames[0];
    chips.push({
      kind: 'tags',
      label: first
        ? tagCount === 1
          ? `@${first}`
          : `@${first} +${tagCount - 1}`
        : `${tagCount} ${tagCount === 1 ? 'tag' : 'tags'}`,
      source: draft.tagNames.length > 0 ? 'parsed' : 'manual',
      tokens: tokensOf('tag'),
    });
  }
  if (date && time && reminderOffsets.length > 0) {
    chips.push({
      kind: 'reminder',
      label: reminderOffsets.length === 1 ? '1 reminder' : `${reminderOffsets.length} reminders`,
      source: 'manual',
      tokens: [],
    });
  }
  if (draft.plannedDate) {
    chips.push({
      kind: 'planned',
      label: `Planned ${draft.plannedDate === input.now.date ? 'today' : draft.plannedDate}`,
      source: 'context',
      tokens: [],
    });
  }
  return chips;
}

/** The dismiss keys for clearing a parsed chip. */
export const dismissKeys = (tokens: readonly ParsedToken[]): string[] =>
  tokens.map((t) => dismissKey(t));

// ---- highlighting parsed text in the input ------------------------------------------------------------

export interface TextSegment {
  text: string;
  token: boolean;
}

/** Splits the typed text into plain and recognised parts, in order, so the input can colour the tokens. */
export function segmentText(text: string, tokens: readonly ParsedToken[]): TextSegment[] {
  const out: TextSegment[] = [];
  let at = 0;
  for (const t of [...tokens].sort((a, b) => a.start - b.start)) {
    if (t.start > at) out.push({ text: text.slice(at, t.start), token: false });
    out.push({ text: text.slice(t.start, t.end), token: true });
    at = t.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), token: false });
  return out;
}
