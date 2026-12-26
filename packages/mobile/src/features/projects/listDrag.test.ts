import { END, listDropTarget, listPlaceOf, type ListRowMeta } from './listDrag';

// Headers 40 high, tasks 60 high, stacked:
// 0 none header 0-40, 1 a 40-100, 2 b 100-160, 3 s1 header 160-200, 4 c 200-260, 5 s2 header 260-300, 6 add 300-360
const rows: ListRowMeta[] = [
  { kind: 'section', sectionId: null },
  { kind: 'task', sectionId: null, taskId: 'a' },
  { kind: 'task', sectionId: null, taskId: 'b' },
  { kind: 'section', sectionId: 's1' },
  { kind: 'task', sectionId: 's1', taskId: 'c' },
  { kind: 'section', sectionId: 's2' },
  { kind: 'other' },
];
const heights = [40, 60, 60, 40, 60, 40, 60];
const rects = heights.map((height, i) => ({
  y: heights.slice(0, i).reduce((sum, h) => sum + h, 0),
  height,
}));
const drop = (y: number, dragged: string, collapsed: (string | null)[] = []) =>
  listDropTarget(
    rows,
    (i) => rects[i],
    y,
    dragged,
    (id) => collapsed.includes(id),
  );

describe('listDropTarget', () => {
  it('lands between two tasks of the same section, at the line under the one above', () => {
    expect(drop(80, 'c')).toEqual({ sectionId: null, index: 1, lineY: 100 });
    expect(drop(140, 'c')).toEqual({ sectionId: null, index: 2, lineY: 160 });
  });

  it('does not count the dragged task itself', () => {
    expect(drop(140, 'a')).toEqual({ sectionId: null, index: 1, lineY: 160 });
  });

  it('crosses into another section once past the middle of its header', () => {
    expect(drop(179, 'a')).toMatchObject({ sectionId: null, index: 1 });
    expect(drop(181, 'a')).toEqual({ sectionId: 's1', index: 0, lineY: 200 });
    expect(drop(250, 'a')).toEqual({ sectionId: 's1', index: 1, lineY: 260 });
  });

  it('lands in an empty section, also when the finger is over or below the Add section row', () => {
    expect(drop(290, 'a')).toEqual({ sectionId: 's2', index: 0, lineY: 300 });
    expect(drop(5000, 'a')).toEqual({ sectionId: 's2', index: 0, lineY: 300 });
  });

  it('above the first header is still the top of the first section', () => {
    expect(drop(-50, 'b')).toEqual({ sectionId: null, index: 0, lineY: 40 });
  });

  it('a drop on a collapsed section goes to its end', () => {
    expect(drop(290, 'a', ['s2'])).toEqual({ sectionId: 's2', index: END, lineY: 300 });
  });

  it('skips rows that have not been measured, and is null for an empty list', () => {
    expect(
      listDropTarget(
        rows,
        (i) => (i === 2 ? undefined : rects[i]),
        140,
        'c',
        () => false,
      ),
    ).toMatchObject({ sectionId: null, index: 1 });
    expect(
      listDropTarget(
        [],
        () => undefined,
        10,
        'a',
        () => false,
      ),
    ).toBeNull();
  });
});

describe('listPlaceOf', () => {
  it('gives the section and place of a task, or null when it is not shown', () => {
    expect(listPlaceOf(rows, 'b')).toEqual({ sectionId: null, index: 1 });
    expect(listPlaceOf(rows, 'c')).toEqual({ sectionId: 's1', index: 0 });
    expect(listPlaceOf(rows, 'zzz')).toBeNull();
  });
});
