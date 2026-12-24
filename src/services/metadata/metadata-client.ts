/**
 * @fileoverview Definition reports from UNSD's metadata API: fetched by series, shared by the series
 * they cover.
 *
 * Module contract:
 * - Owns the 24-hour report cache. Every series a report lists under its own indicator points at the
 *   one parsed report. A report can also mention series of other indicators, which have their own.
 * - `getDefinitions` never fails because of the upstream: a report that cannot be read, or not in the
 *   time left, is an `unavailable` entry. It still rejects with the reason of `call.signal`.
 * - One call asks for its reports one after another, since each may cover the series that follow.
 *   Callers never wait for each other, except those asking for the same series, who share a request.
 *
 * @module services/metadata/metadata-client
 */

import type { CallBudget, Clock } from '@/services/call-budget.js';
import { listOf } from '@/services/sdg/english.js';
import { foldText } from '@/services/sdg/fold.js';
import type { SeriesInfo } from '@/services/sdg/types.js';
import { type LoadedEntries, SharedLoad } from '@/services/shared-load.js';
import type { Upstream } from '@/services/upstream.js';
import { upstreamReasonOf } from '@/services/upstream-error.js';
import { attributeOf, childList, parseXml, textOf } from '@/services/xml.js';
import { htmlToMarkdown, htmlToPlainLines } from './html-to-markdown.js';

/** A part of a report in a section that joins several. */
interface Part {
  readonly attribute: string;
  /** Its number and title in the report, by which the texts refer to each other: "See 4.d". */
  readonly title: string;
}

/**
 * Section names the tools use, and where each one stands in a report: in one attribute, or in the
 * parts it joins. Every part of a report belongs to a section, except the contact.
 */
const SECTIONS = {
  definition: 'STAT_CONC_DEF',
  limitations: 'REC_USE_LIM',
  rationale: 'RATIONALE',
  method: 'DATA_COMP',
  comparability: 'COMPARABILITY',
  regional_aggregation: 'REG_AGG',
  data_sources: 'SOURCE_TYPE',
  collection_method: 'COLL_METHOD',
  release_calendar: [
    { attribute: 'FREQ_COLL', title: '3.c. Data collection calendar' },
    { attribute: 'REL_CAL_POLICY', title: '3.d. Data release calendar' },
  ],
  data_providers: [
    { attribute: 'DATA_SOURCE', title: '3.e. Data providers' },
    { attribute: 'COMPILING_ORG', title: '3.f. Data compilers' },
    { attribute: 'INST_MANDATE', title: '3.g. Institutional mandate' },
  ],
  coverage: 'COVERAGE',
  unit: 'UNIT_MEASURE',
  classifications: 'CLASS_SYSTEM',
  imputation: 'IMPUTATION',
  adjustments: 'ADJUSTMENT',
  quality: [
    { attribute: 'DATA_VALIDATION', title: '4.d. Validation' },
    { attribute: 'QUALITY_MGMNT', title: '4.i. Quality management' },
    { attribute: 'QUALITY_ASSURE', title: '4.j. Quality assurance' },
    { attribute: 'QUALITY_ASSMNT', title: '4.k. Quality assessment' },
  ],
  national_guidance: 'DOC_METHOD',
  related_indicators: 'SDG_RELATED_INDICATORS',
  references: 'OTHER_DOC',
} as const satisfies Readonly<Record<string, string | readonly Part[]>>;

/** Read where an attribute has no text. The report on 17.18.3 has its data sources under the heading above them. */
const STAND_INS: ReadonlyMap<string, string> = new Map([['SOURCE_TYPE', 'SRC_TYPE_COLL_METHOD']]);

/** A section of a report, by its name in the tools. */
export type SectionName = keyof typeof SECTIONS;

/** In the order the tools list them. */
export const SECTION_NAMES = Object.keys(SECTIONS) as readonly SectionName[];

/** One entry of the report's own list of the series it covers. */
export interface ReportSeries {
  /** Absent where the report lists titles only. In the report's own spelling, whose case can differ from the source's code. */
  readonly code?: string;
  /** The first number, where the entry gives several. */
  readonly indicator?: string;
  /** The entry as written, numbers included. A footnote on it is left out. */
  readonly text: string;
  /** Without the code and the numbers. */
  readonly title: string;
}

