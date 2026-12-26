import { expect, it } from 'vitest';
import type { Row } from '../src/contracts';
import type { RowGroup } from '../src/grouping';
import { adjacentReadingRow, packReadingBands } from '../src/reading-layout';

function paper(id: number): Row {
  return {
    id,
    title: `Paper ${id}`,
    creators: '',
    year: '',
    source: '',
    type: '',
    tags: [],
    pdf: false,
    added: '',
    writable: true,
    extra: '',
  };
}

it('moves vertically to the nearest column without leaking items from folded groups', () => {
  const rows = Array.from({ length: 10 }, (_, i) => paper(i + 1));
  const groups: readonly RowGroup[] = [
    { value: 'Now', rows: rows.slice(0, 4) },
    { value: 'Later', rows: rows.slice(4, 7) },
    { value: false, rows: rows.slice(7) },
  ];
  const packed = packReadingBands(rows, groups, new Set(['Later']), 3);
  // The first group's final line contains only paper 4. The next open group is
  // immediately below it, rather than filling the unused spaces in its line.
  expect(adjacentReadingRow(packed, 3, 'ArrowDown', true)?.id).toBe(4);
  expect(adjacentReadingRow(packed, 4, 'ArrowDown', true)?.id).toBe(8);
  expect(adjacentReadingRow(packed, 10, 'ArrowUp', true)?.id).toBe(4);
  expect(adjacentReadingRow(packed, 4, 'ArrowRight', true)).toBeUndefined();
  expect(adjacentReadingRow(packed, 5, 'ArrowRight', true)).toBeUndefined();
});

it('has no horizontal skips at gallery edges or in digest', () => {
  const rows = [paper(1), paper(2), paper(3), paper(4)];
  const folded = new Set<RowGroup['value']>();
  const gallery = packReadingBands(rows, undefined, folded, 3);
  expect(adjacentReadingRow(gallery, 2, 'ArrowLeft', true)?.id).toBe(1);
  expect(adjacentReadingRow(gallery, 2, 'ArrowRight', true)?.id).toBe(3);
  expect(adjacentReadingRow(gallery, 3, 'ArrowRight', true)).toBeUndefined();
  expect(adjacentReadingRow(gallery, 4, 'ArrowLeft', true)).toBeUndefined();
  const digest = packReadingBands(rows, undefined, folded, 1);
  expect(adjacentReadingRow(digest, 2, 'ArrowUp', false)?.id).toBe(1);
  expect(adjacentReadingRow(digest, 2, 'ArrowDown', false)?.id).toBe(3);
  expect(adjacentReadingRow(digest, 2, 'ArrowRight', false)).toBeUndefined();
});
