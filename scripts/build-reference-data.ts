#!/usr/bin/env bun
/**
 * @fileoverview Rebuilds `src/data/framework.generated.ts` and `src/data/m49.generated.ts` from the
 * UN Statistics Division's pages and the data service's current structure.
 *
 * Usage:
 *   bun run scripts/build-reference-data.ts           rewrite what changed and print the changes
 *   bun run scripts/build-reference-data.ts --check   print the changes, write nothing, exit 1 if any
 *
 * Nothing is written unless every check in `findProblems` holds. A file whose rows did not change
 * keeps its bytes, its retrieval date included.
 *
 * @module scripts/build-reference-data
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { getServerConfig } from '@/config/server-config.js';
import { AMBIGUOUS_NAMES, AREA_ALIASES, EXTRA_COUNTRIES } from '@/data/area-aliases.js';
import { AREA_GROUPS, GROUP_SOURCES } from '@/data/area-groups.js';
import { GOALS, INDICATORS, TARGETS } from '@/data/framework.generated.js';
import { COUNTRIES, SOURCE_AREAS } from '@/data/m49.generated.js';
import type { CountryRow, GoalRow, IndicatorRow, SourceAreaRow, TargetRow } from '@/data/types.js';
import { foldText } from '@/services/sdg/fold.js';
import { attributeOf, childList, parseXml, textOf, type XmlNode } from '@/services/xml.js';

const ROOT = resolve(import.meta.dirname, '..');

const FRAMEWORK_URL = 'https://unstats.un.org/sdgs/metadata/';
const M49_URL = GROUP_SOURCES.m49.url;

const REQUEST_TIMEOUT_MS = 120_000;

/** Sizes the UN states for the framework. A revision of it is a reviewed edit of these lines. */
const GOAL_COUNT = 17;
const TARGET_COUNT = 169;
const UNIQUE_INDICATOR_COUNT = 234;

/** Countries and areas in M49, changed the same way. */
const COUNTRY_COUNT = 248;

/**
 * Indicators that https://unstats.un.org/sdgs/indicators/indicators-list/ counts as one although
 * their titles differ. It lists this pair as repeating "with a slight amendment". Every other
 * repeat has the same title.
 */
const REPEATED_UNDER_ANOTHER_TITLE = new Map([['13.b.1', '13.2.1']]);

const M49_HEADER = [
  'Global Code',
  'Global Name',
  'Region Code',
  'Region Name',
  'Sub-region Code',
  'Sub-region Name',
  'Intermediate Region Code',
  'Intermediate Region Name',
  'Country or Area',
  'M49 Code',
  'ISO-alpha2 Code',
  'ISO-alpha3 Code',
  'Least Developed Countries (LDC)',
  'Land Locked Developing Countries (LLDC)',
  'Small Island Developing States (SIDS)',
];

const M49_LANGUAGES = ['ar', 'en', 'es', 'fr', 'ru', 'zh'] as const;
type M49Language = (typeof M49_LANGUAGES)[number];

/** `1.10` after `1.9`, and `1.a` after both. */
const byNumber = new Intl.Collator('en', { numeric: true }).compare;

/** The bodies everything is built from. */
export interface Sources {
  /** The data service's answer to "which codes have data", for the whole database. */
  readonly coverage: string;
  readonly framework: string;
  readonly m49: string;
  /** The data structure with its code lists. */
  readonly structure: string;
}

/** The rows of both generated files. */
export interface ReferenceTables {
  readonly areas: readonly SourceAreaRow[];
  readonly countries: readonly CountryRow[];
  readonly goals: readonly GoalRow[];
  readonly indicators: readonly IndicatorRow[];
  readonly targets: readonly TargetRow[];
}

// ─── HTML ───────────────────────────────────────────────────────────────────

const NAMED_ENTITIES = new Map([
  ['amp', '&'],
  ['apos', "'"],
  ['gt', '>'],
  ['lt', '<'],
  ['nbsp', ' '],
  ['quot', '"'],
]);

function decodeEntity(entity: string, name: string): string {
  if (name.startsWith('#')) {
    const isHex = name[1]?.toLowerCase() === 'x';
    return String.fromCodePoint(Number.parseInt(name.slice(isHex ? 2 : 1), isHex ? 16 : 10));
  }
  const character = NAMED_ENTITIES.get(name);
  if (character === undefined) throw new Error(`Unknown HTML entity ${entity}.`);
  return character;
}