/** Text of one section. */
export interface ReportSection {
  readonly imagesOmitted: number;
  /** Whole, as markdown. In a section that joins several parts, each has its number and title as a heading. */
  readonly text: string;
}

/** One parsed report. */
export interface DefinitionReport {
  /** Plain text, several agencies separated by semicolons. */
  readonly custodianAgencies?: string;
  /** Sections with text, in the order of `SECTION_NAMES`. */
  readonly sections: ReadonlyMap<SectionName, ReportSection>;
  /** Empty for the few reports that list none. */
  readonly series: readonly ReportSeries[];
  /** As written, usually `YYYY-MM-DD`. */
  readonly updated?: string;
}

/** A report and the series on the page it speaks for. */
export type Definition =
  | {
      readonly status: 'ok';
      readonly appliesTo: readonly string[];
      /** False when the report's own list leaves out the series in `appliesTo`, so its text may define another measure. Also false when it has no list. */
      readonly namesSeries: boolean;
      readonly report: DefinitionReport;
    }
  | { readonly status: 'unavailable'; readonly appliesTo: readonly string[] };

/** What a definition is asked for. The title is matched where a report lists no codes. */
export type DefinedSeries = Pick<SeriesInfo, 'code' | 'title'>;

/** Used by the catalogue and by `sdg_describe_indicator`. */
export interface MetadataClient {
  /**
   * One entry per distinct report, in the order of the first series each covers. Every series given
   * is in exactly one `appliesTo`. Reports with identical sections come back as one, unless only one
   * of them names its series. A series whose own request brings no report is covered by any other
   * report on the page that names it; the rest share one `unavailable` entry.
   */
  getDefinitions(
    series: readonly DefinedSeries[],
    call: CallBudget,
  ): Promise<readonly Definition[]>;
  /**
   * The report the API answers with for one code, or `undefined` when it has none. For the title and
   * number of a series the code list leaves out. Rejects with an `upstream_*` error.
   */
  getReport(code: string, call: CallBudget): Promise<DefinitionReport | undefined>;
}

/** What the client needs. The caller owns `upstream` and disposes it. */
export interface MetadataClientDeps {
  /** Without a trailing slash. */
  readonly baseUrl: string;
  readonly clock?: Clock;
  readonly upstream: Upstream;
}

const REPORT_TTL_MS = 24 * 3_600_000;

/** Room for a report on each of the 234 indicators. They run to 20,000 characters on average. */
const MAX_KEPT_CHARACTERS = 8_000_000;

/** A report with the cache keys of the series it covers. */
interface KeptReport {
  readonly covers: ReadonlySet<string>;
  readonly report: DefinitionReport;
}

