/**
 * @fileoverview The HTML of a definition report to markdown. Pure, and linear in the input's length.
 *
 * Module contract:
 * - No text is lost. A tag without a rule here is dropped and its text kept. Images alone are left
 *   out, and each one is replaced by `IMAGE_NOTE` and counted.
 * - Text never becomes syntax. Whatever markdown would read as a heading, a list, a link or a cell
 *   border is escaped, once per line, after the text of neighbouring tags has been joined.
 *
 * @module services/metadata/html-to-markdown
 */

/** Converted text. */
export interface ConvertedText {
  /** Embedded images replaced by a line that says so. */
  readonly imagesOmitted: number;
  readonly markdown: string;
}

/** Entities are decoded here and only here, so pass the section text as the XML parser returns it. */
export function htmlToMarkdown(html: string): ConvertedText {
  const converter = new Converter();
  const blocks = converter.convert(parseHtml(html), 0, 'page');
  return { imagesOmitted: converter.imagesOmitted, markdown: stack(blocks).join('\n') };
}

/** The text alone, one entry per paragraph or line, unescaped and without footnotes. For names and lists of names. */
export function htmlToPlainLines(html: string): string[] {
  const flow = new Flow('plain');
  new Converter({ isPlain: true }).walk(parseHtml(html), 0, flow);
  return splitAtBreaks(flow.pieces)
    .map((pieces) => collapse(textIn(pieces)))
    .filter((line) => line !== '');
}

const IMAGE_NOTE = '[image in the source; see the PDF]';

/* Reading the HTML */

interface HtmlElement {
  /** As written, entities included. */
  readonly attributes: string;
  readonly children: HtmlNode[];
  readonly name: string;
}

/** Text is as written, entities included. */
type HtmlNode = HtmlElement | string;

/** Elements that never have an end tag. */
const VOID_ELEMENTS: ReadonlySet<string> = new Set(['br', 'col', 'hr', 'img', 'input', 'wbr']);

/** Deepest nesting kept, so that no input can exhaust the stack. Tags below it are dropped and their text kept. */
const MAX_DEPTH = 256;

/** Reads any input: a `<` that opens no tag is text, and so is everything after a tag that never closes. */
function parseHtml(html: string): readonly HtmlNode[] {
  const root: HtmlElement = { attributes: '', children: [], name: '' };
  const open = [root];
  /** How many elements of each name are open, so that a stray end tag costs no search. */
  const openCount = new Map<string, number>();
  const findTagEnd = createTagEndFinder(html);
  const append = (node: HtmlNode) => open.at(-1)?.children.push(node);
  const closeUpTo = (name: string) => {
    for (let closed = open.pop(); closed; closed = open.pop()) {
      openCount.set(closed.name, (openCount.get(closed.name) ?? 0) - 1);
      if (closed.name === name) break;
    }
  };
  const tagStart = /<(?:(\/?)([a-z][^\s/>]*)|[!?])/iy;

  let textFrom = 0;
  let at = html.indexOf('<');
  while (at !== -1) {
    tagStart.lastIndex = at;
    const tag = tagStart.exec(html);
    if (!tag) {
      at = html.indexOf('<', at + 1);
      continue;
    }
    const end = findTagEnd(tagStart.lastIndex);
    if (end === -1) break;
    if (at > textFrom) append(html.slice(textFrom, at));

    const name = tag[2]?.toLowerCase();
    const attributes = html.slice(tagStart.lastIndex, end);
    if (name !== undefined && tag[1] === '/') {
      if (openCount.get(name)) closeUpTo(name);
    } else if (name !== undefined) {
      // As in a browser, a link ends where the next one starts.
      if (name === 'a' && openCount.get(name)) closeUpTo(name);
      const element: HtmlElement = { attributes, children: [], name };
      append(element);
      const isEmpty = VOID_ELEMENTS.has(name) || attributes.endsWith('/');
      if (!isEmpty && open.length < MAX_DEPTH) {
        open.push(element);
        openCount.set(name, (openCount.get(name) ?? 0) + 1);
      }
    }
    textFrom = end + 1;
    at = html.indexOf('<', textFrom);
  }
  if (textFrom < html.length) append(html.slice(textFrom));
  return root.children;
}

