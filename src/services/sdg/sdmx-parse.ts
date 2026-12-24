/**
 * @fileoverview UNdata replies to typed objects. Pure.
 *
 * Module contract: each function throws on a body that is not complete (no header, no line break at
 * the end, a row the parser rejects, an unclosed root element) and never returns part of one.
 *
 * @module services/sdg/sdmx-parse
 */

import { serializationError } from '@cyanheads/mcp-ts-core/errors';
import { csvParser } from '@cyanheads/mcp-ts-core/utils';
import type { ParseStepResult } from 'papaparse';
import { attributeOf, childList, parseXml, textOf, type XmlNode } from '@/services/xml.js';
import { foldText } from './fold.js';
import {
  type Coverage,
  DIMENSION_IDS,
  type DimensionId,
  type LabelledColumn,
  type Labels,
  type Observation,
  type ObsValue,
} from './types.js';

/** A series as the code list has it. The catalogue adds the state and cleans the title. */
export interface ListedSeries {
  readonly code: string;
  readonly indicators: readonly string[];
  /** Text of the `RetiredSeries` annotation. Present exactly when the source marks the series retired. */
  readonly retiredNote?: string;
  /** As published: with its trailing `[6.1.1]` and any non-breaking spaces. */
  readonly title: string;
}

/** The code lists of one structure version. */
export interface SdmxStructure {
  readonly descriptions: Labels;
  /** Labels as published, keyed by the column a code list serves rather than by the list's own name. */
  readonly labels: Labels;
  /** In code-list order. */
  readonly series: readonly ListedSeries[];
}

/** The columns read, by header name. The source sends a few more. */
const COLUMNS = [
  'SERIES',
  'REF_AREA',
  ...DIMENSION_IDS,
  'TIME_PERIOD',
  'OBS_VALUE',
  'OBS_STATUS',
  'UNIT_MULT',
  'UNIT_MEASURE',
  'BASE_PER',
  'NATURE',
  'TIME_DETAIL',
  'COMMENT_OBS',
  'COMMENT_TS',
  'UPPER_BOUND',
  'LOWER_BOUND',
  'SOURCE_DETAIL',
  'CUST_BREAKDOWN_LB',
  'DATA_LAST_UPDATE',
] as const;

type Column = (typeof COLUMNS)[number];
type Row = Readonly<Record<Column, string>>;

/** Free text that a row may leave empty, and the field it goes in. */
const OPTIONAL_TEXTS = [
  ['basePeriod', 'BASE_PER'],
  ['comment', 'COMMENT_OBS'],
  ['placeLabel', 'CUST_BREAKDOWN_LB'],
  ['seriesComment', 'COMMENT_TS'],
  ['source', 'SOURCE_DETAIL'],
] as const satisfies readonly (readonly [keyof Observation, Column])[];

const LABELLED_COLUMNS: readonly LabelledColumn[] = [
  ...DIMENSION_IDS,
  'NATURE',
  'OBS_STATUS',
  'REF_AREA',
  'UNIT_MEASURE',
  'UNIT_MULT',
];

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** `Obs_Value = <2.5;` at the start of a comment. `Obs_Value = 0.` and `Obs_Value = NaN` state no bound. */
const BOUND = /^obs_value\s*=\s*(<=|>=|<|>)\s*([^\s;]+)\s*(?:;|$)/i;

const PLACEHOLDER: ObsValue = { kind: 'placeholder' };

/**
 * Rows in the source's order, repeats included. Values follow the design's value rules: a number, a
 * bound read from the comment, a range read from the ends of the interval, or a placeholder. Free text
 * loses its outer whitespace, which differs between rows that say the same.
 */
export async function parseObservations(csv: string): Promise<readonly Observation[]> {
  if (!csv.endsWith('\n')) {
    throw serializationError('The table does not end with a line break.');
  }
  const header = csv.slice(0, csv.indexOf('\n')).trim().split(',');
  const missing = COLUMNS.filter((column) => !header.includes(column));
  if (missing.length > 0) {
    throw serializationError(`The table has no column ${missing.join(', ')}.`);
  }

  const toObservation = createRowReader();
  const rows: Observation[] = [];
  await csvParser.parse<Row>(csv, {
    delimiter: ',',
    header: true,
    // Row by row, so that the parser keeps no list of its own.
    step: ({ data, errors }: ParseStepResult<Row>) => {
      const [error] = errors;
      if (error) throw serializationError(`Row ${rows.length + 1} is malformed: ${error.message}.`);
      rows.push(toObservation(data));
    },
  });
  return rows;
}

