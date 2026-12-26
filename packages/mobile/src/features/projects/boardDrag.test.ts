import {
  cardAt,
  columnAt,
  dropTarget,
  edgeDirection,
  isNoopDrop,
  stepScroll,
  type BoardGeometry,
} from './boardDrag';

// Three columns 300 wide with a 12 gap (pitch 312), 20 padding, 48 high headers; cards 80 high with 8 between.
const card = (id: string, i: number) => ({ id, y: i * 88, height: 80 });
const geo = (over: Partial<BoardGeometry> = {}): BoardGeometry => ({
  pitch: 312,
  columnWidth: 300,
  leftPad: 20,
  headerHeight: 48,
  scrollX: 0,
  columns: [
    { id: null, cards: [card('a', 0), card('b', 1), card('c', 2)], scrollY: 0 },
    { id: 's1', cards: [card('d', 0)], scrollY: 0 },
    { id: 's2', cards: [], scrollY: 0 },
  ],
  ...over,
});

describe('columnAt', () => {
  it('maps x to a column, allowing for padding and the horizontal scroll', () => {
    expect(columnAt(geo(), 30)).toBe(0);
    expect(columnAt(geo(), 331)).toBe(0);
    expect(columnAt(geo(), 332)).toBe(1);
    expect(columnAt(geo({ scrollX: 312 }), 30)).toBe(1);
  });

  it('clamps to the first and last column and handles an empty board', () => {
    expect(columnAt(geo(), -50)).toBe(0);
    expect(columnAt(geo(), 5000)).toBe(2);
    expect(columnAt(geo({ columns: [] }), 10)).toBe(-1);
  });
});

describe('cardAt', () => {
  it('finds the card under a point, in board coordinates', () => {
    // Column 0 starts at x 20; header 48 high; card b spans y 136 to 216.
    expect(cardAt(geo(), 100, 150)).toEqual({
      id: 'b',
      columnIndex: 0,
      cardIndex: 1,
      left: 20,
      top: 136,
      width: 300,
      height: 80,
    });
    expect(cardAt(geo(), 400, 60)?.id).toBe('d');
  });

  it('is null over a header, a gap, the space between columns or empty space', () => {
    expect(cardAt(geo(), 100, 20)).toBeNull(); // header
    expect(cardAt(geo(), 100, 132)).toBeNull(); // 4 px gap between a and b
    expect(cardAt(geo(), 325, 100)).toBeNull(); // between column 0 and 1
    expect(cardAt(geo(), 100, 700)).toBeNull(); // below the last card
    expect(cardAt(geo({ columns: [] }), 100, 100)).toBeNull();
  });

  it('allows for both scrolls', () => {
    const g = geo({
      scrollX: 312,
      columns: [
        { id: null, cards: [card('a', 0)], scrollY: 0 },
        { id: 's1', cards: [card('d', 0), card('e', 1)], scrollY: 88 },
      ],
    });
    // Column 1 is now at x 20; e (y 88) is at the top of the column after scrolling by 88.
    expect(cardAt(g, 100, 60)?.id).toBe('e');
  });
});

describe('dropTarget', () => {
  // Card a spans y 48 to 128 (middle 88), b 136 to 216 (middle 176), c 224 to 304 (middle 264).
  it('counts the cards whose middle is above the finger', () => {
    expect(dropTarget(geo(), 40, 60, 'x')).toEqual({ columnIndex: 0, index: 0 });
    expect(dropTarget(geo(), 40, 100, 'x')).toEqual({ columnIndex: 0, index: 1 });
    expect(dropTarget(geo(), 40, 200, 'x')).toEqual({ columnIndex: 0, index: 2 });
    expect(dropTarget(geo(), 40, 900, 'x')).toEqual({ columnIndex: 0, index: 3 });
  });

  it('ignores the dragged card itself', () => {
    // Dragging b: the others are a and c. A finger at b's own place lands between them.
    expect(dropTarget(geo(), 40, 176, 'b')).toEqual({ columnIndex: 0, index: 1 });
    expect(dropTarget(geo(), 40, 900, 'b')).toEqual({ columnIndex: 0, index: 2 });
  });

  it('goes into an empty column at index 0', () => {
    expect(dropTarget(geo(), 650, 300, 'a')).toEqual({ columnIndex: 2, index: 0 });
  });

  it('allows for the column being scrolled down', () => {
    const scrolled = geo({
      columns: [{ id: null, cards: [card('a', 0), card('b', 1), card('c', 2)], scrollY: 100 }],
    });
    // a's middle is now 88 - 100 = -12 (off the top); b's is 76; c's is 164.
    expect(dropTarget(scrolled, 40, 100, 'x')).toEqual({ columnIndex: 0, index: 2 });
  });

  it('is null when there are no columns', () => {
    expect(dropTarget(geo({ columns: [] }), 40, 40, 'x')).toBeNull();
  });
});

describe('auto-scroll helpers', () => {
  it('scrolls towards an edge only inside the edge zone', () => {
    expect(edgeDirection(10, 400, 40)).toBe(-1);
    expect(edgeDirection(200, 400, 40)).toBe(0);
    expect(edgeDirection(380, 400, 40)).toBe(1);
  });

  it('steps and stays inside the content', () => {
    expect(stepScroll(100, 1, 12, 500)).toBe(112);
    expect(stepScroll(100, -1, 12, 500)).toBe(88);
    expect(stepScroll(5, -1, 12, 500)).toBe(0);
    expect(stepScroll(495, 1, 12, 500)).toBe(500);
    expect(stepScroll(0, 1, 12, -20)).toBe(0);
    expect(stepScroll(100, 0, 12, 500)).toBe(100);
  });
});

describe('isNoopDrop', () => {
  it('is true only for the same column and the same place', () => {
    expect(isNoopDrop(0, 1, { columnIndex: 0, index: 1 })).toBe(true);
    expect(isNoopDrop(0, 1, { columnIndex: 0, index: 2 })).toBe(false);
    expect(isNoopDrop(0, 1, { columnIndex: 1, index: 1 })).toBe(false);
  });
});