/**
 * Finds the `>` that ends a tag, skipping those inside quotes. A quote that never closes would send
 * every later search to the end of the input, so after the first one quotes no longer count.
 */
function createTagEndFinder(html: string): (from: number) => number {
  const delimiter = /["'>]/g;
  let quotesClose = true;
  return (from) => {
    delimiter.lastIndex = from;
    while (quotesClose) {
      const found = delimiter.exec(html);
      if (found?.[0] === '>') return found.index;
      const closing = found ? html.indexOf(found[0], found.index + 1) : -1;
      if (closing === -1) quotesClose = false;
      delimiter.lastIndex = closing + 1;
    }
    return html.indexOf('>', from);
  };
}

function attributeOf(element: HtmlElement, name: string): string | undefined {
  const attributes = element.attributes.matchAll(
    /([^\s=>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
  );
  for (const [, key, double, single, bare] of attributes) {
    if (key?.toLowerCase() === name) return decode(double ?? single ?? bare ?? '');
  }
  return;
}

/** The named references these reports use. Any other name stays as written. */
const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['apos', "'"],
  ['gt', '>'],
  ['lt', '<'],
  ['nbsp', ' '],
  ['quot', '"'],
]);

/** Decodes each reference once, so `&amp;lt;` comes back as the text `&lt;`. */
function decode(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi,
    (
      reference: string,
      decimal: string | undefined,
      hex: string | undefined,
      name: string | undefined,
    ) => {
      if (name !== undefined) return NAMED_ENTITIES.get(name) ?? reference;
      const code = decimal === undefined ? Number.parseInt(hex ?? '', 16) : Number(decimal);
      const isCharacter = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
      return isCharacter ? String.fromCodePoint(code) : reference;
    },
  );
}

const isBlank = (node: HtmlNode): boolean => typeof node === 'string' && node.trim() === '';

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim();

/* From elements to blocks */

/**
 * Where output goes, which decides what a line break is and what needs escaping: the page itself, a
 * table cell, a single line (a heading, the text of a link), or plain text without any markdown.
 */
type Place = 'cell' | 'line' | 'page' | 'plain';

/** A set of the two flags below. */
type Style = number;
const ITALIC = 1;
const BOLD = 2;

/** One stretch of a paragraph. `text` is the source's, decoded and not yet escaped; `markup` is finished markdown. */
interface Piece {
  readonly kind: 'break' | 'gap' | 'markup' | 'text';
  readonly style: Style;
  readonly text: string;
}

const BREAK: Piece = { kind: 'break', style: 0, text: '' };
const GAP: Piece = { kind: 'gap', style: 0, text: ' ' };

/** Finished lines that stand together. */
interface Block {
  readonly isList: boolean;
  readonly lines: readonly string[];
}

/** Collects the pieces of a paragraph until something ends it. */
class Flow {
  readonly blocks: Block[] = [];
  pieces: Piece[] = [];
  readonly place: Place;

  constructor(place: Place) {
    this.place = place;
  }

  add(kind: 'markup' | 'text', text: string, style: Style): void {
    this.pieces.push({ kind, style, text });
  }

  /** Called at both edges of every block element. Where there is only one line, the edge is a gap between words. */
  endParagraph(): void {
    if (this.place === 'line') this.pieces.push(GAP);
    else if (this.place === 'plain') this.pieces.push(BREAK);
    else {
      const place = this.place;
      const lines = splitAtBreaks(this.pieces)
        .map((pieces) => renderLine(pieces, place))
        .filter((line) => line !== '');
      this.pieces = [];
      this.addBlock(
        place === 'cell'
          ? lines
          : lines.map((line, i) => (i < lines.length - 1 ? `${line}\\` : line)),
      );
    }
  }

  addBlock(lines: readonly string[], isList = false): void {
    if (lines.length > 0) this.blocks.push({ isList, lines });
  }
}

/** Elements that stand on their own lines and have no rule of their own. */
const BLOCK_ELEMENTS: ReadonlySet<string> = new Set(
  'address article blockquote caption dd div dl dt figcaption figure hr li ol p pre section table tbody td tfoot th thead tr ul'.split(
    ' ',
  ),
);