export function createMetadataClient({
  baseUrl,
  clock,
  upstream,
}: MetadataClientDeps): MetadataClient {
  const reports = new SharedLoad<KeptReport>({
    ...(clock && { clock }),
    maxWeight: MAX_KEPT_CHARACTERS,
    ttlMs: REPORT_TTL_MS,
    weigh: weightOf,
  });

  const fetchReport = async (code: string, own: CallBudget): Promise<LoadedEntries<KeptReport>> => {
    const kept = await upstream.get(
      {
        endpoint: 'definition report',
        parse: parseReport,
        url: `${baseUrl}/G.${encodeURIComponent(code)}.1`,
      },
      own,
    );
    return new Map(kept && [codeKey(code), ...kept.covers].map((covered) => [covered, kept]));
  };

  /** `undefined` when the API has no report for the series. Rejects like `getReport`. */
  const read = async (
    { code, title }: DefinedSeries,
    call: CallBudget,
  ): Promise<KeptReport | undefined> => {
    const key = codeKey(code);
    const kept = reports.peek(key) ?? (title === null ? undefined : reports.peek(titleKey(title)));
    return kept ?? (await reports.load(key, call, (own) => fetchReport(code, own))).get(key);
  };

  const readIfAvailable = async (
    series: DefinedSeries,
    call: CallBudget,
  ): Promise<KeptReport | undefined> => {
    try {
      return await read(series, call);
    } catch (error) {
      if (!upstreamReasonOf(error)) throw error;
      return;
    }
  };

  return {
    async getDefinitions(series, call) {
      const found: { isNamed: boolean; report: DefinitionReport }[] = [];
      /** The entry of `found` that each series has so far. */
      const entryOf = new Map<string, (typeof found)[number]>();
      for (const asked of series) {
        if (entryOf.has(asked.code)) continue;
        const kept = await readIfAvailable(asked, call);
        if (!kept) continue;
        const isNamed = names(kept, asked);
        let entry = found.find(
          (one) => one.isNamed === isNamed && haveSameSections(one.report, kept.report),
        );
        if (!entry) {
          entry = { isNamed, report: kept.report };
          found.push(entry);
        }
        const covered = isNamed ? series.filter((one) => names(kept, one)) : [asked];
        for (const { code } of covered) if (!entryOf.has(code)) entryOf.set(code, entry);
      }
      const codes = [...new Set(series.map(({ code }) => code))];
      return Array.from(
        Map.groupBy(codes, (code) => entryOf.get(code)),
        ([entry, appliesTo]): Definition =>
          entry
            ? { appliesTo, namesSeries: entry.isNamed, report: entry.report, status: 'ok' }
            : { appliesTo, status: 'unavailable' },
      );
    },

    async getReport(code, call) {
      return (await read({ code, title: null }, call))?.report;
    },
  };
}

/** The report for `IT_USE_II99` calls it `IT_USE_ii99`. */
const codeKey = (code: string): string => code.toUpperCase();

/**
 * For the reports that list titles alone. They end a title in a parenthesis, `(ratio)`, that the
 * code list leaves out. The space keeps these keys apart from codes.
 */
const titleKey = (title: string): string => `title ${foldText(title.replace(/ ?\([^()]*\)$/, ''))}`;

const names = ({ covers }: KeptReport, { code, title }: DefinedSeries): boolean =>
  covers.has(codeKey(code)) || (title !== null && covers.has(titleKey(title)));

/** Characters of text, divided among the keys that point at the one report. */
function weightOf({ covers, report }: KeptReport): number {
  const characters = [...report.sections.values()].reduce((sum, { text }) => sum + text.length, 0);
  return Math.ceil(characters / Math.max(1, covers.size));
}

function haveSameSections(a: DefinitionReport, b: DefinitionReport): boolean {
  if (a.sections.size !== b.sections.size) return false;
  return [...a.sections].every(([name, { text }]) => b.sections.get(name)?.text === text);
}

/* Reading a report */

/** `undefined` for an answer without sections, which is how the API says that it does not know a series. */
function parseReport(xml: string): KeptReport | undefined {
  const attributes = new Map(
    childList(parseXml(xml, 'GenericMetadata'), 'MetadataSet')
      .flatMap((set) => childList(set, 'Report'))
      .flatMap((report) => childList(report, 'AttributeSet'))
      .flatMap((set) => childList(set, 'ReportedAttribute'))
      .map((attribute) => [attributeOf(attribute, 'id'), textOf(childList(attribute, 'Text')[0])]),
  );
  const linesOf = (id: string) => htmlToPlainLines(attributes.get(id) ?? '');

  /** Undefined where the report has no text. */
  const convert = (attribute: string): ReportSection | undefined => {
    const { imagesOmitted, markdown } = htmlToMarkdown(attributes.get(attribute) ?? '');
    if (markdown !== '') return { imagesOmitted, text: markdown };
    const standIn = STAND_INS.get(attribute);
    return standIn === undefined ? undefined : convert(standIn);
  };

  const sections = new Map<SectionName, ReportSection>();
  for (const name of SECTION_NAMES) {
    const from: string | readonly Part[] = SECTIONS[name];
    const section = typeof from === 'string' ? convert(from) : joinParts(from, convert);
    if (section) sections.set(name, section);
  }
  if (sections.size === 0) return;

  const listed = readSeriesList(linesOf('SDG_SERIES_DESCR'));
  const custodianAgencies = linesOf('SDG_CUSTODIAN_AGENCIES').join('; ');
  const updated = linesOf('META_LAST_UPDATE').join(' ');
  return {
    covers: findCovered(listed, numbersIn(linesOf('SDG_INDICATOR').join(' '))[0]),
    report: {
      sections,
      series: listed.map(({ entry }) => entry),
      ...(custodianAgencies !== '' && { custodianAgencies }),
      ...(updated !== '' && { updated }),
    },
  };
}

