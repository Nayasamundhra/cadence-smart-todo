import { describe, expect, it } from 'vitest';
import {
  comparePositions,
  hasCollision,
  normalize,
  positionAfter,
  positionBefore,
  positionBetween,
  positionForIndex,
  positionsBetween,
} from './ordering';

const sortKeys = (keys: string[]) => [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); // byte-wise

describe('ordering', () => {
  it('starts a list with the classic first key', () => {
    expect(positionBetween(null, null)).toBe('a0');
  });

  it('appends and prepends', () => {
    const a = positionAfter(null);
    const b = positionAfter(a);
    const c = positionBefore(a);
    expect(sortKeys([a, b, c])).toEqual([c, a, b]);
  });

  it('inserts between two keys without touching them', () => {
    const mid = positionBetween('a0', 'a1');
    expect(mid > 'a0' && mid < 'a1').toBe(true);
  });

  it('keeps inserting at the same spot', () => {
    let lo = 'a0';
    const hi = 'a1';
    for (let i = 0; i < 50; i++) {
      const k = positionBetween(lo, hi);
      expect(k > lo && k < hi).toBe(true);
      lo = k;
    }
  });

  it('generates many increasing keys at once', () => {
    const keys = positionsBetween('a0', 'a1', 25);
    expect(keys).toHaveLength(25);
    expect(sortKeys(keys)).toEqual(keys);
    expect(new Set(keys).size).toBe(25);
    expect(keys[0]! > 'a0' && keys[24]! < 'a1').toBe(true);
  });

  it('sorts byte-wise, so uppercase heads come before lowercase (matches COLLATE "C")', () => {
    expect(sortKeys(['a1', 'B0', 'a0V'])).toEqual(['B0', 'a0V', 'a1']);
    const before = positionBefore('a0');
    expect(before < 'a0').toBe(true);
  });

  it('compares by key, then id', () => {
    expect(comparePositions({ position: 'a0', id: 'z' }, { position: 'a1', id: 'a' })).toBeLessThan(
      0,
    );
    expect(comparePositions({ position: 'a0', id: 'a' }, { position: 'a0', id: 'b' })).toBeLessThan(
      0,
    );
    expect(comparePositions({ position: 'a0', id: 'a' }, { position: 'a0', id: 'a' })).toBe(0);
  });

  describe('positionForIndex', () => {
    const list = [{ position: 'a0' }, { position: 'a1' }, { position: 'a2' }];
    it('moves to the front, the middle and the end', () => {
      expect(positionForIndex(list, 0)! < 'a0').toBe(true);
      const mid = positionForIndex(list, 1)!;
      expect(mid > 'a0' && mid < 'a1').toBe(true);
      expect(positionForIndex(list, 3)! > 'a2').toBe(true);
    });
    it('clamps an out-of-range index', () => {
      expect(positionForIndex(list, 99)! > 'a2').toBe(true);
      expect(positionForIndex(list, -4)! < 'a0').toBe(true);
    });
    it('works for an empty list', () => {
      expect(positionForIndex([], 0)).toBe('a0');
    });
    it('returns null when the neighbours share a key (needs normalising)', () => {
      expect(positionForIndex([{ position: 'a1' }, { position: 'a1' }], 1)).toBeNull();
    });
  });

  it('detects collisions', () => {
    expect(hasCollision([{ position: 'a0' }, { position: 'a1' }])).toBe(false);
    expect(hasCollision([{ position: 'a0' }, { position: 'a0' }])).toBe(true);
    expect(hasCollision([{ position: 'a1' }, { position: 'a0' }])).toBe(true);
    expect(hasCollision([])).toBe(false);
  });

  it('normalises a list into distinct increasing keys, keeping the order', () => {
    const out = normalize(['x', 'y', 'z']);
    expect(out.map((o) => o.id)).toEqual(['x', 'y', 'z']);
    expect(sortKeys(out.map((o) => o.position))).toEqual(out.map((o) => o.position));
    expect(new Set(out.map((o) => o.position)).size).toBe(3);
    expect(normalize([])).toEqual([]);
  });
});