/** The most columns one cell may span, the limit HTML itself sets. */
const MAX_COLUMN_SPAN = 1000;

/** Characters that the repeats of spanning cells may add to one text. The widest real tables need a few thousand. */
const MAX_REPEATED = 1_000_000;

class Converter {
  imagesOmitted = 0;
  readonly #isPlain: boolean;
  #repeatsLeft = MAX_REPEATED;

  constructor({ isPlain = false }: { readonly isPlain?: boolean } = {}) {
    this.#isPlain = isPlain;
  }

  convert(nodes: readonly HtmlNode[], style: Style, place: 'cell' | 'page'): readonly Block[] {
    const flow = new Flow(place);
    this.walk(nodes, style, flow);
    flow.endParagraph();
    return flow.blocks;
  }

  walk(nodes: readonly HtmlNode[], style: Style, flow: Flow): void {
    for (const node of nodes) {
      if (typeof node === 'string') flow.add('text', decode(node), style);
      else this.#element(node, style, flow);
    }
  }

  #element(element: HtmlElement, style: Style, flow: Flow): void {
    const { children, name } = element;
    const hasBlocks = flow.place === 'page' || flow.place === 'cell';
    switch (name) {
      case 'b':
      case 'strong':
        this.walk(children, style | BOLD, flow);
        return;
      case 'em':
      case 'i':
        this.walk(children, style | ITALIC, flow);
        return;
      case 'br':
        flow.pieces.push(flow.place === 'line' ? GAP : BREAK);
        return;
      case 'img':
        this.imagesOmitted += 1;
        flow.add('markup', IMAGE_NOTE, style);
        return;
      case 'a':
        this.#link(element, style, flow);
        return;
      case 'sub':
      case 'sup':
        this.#script(element, style, flow);
        return;
      case 'math':
        for (const [i, line] of linearMath(element).split('\n').entries()) {
          if (i > 0) flow.pieces.push(flow.place === 'line' ? GAP : BREAK);
          flow.add('text', line, style);
        }
        return;
      case 'ol':
      case 'ul':
        if (!hasBlocks) break;
        flow.endParagraph();
        flow.addBlock(this.#list(element, style, flow.place), true);
        return;
      case 'table':
        if (!hasBlocks) break;
        flow.endParagraph();
        this.#table(element, style, flow);
        return;
      case 'div':
        if (this.#footnote(element, flow)) return;
        break;
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        flow.endParagraph();
        if (flow.place === 'page') {
          // Reports put bold inside their headings, which are bold as they are.
          const pieces = this.#inline(children, style).map((piece) => ({
            ...piece,
            style: piece.style & ~BOLD,
          }));
          const line = renderLine(pieces, 'line');
          // A heading drops a run of `#` at its end.
          const text = line.replace(/(^| )(#+)$/, '$1\\$2');
          if (text !== '') flow.addBlock([`${'#'.repeat(Number(name[1]))} ${text}`]);
        } else {
          this.walk(children, style, flow);
          flow.endParagraph();
        }
        return;
      }
      default:
    }
    const isBlock = BLOCK_ELEMENTS.has(name);
    if (isBlock) flow.endParagraph();
    this.walk(children, style, flow);
    if (isBlock) flow.endParagraph();
  }

  /** The content as the pieces of one line, whatever blocks it holds. */
  #inline(nodes: readonly HtmlNode[], style: Style): Piece[] {
    const flow = new Flow('line');
    this.walk(nodes, style, flow);
    return flow.pieces;
  }

  #link(element: HtmlElement, style: Style, flow: Flow): void {
    const pieces = this.#inline(element.children, 0);
    const target = (attributeOf(element, 'href') ?? '').replace(/[\t\n\r]/g, '').trim();
    const words = collapse(textIn(pieces));
    const note = target.startsWith('#footnote-') ? /^\[(\d+)\]$/.exec(words)?.[1] : undefined;
    if (note !== undefined) {
      flow.add('markup', `[^${note}]`, style);
      return;
    }
    const label = renderLine(pieces, 'label');
    if (this.#isPlain || label === '' || !/^https?:\/\//i.test(target)) {
      for (const { kind, style: own, text } of pieces) {
        flow.pieces.push({ kind, style: own | style, text });
      }
      return;
    }
    const isBare = words === target && !/[\s<>]/.test(target);
    if (/^\s/.test(textIn(pieces))) flow.pieces.push(GAP);
    flow.add(
      'markup',
      isBare ? `<${target}>` : `[${label}](<${target.replace(/[\\<>]/g, '\\$&')}>)`,
      style,
    );
    if (/\s$/.test(textIn(pieces.slice(-1)))) flow.pieces.push(GAP);
  }

  #script({ children, name }: HtmlElement, style: Style, flow: Flow): void {
    const pieces = this.#inline(children, style);
    // Reports raise the mark of a footnote, and markdown does that itself.
    const isNoteMark = pieces.some(({ kind, text }) => kind === 'markup' && text.startsWith('[^'));
    if (isNoteMark) {
      for (const piece of pieces) flow.pieces.push(piece);
      return;
    }
    const mark = name === 'sup' ? '^' : '_';
    if (pieces.some(({ kind }) => kind === 'markup')) {
      flow.add('text', `${mark}(`, style);
      for (const piece of pieces) flow.pieces.push(piece);
      flow.add('text', ')', style);
      return;
    }
    const text = textIn(pieces);
    const content = collapse(text);
    if (/^\s/.test(text)) flow.pieces.push(GAP);
    if (content === '') return;
    const forms = name === 'sup' ? SUPERSCRIPTS : SUBSCRIPTS;
    const characters = Array.from(content, (character) => forms.get(character));
    flow.add(
      'text',
      characters.includes(undefined) ? `${mark}(${content})` : characters.join(''),
      style,
    );
    if (/\s$/.test(text)) flow.pieces.push(GAP);
  }

  /** The text of a footnote: `<div><sup class="footnote-number">1</sup><p>…</p></div>`. False for any other `div`. */
  #footnote({ children }: HtmlElement, flow: Flow): boolean {
    const [number, ...text] = children.filter((child) => !isBlank(child));
    if (typeof number !== 'object' || attributeOf(number, 'class') !== 'footnote-number') {
      return false;
    }
    if (flow.place === 'plain') return true;
    if (flow.place === 'line') return false;
    const mark = `[^${collapse(textIn(this.#inline(number.children, 0)))}]:`;
    flow.endParagraph();
    flow.addBlock(hang(`${mark} `, 4, stack(this.convert(text, 0, flow.place))));
    return true;
  }

  #list({ children, name }: HtmlElement, style: Style, place: Place): string[] {
    const itemPlace = place === 'cell' ? 'cell' : 'page';
    return children
      .filter((child) => !isBlank(child))
      .flatMap((child, i) => {
        const isItem = typeof child === 'object' && child.name === 'li';
        const blocks = this.convert(isItem ? child.children : [child], style, itemPlace);
        const marker = name === 'ol' ? `${i + 1}. ` : '- ';
        return hang(marker, marker.length, stack(blocks, { tightLists: true }));
      });
  }

  /** Anything outside the rows, a caption for one, comes before the table. */
  #table({ children }: HtmlElement, style: Style, flow: Flow): void {
    const rows: HtmlElement[] = [];
    const collectRows = (nodes: readonly HtmlNode[]): void => {
      for (const node of nodes) {
        if (typeof node === 'object' && node.name === 'tr') rows.push(node);
        else if (typeof node === 'object' && /^t(?:body|foot|head)$/.test(node.name)) {
          collectRows(node.children);
        } else if (!isBlank(node)) this.walk([node], style, flow);
      }
    };
    collectRows(children);
    flow.endParagraph();

    const grid = this.#grid(rows, style).filter((cells) => cells.some((cell) => cell !== ''));
    if (flow.place === 'cell') {
      // A table inside a cell keeps its rows and its words. Its borders would be taken for those of the outer one.
      flow.addBlock(grid.map((cells) => cells.join(' \\| ')));
      return;
    }
    const width = Math.max(...grid.map((cells) => cells.length));
    const [header, ...body] = grid.map((cells) => {
      const padding = Array<string>(width - cells.length).fill('');
      return `| ${[...cells, ...padding].join(' | ')} |`;
    });
    if (header === undefined) return;
    flow.addBlock([header, `| ${Array<string>(width).fill('---').join(' | ')} |`, ...body]);
  }

  /** The cells of each row, a cell that spans several rows or columns repeated in each of them. */
  #grid(rows: readonly HtmlElement[], style: Style): string[][] {
    /** By column, the cell from a row above that still reaches down. */
    const reaching: { rowsLeft: number; text: string }[] = [];
    return rows.map(({ children }) => {
      const cells: string[] = [];
      const takeReaching = () => {
        for (let above = reaching[cells.length]; above?.rowsLeft; above = reaching[cells.length]) {
          if (!this.#canRepeat(above.text)) return;
          above.rowsLeft -= 1;
          cells.push(above.text);
        }
      };
      for (const child of children) {
        if (isBlank(child)) continue;
        takeReaching();
        const isCell = typeof child === 'object' && (child.name === 'td' || child.name === 'th');
        const text = this.convert(isCell ? child.children : [child], style, 'cell')
          .flatMap(({ lines }) => lines)
          .join('<br>');
        const columns = isCell ? Math.min(spanOf(child, 'colspan'), MAX_COLUMN_SPAN) : 1;
        const rowsLeft = isCell ? spanOf(child, 'rowspan') - 1 : 0;
        for (let i = 0; i < columns && (i === 0 || this.#canRepeat(text)); i++) {
          reaching[cells.length] = { rowsLeft, text };
          cells.push(text);
        }
      }
      takeReaching();
      return cells;
    });
  }

  #canRepeat(text: string): boolean {
    // The borders of the cell count too, since a blank one takes room as well.
    this.#repeatsLeft -= text.length + 3;
    return this.#repeatsLeft > 0;
  }
}