/** The parts with text, each under its heading. Parts with the same text have it once, under a joint heading. */
function joinParts(
  parts: readonly Part[],
  convert: (attribute: string) => ReportSection | undefined,
): ReportSection | undefined {
  const titlesOf = new Map<string, string[]>();
  let imagesOmitted = 0;
  for (const { attribute, title } of parts) {
    const converted = convert(attribute);
    if (!converted) continue;
    const titles = titlesOf.get(converted.text);
    if (titles) titles.push(title);
    else {
      titlesOf.set(converted.text, [title]);
      imagesOmitted += converted.imagesOmitted;
    }
  }
  if (titlesOf.size === 0) return;
  const text = Array.from(titlesOf, ([text, titles]) => `## ${listOf(titles)}\n\n${text}`);
  return { imagesOmitted, text: text.join('\n\n') };
}

interface SeriesLine {
  readonly entry: ReportSeries;
  /** Every indicator number the entry gives: `[1.5.1, 11.5.1, 13.1.1]`. */
  readonly numbers: readonly string[];
}

const numbersIn = (text: string): string[] =>
  text.toLowerCase().match(/\b\d{1,2}\.[\da-z]{1,2}\.\d{1,2}\b/g) ?? [];

/** Lines without a code are headings and remarks where others have one, and the series themselves where none does. */
function readSeriesList(lines: readonly string[]): readonly SeriesLine[] {
  const listed = lines.map(readSeriesLine);
  const coded = listed.filter(({ entry }) => entry.code !== undefined);
  return coded.length > 0 ? coded : listed.filter(({ entry }) => !entry.text.endsWith(':'));
}

/** Reads `SH_STA_WASTN - Children moderately or severely wasted (number) [2.2.2]`. */
function readSeriesLine(text: string): SeriesLine {
  const [prefix = '', code] = /^([a-z][a-z\d]*(?:_[a-z\d]+)+) ?[-:\u{2013}] ?/iu.exec(text) ?? [];
  const [suffix = '', brackets = ''] = / ?\[([^\][]*)\]$/.exec(text) ?? [];
  const numbers = numbersIn(brackets);
  // Other brackets belong to the title.
  const title = text.slice(prefix.length, text.length - (numbers.length > 0 ? suffix.length : 0));
  return {
    entry: {
      text,
      title,
      ...(code !== undefined && { code }),
      ...(numbers[0] !== undefined && { indicator: numbers[0] }),
    },
    numbers,
  };
}

/**
 * The report on 17.13.1 also lists series "already associated with other indicators", and the API
 * answers for those with other reports. So an entry counts only under the report's own number, or
 * without any. Where no entry gives the report's number, the numbers prove nothing and all of them count.
 */
function findCovered(listed: readonly SeriesLine[], own: string | undefined): ReadonlySet<string> {
  const isOwn = ({ numbers }: SeriesLine) => own !== undefined && numbers.includes(own);
  const covered = listed.some(isOwn)
    ? listed.filter((series) => series.numbers.length === 0 || isOwn(series))
    : listed;
  return new Set(
    covered.map(({ entry }) =>
      entry.code === undefined ? titleKey(entry.title) : codeKey(entry.code),
    ),
  );
}

let _client: MetadataClient | undefined;

/** Called once in `setup()`. */
export function initMetadataClient(deps: MetadataClientDeps): MetadataClient {
  _client = createMetadataClient(deps);
  return _client;
}

export function getMetadataClient(): MetadataClient {
  if (!_client) throw new Error('Metadata client used before initMetadataClient().');
  return _client;
}
