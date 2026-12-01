import { z } from 'zod';
import { normalizeTime } from '../domain/dates';

/** Colour swatch keys (docs/02 2.2). Mirrors `swatches` in the mobile design tokens; a mobile test keeps them equal. */
export const SWATCH_KEYS = [
  'moss', 'teal', 'sky', 'indigo', 'plum', 'rose', 'brick', 'amber', 'olive', 'slate',
] as const; // prettier-ignore
export const swatchSchema = z.enum(SWATCH_KEYS);
export type Swatch = z.infer<typeof swatchSchema>;

export const uuidSchema = z.uuid();
/** A calendar day, `YYYY-MM-DD`. */
export const daySchema = z.iso.date();
/** An instant. Postgres returns an offset form, the app writes `Z`; both parse. */
export const instantSchema = z.iso.datetime({ offset: true });
/** A wall-clock time. Postgres returns `HH:MM:SS`; the app stores `HH:mm`. Output is always `HH:mm`. */
export const timeSchema = z.iso.time().transform((t, ctx) => {
  const n = normalizeTime(t);
  if (n === null) {
    ctx.addIssue({ code: 'custom', message: 'Invalid time' });
    return z.NEVER;
  }
  return n;
});

/** Fractional-index key (doc 04 4.2). */
export const positionSchema = z.string().min(1).max(64);
/** Lucide icon name, kebab-case. */
export const iconSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(40);

export const priorityLevels = [0, 1, 2, 3, 4] as const;
export const prioritySchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);

/** Columns every synced row carries (doc 05 5.1 SYNC_COLS). */
export const syncColumns = {
  id: uuidSchema,
  user_id: uuidSchema,
  created_at: instantSchema,
  updated_at: instantSchema,
  server_updated_at: instantSchema,
  deleted_at: instantSchema.nullable(),
};

/** Trimmed text with a length range, as the DB check constraints define it. */
export const text = (min: number, max: number) => z.string().trim().min(min).max(max);
