/**
 * @fileoverview The characters a function reads through regular expressions and `indexOf`, as a
 * measure of its work that no clock takes part in.
 * @module tests/helpers/count-work
 */

/**
 * Runs `task` and counts. A global or sticky expression reads from where it starts to the end of what
 * it finds, any other one from the start of the text, and one that finds nothing reads to the end.
 * Backtracking inside one match is not seen.
 */
export function countWork(task: () => void): number {
  let characters = 0;
  const { exec } = RegExp.prototype;
  const { indexOf } = String.prototype;
  // `replace`, `match`, `matchAll`, `split` and `test` go through `exec` once it is replaced.
  RegExp.prototype.exec = function (text) {
    const from = this.global || this.sticky ? this.lastIndex : 0;
    const found = exec.call(this, text);
    const isAnchored = this.sticky || this.source.startsWith('^');
    const end = found ? found.index + found[0].length : isAnchored ? from + 1 : text.length;
    characters += Math.max(1, end - from);
    return found;
  };
  String.prototype.indexOf = function (wanted, from = 0) {
    const found = indexOf.call(this, wanted, from);
    characters += Math.max(1, (found === -1 ? this.length : found) - from);
    return found;
  };
  try {
    task();
  } finally {
    RegExp.prototype.exec = exec;
    String.prototype.indexOf = indexOf;
  }
  return characters;
}