/** Reads the rows of one body. They share their `dims` and every repeated string. */
function createRowReader(): (row: Row) => Observation {
  const own = createInterner();
  const breakdowns = new Map<string, Observation['dims']>();

  const dimsOf = (row: Row): Observation['dims'] => {
    const key = DIMENSION_IDS.map((id) => row[id]).join();
    const known = breakdowns.get(key);
    if (known) return known;
    const entries = DIMENSION_IDS.map((id) => [id, own(row[id])] as const);
    const dims = Object.fromEntries(entries) as Record<DimensionId, string>;
    breakdowns.set(key, dims);
    return dims;
  };

  return (row) => {
    const observation: { -readonly [Field in keyof Observation]: Observation[Field] } = {
      area: own(row.REF_AREA),
      dims: dimsOf(row),
      nature: own(row.NATURE),
      series: own(row.SERIES),
      status: own(row.OBS_STATUS),
      unitCode: own(row.UNIT_MEASURE),
      unitMult: integerIn(row, 'UNIT_MULT'),
      updated: own(row.DATA_LAST_UPDATE.slice(0, 10)),
      value: valueIn(row),
      year: integerIn(row, 'TIME_PERIOD'),
    };
    for (const [field, column] of OPTIONAL_TEXTS) {
      const text = own(row[column].trim());
      if (text !== '') observation[field] = text;
    }
    const period = own(row.TIME_DETAIL.trim());
    if (period !== '' && period !== row.TIME_PERIOD) observation.periodCovered = period;
    const lower = toNumber(row.LOWER_BOUND);
    if (lower !== undefined) observation.lower = lower;
    const upper = toNumber(row.UPPER_BOUND);
    if (upper !== undefined) observation.upper = upper;
    return observation;
  };
}

/**
 * One copy of each distinct string. It has to be a real copy, because engines implement a substring as
 * a view of the text it was cut from.
 */
function createInterner(): (text: string) => string {
  const copies = new Map<string, string>();
  return (text) => {
    const known = copies.get(text);
    if (known !== undefined) return known;
    const copy = Buffer.from(text).toString();
    copies.set(copy, copy);
    return copy;
  };
}

/** The source declares both columns mandatory, so anything else in one means a broken row. */
function integerIn(row: Row, column: 'TIME_PERIOD' | 'UNIT_MULT'): number {
  const text = row[column];
  if (!/^-?\d+$/.test(text)) throw serializationError(`A row has no whole number in ${column}.`);
  return Number(text);
}