function spanOf(cell: HtmlElement, name: 'colspan' | 'rowspan'): number {
  return Math.max(1, Number.parseInt(attributeOf(cell, name) ?? '1', 10) || 1);
}

/** Blank lines between blocks. `tightLists` leaves out the one before a list, as inside a list item. */
function stack(
  blocks: readonly Block[],
  { tightLists = false }: { readonly tightLists?: boolean } = {},
): string[] {
  return blocks.flatMap(({ isList, lines }, i) =>
    i > 0 && !(tightLists && isList) ? ['', ...lines] : lines,
  );
}

/** The marker before the first line, and the others indented so that they belong to it. */
function hang(marker: string, indent: number, lines: readonly string[]): string[] {
  return lines.map((line, i) => {
    if (i === 0) return `${marker}${line}`;
    return line === '' ? '' : `${' '.repeat(indent)}${line}`;
  });
}

/* Superscripts, subscripts and formulas */

const formsOf = (plain: string, forms: string): ReadonlyMap<string, string> => {
  const targets = Array.from(forms);
  return new Map(Array.from(plain, (character, i) => [character, targets[i] ?? character]));
};

/** U+2212 is the minus sign, which the reports use beside the hyphen. */
const SUPERSCRIPTS = formsOf(
  '0123456789+-\u{2212}=()abcdefghijklmnoprstuvwxyz',
  '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ',
);
const SUBSCRIPTS = formsOf(
  '0123456789+-\u{2212}=()aehijklmnoprstuvx',
  '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ',
);