/** One line, with plain spaces and hyphens in place of the non-breaking ones. */
const tidy = (text: string): string => text.replaceAll('\u{2011}', '-').replace(/\s+/g, ' ').trim();

const textOfHtml = (html: string): string => tidy(html.replace(/&(#?\w+);/g, decodeEntity));

/** Without footnote marks: a bracketed letter, or a number stuck to the last word. "PM10" stays. */
const titleOfHtml = (html: string): string =>
  textOfHtml(html)
    .replace(/\[\w\]/g, '')
    .replace(/(?<=\p{Ll}{2})\d+$/u, '');

/** The parts of `html` after each `open`, each cut at its own `close`. */
function sections(html: string, open: string, close: string): string[] {
  const [, ...parts] = html.split(open);
  return parts.map((part) => {
    const end = part.indexOf(close);
    if (end === -1)
      throw new Error(`The page has a ${open} without a ${close}. It may be cut off.`);
    return part.slice(0, end);
  });
}

function onlySection(html: string, open: string, close: string): string {
  const [section, ...others] = sections(html, open, close);
  if (section === undefined) throw new Error(`The page has no ${open}.`);
  if (others.length > 0) throw new Error(`The page has ${open} more than once.`);
  return section;
}

/** The M49 rows carry a commented-out column. */
function withoutComments(html: string): string {
  const [start = '', ...rest] = html.split('<!--');
  return start + rest.map((part) => part.split('-->').slice(1).join('-->')).join('');
}

// ─── Framework page ─────────────────────────────────────────────────────────

const FRAMEWORK_PARTS =
  /<h4>([^<]*)<\/h4>|<h5>([^<]*)<\/h5>|<strong>([^<]*)<\/strong>([^<]*)<\/small>|href="([^"]*\.pdf)"/g;

/** Number and title. */
function matchHeading(text: string, pattern: RegExp): [string, string] {
  const [, number, title] = pattern.exec(text) ?? [];
  if (!(number && title)) throw new Error(`Unexpected heading on the framework page: "${text}".`);
  return [number, title];
}

/** Goals, targets and indicators of the framework page, in numeric order. */
export function parseFramework(
  page: string,
): Pick<ReferenceTables, 'goals' | 'indicators' | 'targets'> {
  const html = onlySection(withoutComments(page), 'id="DivIdToPrint"', '<footer');
  const goals: GoalRow[] = [];
  const targets: TargetRow[] = [];
  const indicators: { indicator: string; metadataUrls: string[]; title: string }[] = [];

  for (const [, goal, target, indicator, indicatorTitle, pdf] of html.matchAll(FRAMEWORK_PARTS)) {
    if (goal !== undefined) {
      const [number, title] = matchHeading(titleOfHtml(goal), /^Goal (\d+)\. (.+)$/);
      goals.push({ goal: Number(number), title });
    } else if (target !== undefined) {
      const [number, title] = matchHeading(
        titleOfHtml(target),
        /^Target (\d+\.(?:\d+|[a-z])): (.+)$/i,
      );
      targets.push({ goal: Number.parseInt(number, 10), target: number.toLowerCase(), title });
    } else if (indicator !== undefined && indicatorTitle !== undefined) {
      const [number, title] = matchHeading(
        titleOfHtml(`${indicator} ${indicatorTitle}`),
        /^Indicator (\d+\.(?:\d+|[a-z])\.\d+): (.+)$/i,
      );
      indicators.push({ indicator: number.toLowerCase(), title, metadataUrls: [] });
    } else if (pdf !== undefined) {
      indicators.at(-1)?.metadataUrls.push(new URL(pdf, FRAMEWORK_URL).href);
    }
  }

  return {
    goals: goals.toSorted((a, b) => a.goal - b.goal),
    targets: targets.toSorted((a, b) => byNumber(a.target, b.target)),
    indicators: indicators
      .toSorted((a, b) => byNumber(a.indicator, b.indicator))
      .map((row, _index, sorted) => ({
        goal: Number.parseInt(row.indicator, 10),
        target: row.indicator.slice(0, row.indicator.lastIndexOf('.')),
        ...row,
        alsoListedAs: sorted
          .filter((other) => other !== row && isRepeat(row, other))
          .map((other) => other.indicator),
      })),
  };
}

type TitledIndicator = Pick<IndicatorRow, 'indicator' | 'title'>;

const isRepeat = (a: TitledIndicator, b: TitledIndicator): boolean =>
  a.title === b.title ||
  REPEATED_UNDER_ANOTHER_TITLE.get(a.indicator) === b.indicator ||
  REPEATED_UNDER_ANOTHER_TITLE.get(b.indicator) === a.indicator;

// ─── M49 page ───────────────────────────────────────────────────────────────

const withoutLeadingZeros = (code: string): string => code.replace(/^0+(?=\d)/, '');

function parseM49Table(html: string, language: M49Language): string[][] {
  const table = onlySection(html, `"downloadTable${language.toUpperCase()}"`, '</table>');
  const [header, ...rows] = sections(table, '<tr', '</tr>').map((row) =>
    sections(row, '<td', '</td>').map((cell) => textOfHtml(cell.slice(cell.indexOf('>') + 1))),
  );
  if (!isDeepStrictEqual(header, M49_HEADER)) {
    throw new Error(`The columns of the ${language} M49 table changed: ${JSON.stringify(header)}.`);
  }
  const odd = rows.find((row) => row.length !== M49_HEADER.length);
  if (odd) throw new Error(`An M49 row has ${odd.length} cells: ${JSON.stringify(odd)}.`);
  return rows;
}

/** The countries and areas of the M49 page, by code. */
export function parseM49(page: string): CountryRow[] {
  const html = withoutComments(page);
  const namesByLanguage = new Map(
    M49_LANGUAGES.map((language) => [
      language,
      new Map(parseM49Table(html, language).map((row) => [row[9], row[8]])),
    ]),
  );

  return parseM49Table(html, 'en')
    .map((row) => {
      const [, , region, , subRegion, , intermediateRegion, , , code, iso2, iso3, ...flags] = row;
      const [ldc, lldc, sids] = flags;
      const nameIn = (language: M49Language): string => {
        const name = namesByLanguage.get(language)?.get(code);
        if (!name) throw new Error(`M49 code ${code} has no name in the ${language} table.`);
        return name;
      };
      if (!(code && iso2 && iso3)) throw new Error(`An M49 row lacks a code: ${row.join(' | ')}.`);
      return {
        m49: withoutLeadingZeros(code),
        iso2,
        iso3,
        ...(region && { region: withoutLeadingZeros(region) }),
        ...(subRegion && { subRegion: withoutLeadingZeros(subRegion) }),
        ...(intermediateRegion && { intermediateRegion: withoutLeadingZeros(intermediateRegion) }),
        ldc: Boolean(ldc),
        lldc: Boolean(lldc),
        sids: Boolean(sids),
        names: {
          ar: nameIn('ar'),
          en: nameIn('en'),
          es: nameIn('es'),
          fr: nameIn('fr'),
          ru: nameIn('ru'),
          zh: nameIn('zh'),
        },
      };
    })
    .toSorted((a, b) => byNumber(a.m49, b.m49));
}

// ─── Data service ───────────────────────────────────────────────────────────

const descend = (node: XmlNode, ...path: readonly string[]): readonly XmlNode[] =>
  path.reduce<readonly XmlNode[]>(
    (nodes, name) => nodes.flatMap((parent) => childList(parent, name)),
    [node],
  );

/** Version of the data structure that the dataflow uses. */
export function parseStructureVersion(xml: string): string {
  const dataflow = descend(parseXml(xml, 'Structure'), 'Structures', 'Dataflows', 'Dataflow').find(
    (node) =>
      attributeOf(node, 'id') === 'DF_SDG_GLH' && attributeOf(node, 'agencyID') === 'IAEG-SDGs',
  );
  const version = dataflow && attributeOf(descend(dataflow, 'Structure', 'Ref')[0], 'version');
  if (!version) throw new Error('The data service lists no dataflow DF_SDG_GLH with a structure.');
  return version;
}

/** What the code lists say. */
export interface StructureFacts {
  /** English, by code. */
  readonly areaLabels: ReadonlyMap<string, string>;
  /** The indicator numbers that series are filed under. */
  readonly indicators: ReadonlySet<string>;
}

/** Reads `CL_AREA` and `CL_SERIES`. */
export function parseStructure(xml: string): StructureFacts {
  const codeLists = descend(parseXml(xml, 'Structure'), 'Structures', 'Codelists', 'Codelist');
  const codesOf = (id: string): readonly XmlNode[] => {
    const list = codeLists.find((node) => attributeOf(node, 'id') === id);
    if (!list) throw new Error(`The structure has no code list ${id}.`);
    return childList(list, 'Code');
  };

  const areaLabels = new Map<string, string>();
  for (const code of codesOf('CL_AREA')) {
    const label = childList(code, 'Name').find((name) => attributeOf(name, 'lang') === 'en');
    const id = attributeOf(code, 'id');
    if (id && label) areaLabels.set(id, tidy(textOf(label)));
  }

  const indicators = codesOf('CL_SERIES')
    .flatMap((code) => descend(code, 'Annotations', 'Annotation'))
    .filter((annotation) => textOf(childList(annotation, 'AnnotationType')[0]) === 'Indicator')
    .map((annotation) => textOf(childList(annotation, 'AnnotationText')[0]).trim().toLowerCase());

  return { areaLabels, indicators: new Set(indicators) };
}

/** Codes of the areas that hold data. */
export function parseAreasWithData(xml: string): string[] {
  return descend(
    parseXml(xml, 'Structure'),
    'Structures',
    'Constraints',
    'ContentConstraint',
    'CubeRegion',
    'KeyValue',
  )
    .filter((key) => attributeOf(key, 'id') === 'REF_AREA')
    .flatMap((key) => childList(key, 'Value'))
    .map(textOf);
}

// ─── Checks ─────────────────────────────────────────────────────────────────

const countProblem = (what: string, found: number, expected: number): string[] =>
  found === expected ? [] : [`${found} ${what}, not ${expected}`];

const listProblem = (what: string, items: Iterable<string>): string[] => {
  const found = [...items];
  return found.length === 0 ? [] : [`${what}: ${found.join(', ')}`];
};

/** Every code that the hand-written tables use. */
const handWrittenCodes = (): string[] => [
  ...AREA_ALIASES.map(({ m49 }) => m49),
  ...AMBIGUOUS_NAMES.flatMap(({ candidates }) => candidates),
  ...EXTRA_COUNTRIES.map(({ m49 }) => m49),
  ...AREA_GROUPS.flatMap(({ m49, members }) => [
    m49,
    ...(members?.of ?? []),
    ...(members?.except ?? []),
  ]),
];

/** Names that the resolver could not tell apart. */
function sharedNames({ areas, countries }: ReferenceTables): string[] {
  const codesByName = new Map<string, Set<string>>();
  const names = [
    ...areas.map(({ m49, name }) => ({ m49, name })),
    ...countries.flatMap(({ m49, names }) => Object.values(names).map((name) => ({ m49, name }))),
  ];
  for (const { m49, name } of names) {
    const folded = foldText(name);
    codesByName.set(folded, (codesByName.get(folded) ?? new Set<string>()).add(m49));
  }
  return [...codesByName]
    .filter(([, codes]) => codes.size > 1)
    .map(([name, codes]) => `"${name}" (${[...codes].join(' and ')})`);
}

const repeated = (values: readonly string[]): string[] =>
  values.filter((value, index) => values.indexOf(value) !== index);

/** What stands against writing the tables. Empty when all is well. */
export function findProblems(tables: ReferenceTables, structure: StructureFacts): string[] {
  const { areas, countries, goals, indicators, targets } = tables;
  const numbers = new Set(indicators.map((row) => row.indicator));
  const repeats = indicators.filter((row) =>
    row.alsoListedAs.some((other) => byNumber(other, row.indicator) < 0),
  );
  const goalNumbers = new Set(goals.map((row) => row.goal));
  const targetNumbers = new Set(targets.map((row) => row.target));
  const areaCodes = new Set(areas.map((row) => row.m49));

  return [
    ...countProblem('goals', goalNumbers.size, GOAL_COUNT),
    ...countProblem('targets', targetNumbers.size, TARGET_COUNT),
    ...countProblem(
      'unique indicators',
      indicators.length - repeats.length,
      UNIQUE_INDICATOR_COUNT,
    ),
    ...countProblem('countries and areas', countries.length, COUNTRY_COUNT),
    ...listProblem(
      'Numbers listed more than once',
      repeated([
        ...goals.map((row) => `goal ${row.goal}`),
        ...targets.map((row) => row.target),
        ...indicators.map((row) => row.indicator),
      ]),
    ),
    ...listProblem(
      'Targets of no listed goal',
      targets.filter((row) => !goalNumbers.has(row.goal)).map((row) => row.target),
    ),
    ...listProblem(
      'Indicators of no listed target',
      indicators.filter((row) => !targetNumbers.has(row.target)).map((row) => row.indicator),
    ),
    ...listProblem(
      'Indicators without a PDF',
      indicators.filter((row) => row.metadataUrls.length === 0).map((row) => row.indicator),
    ),
    ...listProblem(
      'Titles that are empty or still carry a mark',
      [...goals, ...targets, ...indicators]
        .map((row) => row.title)
        .filter((title) => title === '' || /[[\]*\u{2020}\u{2021}]/u.test(title))
        .map((title) => `"${title}"`),
    ),
    ...listProblem(
      'Indicators that no series is filed under',
      numbers.difference(structure.indicators),
    ),
    ...listProblem(
      'Indicators that series are filed under and the page leaves out',
      structure.indicators.difference(numbers),
    ),
    ...listProblem(
      'M49 codes missing from CL_AREA',
      countries.filter((row) => !structure.areaLabels.has(row.m49)).map((row) => row.m49),
    ),
    ...listProblem(
      'Codes of the hand-written tables that hold no data',
      new Set(handWrittenCodes()).difference(areaCodes),
    ),
    ...listProblem('Names that several places share', sharedNames(tables)),
  ];
}

/** Every row of both files. Throws, naming each problem, when a check does not hold. */
export function buildTables(sources: Sources): ReferenceTables {
  const structure = parseStructure(sources.structure);
  const areas = parseAreasWithData(sources.coverage).map((m49) => {
    const name = structure.areaLabels.get(m49);
    if (!name) throw new Error(`Area ${m49} holds data and has no label in CL_AREA.`);
    return { m49, name };
  });
  const tables: ReferenceTables = {
    ...parseFramework(sources.framework),
    countries: parseM49(sources.m49),
    areas: areas.toSorted((a, b) => byNumber(a.m49, b.m49)),
  };
  const problems = findProblems(tables, structure);
  if (problems.length > 0) throw new Error(`The sources do not fit:\n- ${problems.join('\n- ')}`);
  return tables;
}

// ─── Files ──────────────────────────────────────────────────────────────────

interface GeneratedFile {
  readonly path: string;
  /** Needs formatting. */
  readonly source: string;
}

const constant = (name: string, type: string, rows: readonly unknown[]): string =>
  `export const ${name}: readonly ${type}[] = ${JSON.stringify(rows)};`;

/** The two modules, dated `date`. */
export function renderFiles(tables: ReferenceTables, date: string): GeneratedFile[] {
  return [
    {
      path: 'src/data/framework.generated.ts',
      source: `/**
 * @fileoverview The global indicator framework: goals, targets and indicators in numeric order.
 *
 * Written by \`scripts/build-reference-data.ts\` from ${FRAMEWORK_URL},
 * retrieved ${date}.
 *
 * @module data/framework.generated
 */

import type { GoalRow, IndicatorRow, TargetRow } from './types.js';

${constant('GOALS', 'GoalRow', tables.goals)}

${constant('TARGETS', 'TargetRow', tables.targets)}

${constant('INDICATORS', 'IndicatorRow', tables.indicators)}
`,
    },
    {
      path: 'src/data/m49.generated.ts',
      source: `/**
 * @fileoverview Countries and areas of the M49 standard, and the source's label of every area that
 * holds data.
 *
 * Written by \`scripts/build-reference-data.ts\`, from pages read on the day in \`M49_RETRIEVED\`.
 * \`COUNTRIES\` is from ${M49_URL}.
 * \`SOURCE_AREAS\` is the area code list of the UNdata structure IAEG-SDGs:SDG, cut to the areas that
 * dataflow DF_SDG_GLH has data for.
 *
 * @module data/m49.generated
 */

import type { CountryRow, SourceAreaRow } from './types.js';

/** The day of the read that last changed a row, as YYYY-MM-DD. */
export const M49_RETRIEVED = '${date}';

${constant('COUNTRIES', 'CountryRow', tables.countries)}

${constant('SOURCE_AREAS', 'SourceAreaRow', tables.areas)}
`,
    },
  ];
}

/** The date of a generated file, which holds one: in its header, or in the constant that answers quote. */
const RETRIEVED = /retrieved \d{4}-\d{2}-\d{2}|M49_RETRIEVED = '\d{4}-\d{2}-\d{2}'/;

/** Whether the file on disk differs in more than its retrieval date. */
function isOutOfDate({ path, text }: { readonly path: string; readonly text: string }): boolean {
  const current = readFileSync(resolve(ROOT, path), 'utf8');
  const [retrieved] = RETRIEVED.exec(current) ?? [];
  return current !== (retrieved ? text.replace(RETRIEVED, retrieved) : text);
}

/** Formatted as the repository's own check wants it, which would otherwise rewrite the file. */
function format({ path, source }: GeneratedFile): string {
  const biome = resolve(ROOT, 'node_modules/.bin/biome');
  return execFileSync(biome, ['format', `--stdin-file-path=${path}`], {
    cwd: ROOT,
    encoding: 'utf8',
    input: source,
  });
}

function describeChanges<Row extends object>(
  before: readonly Row[],
  after: readonly Row[],
  keyOf: (row: Row) => string,
): string[] {
  const old = new Map(before.map((row) => [keyOf(row), row]));
  const current = new Map(after.map((row) => [keyOf(row), row]));
  return [
    ...[...old].filter(([key]) => !current.has(key)).map(([key]) => `- ${key}`),
    ...[...current].flatMap(([key, row]) => {
      const previous = old.get(key);
      if (!previous) return [`+ ${key} ${JSON.stringify(row)}`];
      if (isDeepStrictEqual(previous, row)) return [];
      return [`~ ${key}\n    was ${JSON.stringify(previous)}\n    now ${JSON.stringify(row)}`];
    }),
  ];
}

const listChanges = (tables: ReferenceTables): string[] => [
  ...describeChanges(GOALS, tables.goals, (row) => `goal ${row.goal}`),
  ...describeChanges(TARGETS, tables.targets, (row) => `target ${row.target}`),
  ...describeChanges(INDICATORS, tables.indicators, (row) => `indicator ${row.indicator}`),
  ...describeChanges(COUNTRIES, tables.countries, (row) => `country ${row.m49}`),
  ...describeChanges(SOURCE_AREAS, tables.areas, (row) => `area ${row.m49}`),
];

// ─── Command line ───────────────────────────────────────────────────────────

async function read(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`);
  return response.text();
}

/** Five requests, one at a time. */
async function readSources(): Promise<Sources> {
  const { sdmxBaseUrl } = getServerConfig();
  const framework = await read(FRAMEWORK_URL);
  const m49 = await read(M49_URL);
  const version = parseStructureVersion(await read(`${sdmxBaseUrl}/dataflow/all/all/latest`));
  const structure = await read(
    `${sdmxBaseUrl}/datastructure/IAEG-SDGs/SDG/${version}?references=children`,
  );
  const coverage = await read(`${sdmxBaseUrl}/availableconstraint/DF_SDG_GLH/${'.'.repeat(14)}`);
  return { coverage, framework, m49, structure };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
  const tables = buildTables(await readSources());
  // The Swedish locale writes a date as YYYY-MM-DD, in local time.
  const today = new Date().toLocaleDateString('sv-SE');

  const outOfDate = renderFiles(tables, today)
    .map((file) => ({ path: file.path, text: format(file) }))
    .filter(isOutOfDate);

  for (const line of listChanges(tables)) console.log(line);
  if (outOfDate.length === 0) {
    console.log('Up to date.');
  } else if (values.check) {
    console.log(`Out of date: ${outOfDate.map(({ path }) => path).join(', ')}`);
    process.exitCode = 1;
  } else {
    for (const { path, text } of outOfDate) writeFileSync(resolve(ROOT, path), text);
    console.log(`Wrote ${outOfDate.map(({ path }) => path).join(', ')}`);
  }
}

if (import.meta.main) await main();