/** Undefined for `NaN`, an empty cell and anything else that is not a finite number. */
function toNumber(text: string): number | undefined {
  if (!NUMBER.test(text)) return;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * The comment can state a bound only for an empty cell, and the ends of an interval are the figure only
 * beside `NaN`. A cell that cannot be read is neither: what it was meant to hold is unknown.
 */
function valueIn(row: Row): ObsValue {
  const value = toNumber(row.OBS_VALUE);
  if (value !== undefined) return { kind: 'number', value };
  if (row.OBS_VALUE === '') return boundIn(row.COMMENT_OBS.trim()) ?? PLACEHOLDER;
  return (row.OBS_VALUE === 'NaN' && rangeIn(row)) || PLACEHOLDER;
}

/** Undefined with one end alone, which is no figure. */
function rangeIn(row: Row): ObsValue | undefined {
  const lower = toNumber(row.LOWER_BOUND);
  const upper = toNumber(row.UPPER_BOUND);
  if (lower === undefined || upper === undefined) return;
  return { kind: 'range', text: `${lower} to ${upper}` };
}

function boundIn(comment: string): ObsValue | undefined {
  const [, op, figure = ''] = BOUND.exec(comment) ?? [];
  const bound = toNumber(figure);
  if (bound === undefined) return;
  if (op !== '<' && op !== '<=' && op !== '>' && op !== '>=') return;
  return { kind: 'bound', bound, op, text: `${op}${figure}` };
}

/** The structure version that the `DF_SDG_GLH` dataflow points at. */
export function parseStructureVersion(xml: string): string {
  const flows = childList(
    descend(parseXml(xml, 'Structure'), 'Structures', 'Dataflows'),
    'Dataflow',
  );
  const flow = flows.find(
    (candidate) =>
      attributeOf(candidate, 'id') === 'DF_SDG_GLH' &&
      attributeOf(candidate, 'agencyID') === 'IAEG-SDGs',
  );
  const version = attributeOf(descend(flow, 'Structure', 'Ref'), 'version');
  if (!version) throw serializationError('The dataflows name no structure for DF_SDG_GLH.');
  return version;
}

export function parseStructure(xml: string): SdmxStructure {
  const structures = descend(parseXml(xml, 'Structure'), 'Structures');
  const codeLists = new Map(
    childList(descend(structures, 'Codelists'), 'Codelist').map((list) => [
      artefactKey(list),
      childList(list, 'Code'),
    ]),
  );
  const components = descend(
    structures,
    'DataStructures',
    'DataStructure',
    'DataStructureComponents',
  );
  const listServing = new Map(
    [
      ...childList(descend(components, 'DimensionList'), 'Dimension'),
      ...childList(descend(components, 'AttributeList'), 'Attribute'),
    ].map((component) => [
      attributeOf(component, 'id'),
      artefactKey(descend(component, 'LocalRepresentation', 'Enumeration', 'Ref')),
    ]),
  );
  const codesOf = (column: string): readonly XmlNode[] => {
    const codes = codeLists.get(listServing.get(column) ?? '') ?? [];
    if (codes.length === 0) throw serializationError(`The structure has no codes for ${column}.`);
    return codes;
  };

  const labels = new Map<LabelledColumn, ReadonlyMap<string, string>>();
  const descriptions = new Map<LabelledColumn, ReadonlyMap<string, string>>();
  for (const column of LABELLED_COLUMNS) {
    const labelByCode = new Map<string, string>();
    const descriptionByCode = new Map<string, string>();
    for (const code of codesOf(column)) {
      const id = attributeOf(code, 'id') ?? '';
      const label = englishText(code, 'Name');
      const description = englishText(code, 'Description');
      if (label !== '') labelByCode.set(id, label);
      // Most descriptions repeat the label, a few with a typing error. Only a longer one adds anything.
      if (description.length > label.length) descriptionByCode.set(id, description);
    }
    labels.set(column, isDimension(column) ? toldApart(labelByCode) : labelByCode);
    if (descriptionByCode.size > 0) descriptions.set(column, descriptionByCode);
  }
  return { descriptions, labels, series: codesOf('SERIES').map(toListedSeries) };
}

const isDimension = (column: LabelledColumn): boolean =>
  (DIMENSION_IDS as readonly LabelledColumn[]).includes(column);

/** Two classifications can have a category of one name. Each then gets its code behind it: "Professionals (ISCO08_2)". */
function toldApart(labels: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const codesByName = Map.groupBy(labels.keys(), (code) => foldText(labels.get(code) ?? ''));
  return new Map(
    Array.from(labels, ([code, label]) => {
      const isShared = (codesByName.get(foldText(label))?.length ?? 0) > 1;
      return [code, isShared ? `${label} (${code})` : label];
    }),
  );
}

function toListedSeries(code: XmlNode): ListedSeries {
  const annotations = childList(descend(code, 'Annotations'), 'Annotation');
  const textsOfType = (type: string): readonly string[] =>
    annotations
      .filter((annotation) => textOf(descend(annotation, 'AnnotationType')) === type)
      .map((annotation) => englishText(annotation, 'AnnotationText'));
  const [retiredNote] = textsOfType('RetiredSeries');
  return {
    code: attributeOf(code, 'id') ?? '',
    indicators: textsOfType('Indicator'),
    title: englishText(code, 'Name'),
    ...(retiredNote !== undefined && { retiredNote }),
  };
}

export function parseCoverage(xml: string): Coverage {
  const constraint = descend(
    parseXml(xml, 'Structure'),
    'Structures',
    'Constraints',
    'ContentConstraint',
  );
  const count = childList(descend(constraint, 'Annotations'), 'Annotation').find(
    (annotation) => attributeOf(annotation, 'id') === 'obs_count',
  );
  const observations = toNumber(textOf(descend(count, 'AnnotationTitle')));
  const positions = new Map(
    childList(descend(constraint, 'CubeRegion'), 'KeyValue').map((position) => [
      attributeOf(position, 'id'),
      position,
    ]),
  );
  const codesIn = (position: string): readonly string[] =>
    childList(positions.get(position), 'Value').map(textOf);

  const areas = new Set(codesIn('REF_AREA'));
  const series = new Set(codesIn('SERIES'));
  // Read as "nothing there", a document of another shape would mark every series unpublished.
  if (observations === undefined || (observations > 0 && (areas.size === 0 || series.size === 0))) {
    throw serializationError('The coverage does not say how many rows there are, or where.');
  }
  const range = descend(positions.get('TIME_PERIOD'), 'TimeRange');
  const first = yearOf(descend(range, 'StartPeriod'));
  const last = yearOf(descend(range, 'EndPeriod'));
  return {
    areas,
    codes: new Map(DIMENSION_IDS.map((id) => [id, codesIn(id)] as const)),
    observations,
    series,
    ...(first !== undefined && last !== undefined && { years: { first, last } }),
  };
}

/** From a date such as `1963-01-01T00:00:00`. */
function yearOf(date: XmlNode | undefined): number | undefined {
  return toNumber(textOf(date).slice(0, 4));
}

/** The first child at each step, for elements that occur once. */
function descend(from: XmlNode | undefined, ...path: readonly string[]): XmlNode | undefined {
  return path.reduce<XmlNode | undefined>((parent, name) => childList(parent, name)[0], from);
}

/** What tells code lists apart, read from a list or from a reference to it. */
function artefactKey(node: XmlNode | undefined): string {
  return ['agencyID', 'id', 'version'].map((name) => attributeOf(node, name)).join();
}

/** Names come once per language. The source has given only English so far. */
function englishText(node: XmlNode, name: string): string {
  const texts = childList(node, name);
  return textOf(texts.find((text) => attributeOf(text, 'lang') === 'en') ?? texts[0]);
}