/** A formula as text on one line, or on one line per row where it holds a table. */
function linearMath(node: HtmlNode): string {
  if (typeof node === 'string') {
    /*
     * The source escapes the characters of a formula twice: a space is `&amp;nbsp;`, a less-than
     * sign `&amp;lt;`. The operators U+2061 to U+2064 are invisible and only guide typesetting.
     */
    return decode(decode(node.trim())).replace(/[\u{2061}-\u{2064}]/gu, '');
  }
  const parts = node.children.filter((child) => !isBlank(child)).map(linearMath);
  const [first = '', second = '', third = ''] = parts;
  switch (node.name) {
    case 'mfrac':
      return `(${first})/(${second})`;
    case 'msub':
    case 'munder':
      return `${first}_(${second})`;
    case 'mover':
    case 'msup':
      return `${first}^(${second})`;
    case 'msubsup':
    case 'munderover':
      return `${first}_(${second})^(${third})`;
    case 'msqrt':
      return `√(${parts.join('')})`;
    case 'mroot':
      return `(${first})^(1/(${second}))`;
    case 'mfenced': {
      const opening = attributeOf(node, 'open');
      // Without a closing fence of its own, an opening one stands alone: the brace before a list of cases.
      const closing = attributeOf(node, 'close') ?? (opening === undefined ? ')' : '');
      const separator = attributeOf(node, 'separators')?.trim()[0] ?? ',';
      return `${opening ?? '('}${parts.join(separator)}${closing}`;
    }
    case 'mtable':
      return parts.join('\n');
    case 'mtr':
      return parts.join(' ');
    default:
      return parts.join('');
  }
}

