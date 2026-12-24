/**
 * @fileoverview The texts that take the fewest edits to become another one, for a word, a code or a
 * name that was misspelt. Pure.
 * @module services/sdg/closest
 */

/** The items whose text takes at most `maxEdits` to become `wanted`, closest first. */
export function closest<T>(
  wanted: string,
  items: readonly T[],
  textOf: (item: T) => string,
  maxEdits: number,
): readonly T[] {
  return items
    .filter((item) => Math.abs(textOf(item).length - wanted.length) <= maxEdits)
    .map((item) => ({ edits: countEdits(wanted, textOf(item)), item }))
    .filter(({ edits }) => edits <= maxEdits)
    .sort((a, b) => a.edits - b.edits)
    .map(({ item }) => item);
}

/** How many letters of a text may be wrong: one in four, so none in a text of three. */
export const editsAllowed = (text: string): number => text.length / 4;

/** Letters to add, drop, replace, or swap with their neighbour. */
function countEdits(from: string, to: string): number {
  let beforeLast: readonly number[] = [];
  let last: readonly number[] = Array.from({ length: to.length + 1 }, (_, column) => column);
  const at = (row: readonly number[], column: number): number =>
    row[column] ?? Number.POSITIVE_INFINITY;
  for (let i = 1; i <= from.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= to.length; j += 1) {
      const isSwap = from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1];
      row.push(
        Math.min(
          at(last, j) + 1,
          at(row, j - 1) + 1,
          at(last, j - 1) + (from[i - 1] === to[j - 1] ? 0 : 1),
          isSwap ? at(beforeLast, j - 2) + 1 : Number.POSITIVE_INFINITY,
        ),
      );
    }
    beforeLast = last;
    last = row;
  }
  return at(last, to.length);
}
