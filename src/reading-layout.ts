import type { Row } from './contracts';
import type { RowGroup } from './grouping';
import type { VirtualRow } from './virtual-layout';

// Gallery virtualizes whole grid rows. Each row starts with a real item (its stable
// virtual key); any remaining cells share that row's vertical position.
export type ReadingBand = VirtualRow & { rest?: readonly Row[] };

export interface ReadingRows {
  bands: readonly ReadingBand[];
  positions: ReadonlyMap<number, { band: number; column: number }>;
}

export function packReadingBands(
  rows: readonly Row[],
  groups: readonly RowGroup[] | undefined,
  folded: ReadonlySet<RowGroup['value']>,
  columns: number,
): ReadingRows {
  const bands: ReadingBand[] = [];
  const positions = new Map<number, { band: number; column: number }>();

  function pack(items: readonly Row[]) {
    for (let start = 0; start < items.length; start += columns) {
      const row = items[start]!;
      const band = bands.length;
      positions.set(row.id, { band, column: 0 });
      const end = Math.min(start + columns, items.length);
      const entry: ReadingBand = { kind: 'item', key: `item:${row.id}`, row };
      if (end > start + 1) {
        entry.rest = items.slice(start + 1, end);
        for (let index = start + 1; index < end; index++) {
          positions.set(items[index]!.id, { band, column: index - start });
        }
      }
      bands.push(entry);
    }
  }

  if (groups) {
    for (const group of groups) {
      const closed = folded.has(group.value);
      bands.push({
        kind: 'group',
        key: `group:${JSON.stringify(group.value)}`,
        group,
        folded: closed,
      });
      if (!closed) pack(group.rows);
    }
  } else pack(rows);

  return { bands, positions };
}

export function adjacentReadingRow(
  { bands, positions }: ReadingRows,
  id: number,
  key: string,
  gallery: boolean,
): Row | undefined {
  const position = positions.get(id);
  if (!position) return;
  const { band, column } = position;
  const current = bands[band];
  if (current?.kind !== 'item') return;
  if (gallery && key === 'ArrowLeft') {
    return column === 1 ? current.row : current.rest?.[column - 2];
  }
  if (gallery && key === 'ArrowRight') return current.rest?.[column];
  const step = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
  if (!step) return;
  for (let index = band + step; index >= 0 && index < bands.length; index += step) {
    const entry = bands[index]!;
    if (entry.kind === 'item') {
      return column && entry.rest ? entry.rest[Math.min(column, entry.rest.length) - 1] : entry.row;
    }
  }
}