/* From pieces to a line of markdown */

/** The kinds of line that differ in what is syntax there. */
type LineKind = 'cell' | 'label' | 'line' | 'page';

const textIn = (pieces: readonly Piece[]): string =>
  pieces.map(({ kind, text }) => (kind === 'text' || kind === 'gap' ? text : '')).join('');

function splitAtBreaks(pieces: readonly Piece[]): Piece[][] {
  const lines: Piece[][] = [[]];
  for (const piece of pieces) {
    if (piece.kind === 'break') lines.push([]);
    else lines.at(-1)?.push(piece);
  }
  return lines;
}

/** Empty when the pieces hold no text. */
function renderLine(pieces: readonly Piece[], kind: LineKind): string {
  const parts = placeStyles(separateGaps(pieces));
  let line = '';
  let before: string | undefined;
  for (let i = 0; i < parts.length; i++) {
    let { isMarkup, text } = parts[i] ?? { isMarkup: true, text: '' };
    if (isMarkup) {
      if (kind === 'cell') text = text.replaceAll('|', '\\|');
    } else {
      // `<u>1</u>. ` starts a list just as `1. ` does, so text split over several tags is escaped as one.
      for (let next = parts[i + 1]; next && !next.isMarkup; next = parts[i + 1]) {
        text += next.text;
        i += 1;
      }
      text = escapeText(text, before, parts[i + 1]?.text[0], kind);
    }
    line += text;
    before = text.at(-1);
  }
  return kind === 'page' ? guardLineStart(line) : line;
}

/** Runs of white space become one gap each, apart from the words, with none at either end of the line. */
function separateGaps(pieces: readonly Piece[]): Piece[] {
  const runs: Piece[] = [];
  const addGap = () => {
    if (runs.length > 0 && runs.at(-1)?.kind !== 'gap') runs.push(GAP);
  };
  for (const piece of pieces) {
    if (piece.kind === 'markup') {
      runs.push(piece);
      continue;
    }
    const text = collapse(piece.text);
    if (/^\s/.test(piece.text)) addGap();
    if (text === '') continue;
    runs.push({ kind: 'text', style: piece.style, text });
    if (/\s$/.test(piece.text)) addGap();
  }
  if (runs.at(-1)?.kind === 'gap') runs.pop();
  return runs;
}

interface Part {
  readonly isMarkup: boolean;
  readonly text: string;
}

/**
 * Puts the marks of bold and italic around each stretch of one style. Markdown reads a mark next to a
 * letter and a bracket, or next to another mark, as plain asterisks. There the style is left out.
 */
function placeStyles(runs: readonly Piece[]): Part[] {
  const parts: Part[] = [];
  let afterMark = false;
  let from = 0;
  while (from < runs.length) {
    const style = runs[from]?.style ?? 0;
    let to = from + 1;
    for (let i = to; style !== 0 && i < runs.length; i++) {
      const run = runs[i];
      if (run?.kind === 'gap') continue;
      if (run?.style !== style) break;
      to = i + 1;
    }
    const before = runs[from - 1];
    const after = runs[to];
    const first = runs[from]?.text ?? '';
    const last = runs[to - 1]?.text ?? '';
    // An address can come out in angle brackets, which are punctuation too.
    const opens = isEdge(before, /[\p{P}\p{S}]$/u) || !/^(?:[\p{P}\p{S}]|https?:)/iu.test(first);
    const closes =
      isEdge(after, /^[\p{P}\p{S}]/u) ||
      !(/[\p{P}\p{S}]$/u.test(last) || /https?:/i.test(last.slice(last.lastIndexOf(' ') + 1)));
    // One asterisk is italic, two are bold, three are both: the value of the flags.
    const mark: string = style !== 0 && !afterMark && opens && closes ? '*'.repeat(style) : '';
    if (mark) parts.push({ isMarkup: true, text: mark });
    for (const { kind, text } of runs.slice(from, to)) {
      parts.push({ isMarkup: kind === 'markup', text });
    }
    if (mark) parts.push({ isMarkup: true, text: mark });
    afterMark = mark !== '';
    from = to;
  }
  return parts;
}

