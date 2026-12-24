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
    .map((item) => ({ edits: countEdits(wanted, textOf(item), maxEdits), item }))
    .filter(({ edits }) => edits <= maxEdits)
    .sort((a, b) => a.edits - b.edits)
    .map(({ item }) => item);
}

/** How many letters of a text may be wrong: one in four, so none in a text of three. */
export const editsAllowed = (text: string): number => text.length / 4;

/**
 * Letters to add, drop, replace, or swap with their neighbour. When they are more than `maxEdits`, any
 * number above it. For texts whose lengths differ by at most `maxEdits`.
 *
 * One call can hold 250 misspelt places against every name of every place. So three rows are used in
 * turn, and a column is filled only where the letters to add or drop on the way there and on to the
 * end are at most `maxEdits`.
 */
function countEdits(from: string, to: string, maxEdits: number): number {
  const tooMany = Math.floor(maxEdits) + 1;
  const longerBy = to.length - from.length;
  const reachBack = Math.floor((maxEdits - longerBy) / 2);
  const reachAhead = Math.floor((maxEdits + longerBy) / 2);
  const at = (row: readonly number[], column: number): number => row[column] ?? tooMany;

  let [beforeLast, last, row] = [[], [], []] as [number[], number[], number[]];
  for (let column = 0; column <= to.length; column += 1) last[column] = column;
  let fewestInLast = 0;
  for (let i = 1; i <= from.length; i += 1) {
    const [letter, letterBefore] = [from.charCodeAt(i - 1), from.charCodeAt(i - 2)];
    const start = Math.max(1, i - reachBack);
    const end = Math.min(to.length, i + reachAhead);
    // The column on either side is read too, and still holds an older row.
    row[start - 1] = start === 1 ? i : tooMany;
    row[end + 1] = tooMany;
    let fewest = at(row, start - 1);
    for (let j = start; j <= end; j += 1) {
      const other = to.charCodeAt(j - 1);
      const isSwap = letterBefore === other && letter === to.charCodeAt(j - 2);
      const edits = Math.min(
        at(last, j) + 1,
        at(row, j - 1) + 1,
        at(last, j - 1) + (letter === other ? 0 : 1),
        isSwap ? at(beforeLast, j - 2) + 1 : tooMany,
      );
      row[j] = edits;
      fewest = Math.min(fewest, edits);
    }
    // Every way on starts from one of these two rows, from the older one by a swap.
    if (fewest >= tooMany && fewestInLast + 1 >= tooMany) return tooMany;
    fewestInLast = fewest;
    [beforeLast, last, row] = [last, row, beforeLast];
  }
  return at(last, to.length);
}
