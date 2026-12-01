/**
 * Deterministic row ids (doc 04 4.5): rows that must be unique per natural key get a UUIDv5 so two
 * offline devices create the SAME row and the server merges them instead of duplicating:
 *   task_tags        (task_id + tag_id)
 *   task_completions (task_id + occurrence_date)
 *   habit_logs       (habit_id + log_date)
 *   user_preferences (id = the user's id)
 *
 * UUIDv5 needs SHA-1, which is not available synchronously on React Native or in every Deno build, so a
 * small implementation lives here. It is checked against Node's `crypto` in `ids.test.ts`.
 */

/**
 * The namespace for every deterministic id in the app. NEVER change it: two devices on different app
 * versions would stop agreeing on ids and duplicate rows.
 */
export const ID_NAMESPACE = '955dcd61-54f3-4d34-b82b-5985cb6a599c';

function utf8(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000)
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return out;
}

const rotl = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;

/** SHA-1 of a byte array (FIPS 180-4). */
function sha1(bytes: number[]): number[] {
  const msg = bytes.slice();
  const bitLen = msg.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  for (const word of [hi, lo]) {
    msg.push((word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff);
  }

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Array<number>(80);

  for (let i = 0; i < msg.length; i += 64) {
    for (let t = 0; t < 16; t++) {
      w[t] =
        ((msg[i + t * 4]! << 24) |
          (msg[i + t * 4 + 1]! << 16) |
          (msg[i + t * 4 + 2]! << 8) |
          msg[i + t * 4 + 3]!) >>>
        0;
    }
    for (let t = 16; t < 80; t++) w[t] = rotl(w[t - 3]! ^ w[t - 8]! ^ w[t - 14]! ^ w[t - 16]!, 1);

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let t = 0; t < 80; t++) {
      let f: number;
      let k: number;
      if (t < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (t < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (t < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl(a, 5) + (f >>> 0) + e + k + w[t]!) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out: number[] = [];
  for (const h of [h0, h1, h2, h3, h4]) {
    out.push((h >>> 24) & 0xff, (h >>> 16) & 0xff, (h >>> 8) & 0xff, h & 0xff);
  }
  return out;
}

function uuidToBytes(uuid: string): number[] {
  const hex = uuid.replaceAll('-', '');
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) throw new RangeError(`Invalid UUID: ${uuid}`);
  return Array.from({ length: 16 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
}

/** RFC 9562 UUIDv5 (name-based, SHA-1). */
export function uuidV5(name: string, namespace: string = ID_NAMESPACE): string {
  const hash = sha1([...uuidToBytes(namespace), ...utf8(name)]).slice(0, 16);
  hash[6] = (hash[6]! & 0x0f) | 0x50;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** `task_tags.id` for a task and tag. */
export const taskTagId = (taskId: string, tagId: string) => uuidV5(`task_tag:${taskId}:${tagId}`);

/** `task_completions.id` for a task and the occurrence date that was completed. */
export const taskCompletionId = (taskId: string, occurrenceDate: string) =>
  uuidV5(`task_completion:${taskId}:${occurrenceDate}`);

/** `habit_logs.id` for a habit and a day. */
export const habitLogId = (habitId: string, logDate: string) =>
  uuidV5(`habit_log:${habitId}:${logDate}`);