/** Whether a mark can stand beside this neighbour with punctuation on its other side. */
function isEdge(neighbour: Piece | undefined, punctuation: RegExp): boolean {
  return !neighbour || neighbour.kind === 'gap' || punctuation.test(neighbour.text);
}

/* Escaping */

/** An address in running text, without the punctuation that ends the sentence. */
const BARE_URL = /https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]}]/gi;

/**
 * `before` and `after` are the characters on either side, `undefined` at an end of the line. An
 * address that would need a backslash is put in angle brackets instead, so that it can be copied.
 */
function escapeText(
  text: string,
  before: string | undefined,
  after: string | undefined,
  kind: LineKind,
): string {
  if (kind === 'label') return escapeCharacters(text, before, after, kind);
  let escaped = '';
  let from = 0;
  for (const { 0: url, index } of text.matchAll(BARE_URL)) {
    if (escapeCharacters(url, text[index - 1], text[index + url.length], kind) === url) continue;
    escaped += escapeCharacters(text.slice(from, index), from === 0 ? before : '>', '<', kind);
    escaped += `<${kind === 'cell' ? url.replaceAll('|', '\\|') : url}>`;
    from = index + url.length;
  }
  return escaped + escapeCharacters(text.slice(from), from === 0 ? before : '>', after, kind);
}

function escapeCharacters(
  text: string,
  before: string | undefined,
  after: string | undefined,
  kind: LineKind,
): string {
  // The lines of a cell stand on one line of markdown, so what follows the last character is a `<br>`.
  const isGap = (character: string | undefined) =>
    character === ' ' || (character === undefined && kind !== 'cell');
  return text.replace(/[\\`*_~[\](|<&!]/g, (character: string, index: number) => {
    const previous = text[index - 1] ?? before;
    const next = text[index + 1] ?? after;
    const isSyntax = (): boolean => {
      switch (character) {
        case '\\':
          return next === undefined || /[!-/:-@[-`{-~]/.test(next);
        case '*':
          return !(isGap(previous) && isGap(next));
        case '_':
          // Opens emphasis only here. Nothing else does with `_`, so one that could only close it is harmless.
          return !isGap(next) && !/[\p{L}\p{N}]/u.test(previous ?? ' ');
        case '~':
          return !isGap(next);
        case '[':
          return kind === 'label' || next === '^';
        case ']':
          return kind === 'label' || next === '(';
        case '(':
          // After a footnote mark or the note for an image, which end in `]`, it would make a link.
          return index === 0 && before === ']';
        case '|':
          return kind === 'cell';
        case '<':
          return /[a-z/!?]/i.test(next ?? '');
        case '&':
          return /^&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{0,31});/i.test(
            text.slice(index, index + 34),
          );
        case '!':
          return next === '[';
        default:
          return true;
      }
    };
    return isSyntax() ? `\\${character}` : character;
  });
}

/** Escapes what is syntax only at the start of a line: headings, quotes, list markers, rules, task boxes, link definitions. */
function guardLineStart(line: string): string {
  return line
    .replace(
      /^(?=#{1,6}(?: |$)|>|[-+*](?: |$)|~{3}|\[[ x]\] |(?:[-|: ]+|[= ]+|[* ]+|[_ ]+)$)/i,
      '\\',
    )
    .replace(/^(\d{1,9})(?=[.)](?: |$))/, '$1\\')
    .replace(/^(\[[^\]]*\])(?=:)/, '$1\\');
}
