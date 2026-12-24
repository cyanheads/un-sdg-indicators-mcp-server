/**
 * @fileoverview Tests for definition reports: what is read from one, which series it speaks for, and
 * who waits for whom. The network is faked at `fetch`, and the reports are excerpts of published ones.
 * @module tests/services/metadata/metadata-client.test
 */

import { createFetchMock } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMetadataClient,
  type DefinedSeries,
  type Definition,
  type DefinitionReport,
  getMetadataClient,
  initMetadataClient,
  type MetadataClient,
} from '@/services/metadata/metadata-client.js';
import { createUpstream, type Upstream } from '@/services/upstream.js';
import { createCaller, type Outcome, type Reply, watch } from '../../helpers/fake-host.js';
import { readFixture } from '../../helpers/fixtures.js';

const BASE_URL = 'https://unstats.un.org/SDGMetadataAPI/api/Metadata/SDMXReport';
const HOUR_MS = 3_600_000;

const definition = (name: string): string => readFixture(`definitions/report-${name}.xml`);

/** What the API answers with, by the series asked for. For any other series: a report without sections. */
const PUBLISHED: Readonly<Record<string, string>> = {
  EN_EWT_GENV: definition('electronic-waste'),
  EN_HAZ_GENV: definition('electronic-waste'),
  EN_LND_SLUM: definition('slums'),
  // The API answers for the first of these with the report on the second.
  ER_MRN_MARIN: readFixture('catalogue/report-marine.xml'),
  ER_MRN_MPA: readFixture('catalogue/report-marine.xml'),
  ER_UNCLOS_IMPLE26: readFixture('catalogue/report-unclos.xml'),
  FP_CPI_TOTL_ZG: definition('macroeconomy'),
  GC_TAX_TOTL_GD_ZS: definition('macroeconomy'),
  SG_GEN_EQPWN: definition('gender-budget'),
  SG_STT_NSDSFDDNR: definition('statistical-plans'),
  TM_TAX_WMFN: definition('tariffs'),
  IT_USE_II99: definition('internet'),
  SG_DMK_JDC: definition('judiciary'),
  SG_DMK_PSRVC: definition('public-service'),
  SH_HLF_EMED: definition('medicines'),
  SI_POV_DAY1: definition('poverty'),
  SI_POV_EMP1: definition('working-poverty'),
  SL_TLF_UEM: definition('unemployment'),
  VC_DSR_MTMP: definition('disasters'),
};

/** A report in the elements of the API, for a case that no published one shows. */
function writeReport(attributes: Readonly<Record<string, string>>): string {
  const written = Object.entries(attributes).map(
    ([id, html]) =>
      `<gen:ReportedAttribute id="${id}"><com:Text xml:lang="en"><![CDATA[${html}]]></com:Text></gen:ReportedAttribute>`,
  );
  return definition('poverty').replace(
    /<gen:AttributeSet>[\s\S]*<\/gen:AttributeSet>/,
    () => `<gen:AttributeSet>${written.join('')}</gen:AttributeSet>`,
  );
}

interface Api {
  /** The series of each request, in order. */
  readonly asked: string[];
  /** The signal of each request. */
  readonly signals: AbortSignal[];
  /** Takes the place of the published answer. */
  readonly special: Map<string, Reply>;
}

let api: Api;
let client: MetadataClient;
let restoreFetch: () => void;
let upstream: Upstream;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  api = { asked: [], signals: [], special: new Map() };
  const http = createFetchMock([
    {
      match: () => true,
      respond: ({ signal, url }) => {
        const series = url.slice(`${BASE_URL}/G.`.length, -'.1'.length);
        expect(url).toBe(`${BASE_URL}/G.${series}.1`);
        api.asked.push(series);
        api.signals.push(signal);
        const body = PUBLISHED[series] ?? readFixture('catalogue/report-unknown.xml');
        return answer(api.special.get(series) ?? { body, status: 200 }, signal);
      },
    },
  ]);
  http.install();
  restoreFetch = () => http.restore();
  upstream = createUpstream({
    attemptTimeoutMs: 20_000,
    maxBodyBytes: 20_000_000,
    name: "UNSD's metadata API",
  });
  client = createMetadataClient({ baseUrl: BASE_URL, upstream });
});

afterEach(() => {
  upstream.dispose();
  restoreFetch();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function answer(reply: Reply, signal: AbortSignal): Promise<Response> {
  if (reply instanceof Error) return Promise.reject(reply);
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    if (reply === 'hang') return;
    const { body = '', delayMs = 0, status } = reply;
    setTimeout(() => resolve(new Response(body, { status })), delayMs);
  });
}

/** Lets a promise end, both retries of a request included. */
async function finish<T>(promise: Promise<T>, ms = 5_000): Promise<Outcome<T>> {
  const outcome = watch(promise);
  await vi.advanceTimersByTimeAsync(ms);
  return outcome;
}

/** A code, or a code and the title that a report without codes is matched by. */
type Wanted = string | readonly [code: string, title: string];

const seriesOf = (...wanted: readonly Wanted[]): readonly DefinedSeries[] =>
  wanted.map(
    (one): DefinedSeries =>
      typeof one === 'string' ? { code: one, title: null } : { code: one[0], title: one[1] },
  );

async function define(...wanted: readonly Wanted[]): Promise<readonly Definition[]> {
  const { error, value } = await finish(
    client.getDefinitions(seriesOf(...wanted), createCaller().call),
  );
  if (!value) throw error ?? new Error('The definitions did not arrive.');
  return value;
}

async function read(code: string): Promise<DefinitionReport> {
  const { error, value } = await finish(client.getReport(code, createCaller().call));
  if (!value) throw error ?? new Error(`No report came for ${code}.`);
  return value;
}

/** Each definition as its series and whether the report names them. */
const outline = (definitions: readonly Definition[] | undefined) =>
  definitions?.map(({ appliesTo, ...rest }) => [
    appliesTo.join(' '),
    rest.status === 'ok' ? (rest.namesSeries ? 'named' : 'not named') : 'unavailable',
  ]);

/** The one report among the definitions, for a test that expects one. */
function onlyReport(definitions: readonly Definition[]): DefinitionReport {
  const [only, ...others] = definitions;
  if (only?.status !== 'ok' || others.length > 0) throw new Error('Expected one report.');
  return only.report;
}

describe('reading a report', () => {
  it('reads the sections, the agencies, the date and the list of series', async () => {
    const report = await read('IT_USE_II99');
    expect(report.custodianAgencies).toBe('International Telecommunication Union (ITU)');
    expect(report.updated).toBe('2024-07-29');
    expect(report.series).toEqual([
      {
        code: 'IT_USE_ii99',
        indicator: '17.8.1',
        text: 'IT_USE_ii99 - Proportion of individuals using the Internet [17.8.1]',
        title: 'Proportion of individuals using the Internet',
      },
    ]);
    expect([...report.sections]).toEqual([
      [
        'limitations',
        {
          imagesOmitted: 0,
          text: 'While the data on the percentage of individuals using the Internet are very reliable for countries that have collected the data through official household surveys, they are less reliable in cases where the number of Internet users is estimated by the International Telecommunication Union (ITU). ITU is encouraging all countries to collect data on this indicator through official surveys and the number of countries with official data for this indicator is increasing.',
        },
      ],
      [
        'data_providers',
        { imagesOmitted: 0, text: '## 3.e. Data providers\n\nNational Statistical Office (NSO).' },
      ],
      ['unit', { imagesOmitted: 0, text: 'Percent (%)' }],
    ]);
  });

  const setReport = (attributes: Readonly<Record<string, string>>, code = 'SI_POV_DAY1') =>
    api.special.set(code, { body: writeReport(attributes), status: 200 });
  const textsOf = async (code: string) =>
    Object.fromEntries([...(await read(code)).sections].map(([name, { text }]) => [name, text]));

  it('has every part of a report in one section, except the contact', async () => {
    const attributes = [
      'CONTACT_ORGANISATION',
      'CONTACT_PERSON',
      'SDG_RELATED_INDICATORS',
      'STAT_CONC_DEF',
      'UNIT_MEASURE',
      'CLASS_SYSTEM',
      'SOURCE_TYPE',
      'COLL_METHOD',
      'FREQ_COLL',
      'REL_CAL_POLICY',
      'DATA_SOURCE',
      'COMPILING_ORG',
      'INST_MANDATE',
      'RATIONALE',
      'REC_USE_LIM',
      'DATA_COMP',
      'DATA_VALIDATION',
      'ADJUSTMENT',
      'IMPUTATION',
      'REG_AGG',
      'DOC_METHOD',
      'QUALITY_MGMNT',
      'QUALITY_ASSURE',
      'QUALITY_ASSMNT',
      'COVERAGE',
      'COMPARABILITY',
      'OTHER_DOC',
    ];
    setReport(
      Object.fromEntries(attributes.map((id) => [id, `<p>From ${id.replaceAll('_', ' ')}</p>`])),
    );
    const report = await read('SI_POV_DAY1');
    expect([...report.sections].map(([name, { text }]) => [name, text])).toEqual([
      ['definition', 'From STAT CONC DEF'],
      ['limitations', 'From REC USE LIM'],
      ['rationale', 'From RATIONALE'],
      ['method', 'From DATA COMP'],
      ['comparability', 'From COMPARABILITY'],
      ['regional_aggregation', 'From REG AGG'],
      ['data_sources', 'From SOURCE TYPE'],
      ['collection_method', 'From COLL METHOD'],
      [
        'release_calendar',
        '## 3.c. Data collection calendar\n\nFrom FREQ COLL\n\n## 3.d. Data release calendar\n\nFrom REL CAL POLICY',
      ],
      [
        'data_providers',
        '## 3.e. Data providers\n\nFrom DATA SOURCE\n\n## 3.f. Data compilers\n\nFrom COMPILING ORG\n\n## 3.g. Institutional mandate\n\nFrom INST MANDATE',
      ],
      ['coverage', 'From COVERAGE'],
      ['unit', 'From UNIT MEASURE'],
      ['classifications', 'From CLASS SYSTEM'],
      ['imputation', 'From IMPUTATION'],
      ['adjustments', 'From ADJUSTMENT'],
      [
        'quality',
        '## 4.d. Validation\n\nFrom DATA VALIDATION\n\n## 4.i. Quality management\n\nFrom QUALITY MGMNT\n\n## 4.j. Quality assurance\n\nFrom QUALITY ASSURE\n\n## 4.k. Quality assessment\n\nFrom QUALITY ASSMNT',
      ],
      ['national_guidance', 'From DOC METHOD'],
      ['related_indicators', 'From SDG RELATED INDICATORS'],
      ['references', 'From OTHER DOC'],
    ]);
    expect(JSON.stringify(report)).not.toContain('CONTACT');
  });

  it('prints parts with one text once, under a joint heading (5.c.1)', async () => {
    const { quality, release_calendar } = await textsOf('SG_GEN_EQPWN');
    const [validation, others, ...more] = quality?.split(/\n\n(?=## )/) ?? [];
    expect(validation).toMatch(
      /^## 4\.d\. Validation\n\nGuidance and instructions for reporting .* by a country\.$/,
    );
    expect(others).toBe(
      '## 4.i. Quality management, 4.j. Quality assurance, and 4.k. Quality assessment\n\nSee 4.d on validation',
    );
    expect(more).toEqual([]);
    expect(release_calendar).toBe(
      '## 3.c. Data collection calendar\n\nData collected every 3 years\n\n## 3.d. Data release calendar\n\nFirst quarter, every 3 years',
    );
  });

  it('puts the joint heading where the first of the equal parts stands', async () => {
    setReport({
      DATA_VALIDATION: '<p>Not applicable</p>',
      QUALITY_ASSMNT: '<p>not applicable</p>',
      QUALITY_ASSURE: '<p> Not  applicable </p>',
      QUALITY_MGMNT: '<p>Checked twice.</p>',
    });
    expect(await textsOf('SI_POV_DAY1')).toEqual({
      quality:
        '## 4.d. Validation and 4.j. Quality assurance\n\nNot applicable\n\n## 4.i. Quality management\n\nChecked twice.\n\n## 4.k. Quality assessment\n\nnot applicable',
    });
  });

  it('heads a part that stands alone in its section, and none that has no text (17.10.1)', async () => {
    expect(await textsOf('TM_TAX_WMFN')).toEqual({
      data_providers:
        '## 3.f. Data compilers\n\nITC, WTO and UNCTAD will jointly report on this indicator',
    });
    setReport({ INST_MANDATE: '<p> </p>', QUALITY_MGMNT: '', RATIONALE: 'a' });
    expect(await textsOf('SI_POV_DAY1')).toEqual({ rationale: 'a' });
  });

  it('finds the data sources that one report has under the heading above them (17.18.3)', async () => {
    const { data_providers, data_sources } = await textsOf('SG_STT_NSDSFDDNR');
    expect(data_sources).toMatch(
      /^3\.a\. Data sources \(SOURCE_TYPE\)\.\n\nPartnership in Statistics for Development in the 21st Century \(PARIS21\) SDG Survey/,
    );
    expect(data_providers).toBe(
      '## 3.e. Data providers\n\nNational Statistics Offices (NSO) of countries',
    );
    const elsewhere = '<p>Surveys</p>';
    setReport({ SOURCE_TYPE: '<p>Censuses</p>', SRC_TYPE_COLL_METHOD: elsewhere }, 'AG_A_X');
    expect(await textsOf('AG_A_X')).toEqual({ data_sources: 'Censuses' });
    setReport({ SOURCE_TYPE: '<p> </p>', SRC_TYPE_COLL_METHOD: elsewhere }, 'AG_B_X');
    expect(await textsOf('AG_B_X')).toEqual({ data_sources: 'Surveys' });
  });

  it('counts the images of the texts it prints, and those of a repeated one once', async () => {
    const image = '<p><img src="data:image/png;base64,AA"></p>';
    setReport({
      DATA_VALIDATION: `<p>a</p>${image}${image}`,
      QUALITY_ASSMNT: image,
      QUALITY_ASSURE: image,
      QUALITY_MGMNT: '<p>b</p>',
    });
    expect((await read('SI_POV_DAY1')).sections.get('quality')?.imagesOmitted).toBe(3);
  });

  it('converts a section to markdown and counts its images', async () => {
    const body = writeReport({
      STAT_CONC_DEF:
        '<p>Emissions of CO<sub>2</sub></p><p><img src="data:image/png;base64,AA"></p>',
      RATIONALE: '<p> </p>',
    });
    api.special.set('SI_POV_DAY1', { body, status: 200 });
    expect([...(await read('SI_POV_DAY1')).sections]).toEqual([
      [
        'definition',
        {
          imagesOmitted: 1,
          text: 'Emissions of CO₂\n\n[image in the source; see the PDF]',
        },
      ],
    ]);
  });

  it('reads a date that the source wraps in a paragraph', async () => {
    expect((await read('SH_HLF_EMED')).updated).toBe('2019-01-01');
  });

  it('leaves out a date and agencies that the report does not give', async () => {
    api.special.set('SI_POV_DAY1', { body: writeReport({ RATIONALE: 'a' }), status: 200 });
    const report = await read('SI_POV_DAY1');
    expect(report).not.toHaveProperty('updated');
    expect(report).not.toHaveProperty('custodianAgencies');
    expect(report.series).toEqual([]);
  });

  it('separates several agencies', async () => {
    const body = writeReport({
      RATIONALE: 'a',
      SDG_CUSTODIAN_AGENCIES:
        '<p>United Nations Children&apos;s Fund (UNICEF)</p>\n<p>World Health Organization (WHO)</p>',
    });
    api.special.set('SH_STA_WAST', { body, status: 200 });
    expect((await read('SH_STA_WAST')).custodianAgencies).toBe(
      "United Nations Children's Fund (UNICEF); World Health Organization (WHO)",
    );
  });

  it('takes titles alone for the series where no line has a code', async () => {
    const title = 'Proportions of positions in the judiciary compared to national distributions';
    expect((await read('SG_DMK_JDC')).series.map((one) => [one.code, one.title])).toEqual([
      [undefined, `${title} (ratio)`],
      [undefined, `${title}, Higher Courts (ratio)`],
      [undefined, `${title}, Lower Courts (ratio)`],
      [undefined, `${title}, Constitutional Court (ratio)`],
    ]);
  });

  it('takes the lines between series for remarks where others have a code', async () => {
    const listed = (await read('FP_CPI_TOTL_ZG')).series;
    expect(listed).toHaveLength(24);
    expect(listed.map(({ title }) => title)).not.toContain(
      'Series that are part of the dashboard but already associated with other indicators are listed below.',
    );
    expect(listed.at(-1)).toEqual({
      code: 'SL_TLF_UEM',
      indicator: '8.5.2',
      text: 'SL_TLF_UEM - Unemployment rate, by sex and age - 13th ICLS (%) [8.5.2]',
      title: 'Unemployment rate, by sex and age - 13th ICLS (%)',
    });
  });

  it('gives the first of several indicator numbers, and keeps all of them in the text', async () => {
    const [first] = (await read('VC_DSR_MTMP')).series;
    expect(first).toEqual({
      code: 'VC_DSR_AFFCT',
      indicator: '1.5.1',
      text: 'VC_DSR_AFFCT - Number of people affected by disaster [1.5.1, 11.5.1, 13.1.1]',
      title: 'Number of people affected by disaster',
    });
  });

  it('keeps a bracket that belongs to the title', async () => {
    const body = writeReport({
      RATIONALE: 'a',
      SDG_SERIES_DESCR:
        '<p>AG_LND_SUST_PRXTS - [PROXY] Progress toward sustainable agriculture, trend score [2.4.1]</p><p>AG_X_Y - Share of land [hectares]</p>',
    });
    api.special.set('AG_LND_SUST_PRXTS', { body, status: 200 });
    expect((await read('AG_LND_SUST_PRXTS')).series.map(({ title }) => title)).toEqual([
      '[PROXY] Progress toward sustainable agriculture, trend score',
      'Share of land [hectares]',
    ]);
  });
});

describe('getReport', () => {
  it('returns nothing for a series the API does not know, and asks once', async () => {
    const { error, value } = await finish(client.getReport('ZZ_NOT_REAL', createCaller().call));
    expect([error, value]).toEqual([undefined, undefined]);
    expect(api.asked).toEqual(['ZZ_NOT_REAL']);
  });

  it('gives the title and number of a series that the code list leaves out', async () => {
    const { series } = await read('ER_UNCLOS_IMPLE26');
    expect(series.find(({ code }) => code === 'ER_UNCLOS_IMPLE26')).toMatchObject({
      indicator: '14.c.1',
      title: 'Score for the implementation of UNCLOS and its implementing agreements (%)',
    });
  });

  it.each<[string, Reply, string, number]>([
    ['a fault of the host', { status: 503 }, 'upstream_unavailable', 3],
    ['a connection that fails', new TypeError('fetch failed'), 'upstream_unavailable', 3],
    [
      'a page in place of a report',
      { body: '<html></html>', status: 200 },
      'upstream_unavailable',
      3,
    ],
    [
      'a report that is cut off',
      { body: definition('poverty').slice(0, -40), status: 200 },
      'upstream_unavailable',
      3,
    ],
    ['a refusal', { status: 403 }, 'upstream_unavailable', 1],
  ])('rejects after %s, and asks again on the next call', async (_, reply, reason, attempts) => {
    api.special.set('SI_POV_DAY1', reply);
    const { error } = await finish(client.getReport('SI_POV_DAY1', createCaller().call));
    expect(error).toMatchObject({ data: { reason } });
    expect(api.asked).toHaveLength(attempts);

    api.special.clear();
    expect((await read('SI_POV_DAY1')).custodianAgencies).toBe('World Bank (WB)');
  });
});

describe('which series a report speaks for', () => {
  it('returns nothing for no series', async () => {
    expect(await define()).toEqual([]);
    expect(api.asked).toEqual([]);
  });

  it('gives one report to all the series it lists, after one request (12.4.2)', async () => {
    const definitions = await define('EN_EWT_GENV', 'EN_HAZ_GENV', 'EN_TWT_GENV');
    expect(outline(definitions)).toEqual([['EN_EWT_GENV EN_HAZ_GENV EN_TWT_GENV', 'named']]);
    expect(api.asked).toEqual(['EN_EWT_GENV']);
  });

  it('reads two reports for one indicator where each lists its own series (1.1.1)', async () => {
    const definitions = await define('SI_POV_DAY1', 'SI_POV_EMP1');
    expect(outline(definitions)).toEqual([
      ['SI_POV_DAY1', 'named'],
      ['SI_POV_EMP1', 'named'],
    ]);
    expect(definitions.map((one) => one.status === 'ok' && one.report.custodianAgencies)).toEqual([
      'World Bank (WB)',
      'International Labour Organization (ILO)',
    ]);
  });

  it('finds a series that the report names in another case (17.8.1)', async () => {
    expect(outline(await define('IT_USE_II99'))).toEqual([['IT_USE_II99', 'named']]);
  });

  it('says so when a report leaves out the series it was asked for (14.5.1)', async () => {
    const definitions = await define('ER_MRN_MARIN', 'ER_MRN_MPA');
    // One text, and only for the second series is it the right one.
    expect(outline(definitions)).toEqual([
      ['ER_MRN_MARIN', 'not named'],
      ['ER_MRN_MPA', 'named'],
    ]);
    const [marine] = definitions;
    expect(marine?.status === 'ok' && marine.report.series.map(({ code }) => code)).toEqual([
      'ER_MRN_MPA',
    ]);
  });

  it('does the same whichever of the two comes first', async () => {
    expect(outline(await define('ER_MRN_MPA', 'ER_MRN_MARIN'))).toEqual([
      ['ER_MRN_MPA', 'named'],
      ['ER_MRN_MARIN', 'not named'],
    ]);
  });

  it.each([
    ['11.1.1', 'EN_LND_SLUM', 'Proportion of urban population living in slums'],
    ['3.b.3', 'SH_HLF_EMED', 'Proportion of health facilities that have a core set of medicines'],
  ])('says so when a report has no list at all (%s)', async (_, code, title) => {
    const definitions = await define([code, title]);
    expect(outline(definitions)).toEqual([[code, 'not named']]);
    expect(onlyReport(definitions).series).toEqual([]);
  });

  it('finds a series by its title where the list has no codes (16.7.1)', async () => {
    const judiciary =
      'Proportions of positions in the judiciary compared to national distributions';
    const service =
      'Proportions of positions in the public service compared to national distributions';
    expect(
      outline(
        await define(
          ['SG_DMK_PSRVC', service],
          ['SG_DMK_JDC', judiciary],
          ['SG_DMK_JDC_HGR', `${judiciary}, Higher Courts`],
          ['SG_DMK_JDC_CNS', `${judiciary}, Constitutional Court`],
        ),
      ),
    ).toEqual([
      ['SG_DMK_PSRVC', 'named'],
      ['SG_DMK_JDC SG_DMK_JDC_HGR SG_DMK_JDC_CNS', 'named'],
    ]);
    expect(api.asked).toEqual(['SG_DMK_PSRVC', 'SG_DMK_JDC']);
  });

  it('does not take a title that only begins like a listed one for it', async () => {
    const title = 'Proportions of positions in the judiciary compared to national distributions';
    expect(outline(await define(['SG_DMK_JDC', `${title}, Juvenile Courts`]))).toEqual([
      ['SG_DMK_JDC', 'not named'],
    ]);
  });

  it('leaves a series of another indicator to its own report (17.13.1 and 8.5.2)', async () => {
    const definitions = await define('FP_CPI_TOTL_ZG', 'SL_TLF_UEM', 'GC_TAX_TOTL_GD_ZS');
    expect(outline(definitions)).toEqual([
      ['FP_CPI_TOTL_ZG GC_TAX_TOTL_GD_ZS', 'named'],
      ['SL_TLF_UEM', 'named'],
    ]);
    const [, unemployment] = definitions;
    expect(unemployment?.status === 'ok' && unemployment.report.custodianAgencies).toBe(
      'International Labour Organization (ILO)',
    );
  });

  it('leaves it to its own report in a later call too', async () => {
    await define('FP_CPI_TOTL_ZG');
    expect(onlyReport(await define('SL_TLF_UEM')).updated).toBe('2026-03-27');
    expect(api.asked).toEqual(['FP_CPI_TOTL_ZG', 'SL_TLF_UEM']);
  });

  it('covers series listed under several indicators at once (1.5.1, 11.5.1, 13.1.1)', async () => {
    expect(outline(await define('VC_DSR_MTMP', 'VC_DSR_MORT', 'VC_DSR_MISS'))).toEqual([
      ['VC_DSR_MTMP VC_DSR_MORT VC_DSR_MISS', 'named'],
    ]);
    expect(api.asked).toHaveLength(1);
  });

  describe('a list that needs reading with care', () => {
    const setList = (series: string, indicator: string, ...listed: readonly string[]) => {
      const body = writeReport({
        SDG_INDICATOR: `<p>Indicator ${indicator}: Name</p>`,
        SDG_SERIES_DESCR: listed.map((line) => `<p>${line}</p>`).join('\n'),
        STAT_CONC_DEF: `<p>Text of ${series.toLowerCase()}.</p>`,
      });
      api.special.set(series, { body, status: 200 });
    };

    it('leaves out headings and remarks beside the series', async () => {
      setList('AG_A_X', '2.4.1', 'Primary series:', 'AG_A_X - A [2.4.1]', 'Subject to review');
      expect((await read('AG_A_X')).series.map(({ text }) => text)).toEqual(['AG_A_X - A [2.4.1]']);
      setList('AG_B_X', '2.4.1', 'Primary series:', 'Share of land (%)');
      expect((await read('AG_B_X')).series.map(({ text }) => text)).toEqual(['Share of land (%)']);
    });

    it('counts an entry that gives the number of the report second, or none', async () => {
      setList('VC_A_X', '13.1.1', 'VC_A_X - A [1.5.1, 13.1.1]', 'VC_B_X - B', 'VC_C_X - C [9.9.9]');
      setList('VC_C_X', '9.9.9', 'VC_C_X - C [9.9.9]');
      expect(outline(await define('VC_A_X', 'VC_B_X', 'VC_C_X'))).toEqual([
        ['VC_A_X VC_B_X', 'named'],
        ['VC_C_X', 'named'],
      ]);
    });

    it('counts every entry when none gives the number of the report', async () => {
      setList('VC_A_X', '13.1.1', 'VC_A_X - A [1.5.1]', 'VC_B_X - B [1.5.1]');
      expect(outline(await define('VC_A_X', 'VC_B_X'))).toEqual([['VC_A_X VC_B_X', 'named']]);
    });

    it('gives a series that two reports list to the first of them only', async () => {
      setList('EN_A_X', '6.6.1', 'EN_A_X - A [6.6.1]', 'EN_C_X - C [6.6.1]');
      setList('EN_B_X', '6.6.1', 'EN_B_X - B [6.6.1]', 'EN_C_X - C [6.6.1]');
      expect(outline(await define('EN_A_X', 'EN_C_X', 'EN_B_X'))).toEqual([
        ['EN_A_X EN_C_X', 'named'],
        ['EN_B_X', 'named'],
      ]);
    });
  });

  describe('two reports with one text', () => {
    const reportNaming = (list: string): Reply => ({
      body: writeReport({
        SDG_INDICATOR: '<p>Indicator 6.6.1: Water</p>',
        SDG_SERIES_DESCR: `<p>${list}</p>`,
        STAT_CONC_DEF: '<p>One text.</p>',
      }),
      status: 200,
    });

    it('come back as one when both name their series', async () => {
      api.special.set('EN_A_X', reportNaming('EN_A_X - A [6.6.1]'));
      api.special.set('EN_B_X', reportNaming('EN_B_X - B [6.6.1]'));
      expect(outline(await define('EN_A_X', 'EN_B_X'))).toEqual([['EN_A_X EN_B_X', 'named']]);
    });

    it('come back as one when neither does', async () => {
      api.special.set('EN_A_X', reportNaming('EN_C_X - C [6.6.1]'));
      api.special.set('EN_B_X', reportNaming('EN_C_X - C [6.6.1]'));
      expect(outline(await define('EN_A_X', 'EN_B_X'))).toEqual([['EN_A_X EN_B_X', 'not named']]);
    });

    it('stay two when their texts differ in one section', async () => {
      api.special.set('EN_A_X', reportNaming('EN_A_X - A [6.6.1]'));
      const other = writeReport({
        RATIONALE: '<p>And a reason.</p>',
        SDG_SERIES_DESCR: '<p>EN_B_X - B [6.6.1]</p>',
        STAT_CONC_DEF: '<p>One text.</p>',
      });
      api.special.set('EN_B_X', { body: other, status: 200 });
      expect(outline(await define('EN_A_X', 'EN_B_X'))).toEqual([
        ['EN_A_X', 'named'],
        ['EN_B_X', 'named'],
      ]);
    });
  });
});

describe('a report that cannot be read', () => {
  it('is an entry of its own, and the other series keep theirs', async () => {
    api.special.set('SI_POV_DAY1', { status: 500 });
    expect(outline(await define('SI_POV_DAY1', 'SI_POV_EMP1', 'ZZ_NOT_REAL'))).toEqual([
      ['SI_POV_DAY1 ZZ_NOT_REAL', 'unavailable'],
      ['SI_POV_EMP1', 'named'],
    ]);
  });

  it('gives way to one that a later series brings and that names it too', async () => {
    api.special.set('EN_EWT_GENV', { status: 500 });
    expect(outline(await define('EN_EWT_GENV', 'ZZ_NOT_REAL', 'EN_HAZ_GENV'))).toEqual([
      ['EN_EWT_GENV EN_HAZ_GENV', 'named'],
      ['ZZ_NOT_REAL', 'unavailable'],
    ]);
  });

  it('is one when the time of the call runs out, and what came before is kept', async () => {
    api.special.set('SI_POV_EMP1', 'hang');
    const { call } = createCaller(4_000);
    const outcome = await finish(
      client.getDefinitions(seriesOf('SI_POV_DAY1', 'SI_POV_EMP1', 'EN_LND_SLUM'), call),
      4_000,
    );
    expect(outcome.afterMs).toBe(4_000);
    expect(outline(outcome.value)).toEqual([
      ['SI_POV_DAY1', 'named'],
      ['SI_POV_EMP1 EN_LND_SLUM', 'unavailable'],
    ]);
  });

  it('is asked for again by the next call', async () => {
    api.special.set('SI_POV_DAY1', { status: 500 });
    expect(outline(await define('SI_POV_DAY1'))).toEqual([['SI_POV_DAY1', 'unavailable']]);
    api.special.clear();
    expect(outline(await define('SI_POV_DAY1'))).toEqual([['SI_POV_DAY1', 'named']]);
  });
});

describe('what is kept', () => {
  it('serves every series that a report covers from one request, for 24 hours', async () => {
    const first = onlyReport(await define('EN_EWT_GENV'));
    await vi.advanceTimersByTimeAsync(24 * HOUR_MS - 20_000);
    expect(onlyReport(await define('EN_HAZ_GENV'))).toBe(first);
    expect(await read('en_mwt_genv')).toBe(first);
    expect(api.asked).toEqual(['EN_EWT_GENV']);

    await vi.advanceTimersByTimeAsync(20_000);
    await define('EN_HAZ_GENV');
    expect(api.asked).toEqual(['EN_EWT_GENV', 'EN_HAZ_GENV']);
  });

  it('serves a series of a list without codes by its title', async () => {
    const title = 'Proportions of positions in the judiciary compared to national distributions';
    await define(['SG_DMK_JDC', title]);
    expect(outline(await define(['SG_DMK_JDC_LWR', `${title}, Lower Courts`]))).toEqual([
      ['SG_DMK_JDC_LWR', 'named'],
    ]);
    expect(api.asked).toEqual(['SG_DMK_JDC']);
  });

  it('keeps a report that leaves out its series under that series too', async () => {
    await define('ER_MRN_MARIN');
    expect(outline(await define('ER_MRN_MARIN'))).toEqual([['ER_MRN_MARIN', 'not named']]);
    expect(api.asked).toEqual(['ER_MRN_MARIN']);
  });
});

describe('several callers and requests', () => {
  const ask = (code: string, call = createCaller().call) =>
    watch(client.getDefinitions(seriesOf(code), call));

  it('asks for the reports of one call one after another', async () => {
    api.special.set('SI_POV_DAY1', {
      body: PUBLISHED.SI_POV_DAY1 ?? '',
      delayMs: 2_000,
      status: 200,
    });
    const outcome = watch(
      client.getDefinitions(seriesOf('SI_POV_DAY1', 'SI_POV_EMP1'), createCaller().call),
    );
    await vi.advanceTimersByTimeAsync(1_900);
    expect(api.asked).toEqual(['SI_POV_DAY1']);
    await vi.advanceTimersByTimeAsync(200);
    expect(api.asked).toEqual(['SI_POV_DAY1', 'SI_POV_EMP1']);
    expect(outcome.value).toHaveLength(2);
  });

  it('shares one request between callers of one series', async () => {
    api.special.set('SI_POV_DAY1', {
      body: PUBLISHED.SI_POV_DAY1 ?? '',
      delayMs: 2_000,
      status: 200,
    });
    const first = ask('SI_POV_DAY1');
    await vi.advanceTimersByTimeAsync(1_000);
    const second = ask('SI_POV_DAY1');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(outline(first.value)).toEqual([['SI_POV_DAY1', 'named']]);
    expect(outline(second.value)).toEqual([['SI_POV_DAY1', 'named']]);
    expect(api.asked).toHaveLength(1);
  });

  it('serves the other caller when one cancels, who gets its own reason back', async () => {
    api.special.set('SI_POV_DAY1', {
      body: PUBLISHED.SI_POV_DAY1 ?? '',
      delayMs: 2_000,
      status: 200,
    });
    const leaving = createCaller();
    const left = ask('SI_POV_DAY1', leaving.call);
    const stayed = ask('SI_POV_DAY1');
    await vi.advanceTimersByTimeAsync(500);
    const reason = new Error('The client went away.');
    leaving.cancel(reason);
    await vi.advanceTimersByTimeAsync(0);
    expect(left.error).toBe(reason);
    expect(api.signals[0]?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1_500);
    expect(outline(stayed.value)).toEqual([['SI_POV_DAY1', 'named']]);
    expect(api.asked).toHaveLength(1);
  });

  it('gives up a request that nobody waits for, and the next caller starts a new one', async () => {
    api.special.set('SI_POV_DAY1', 'hang');
    const leaving = createCaller();
    ask('SI_POV_DAY1', leaving.call);
    await vi.advanceTimersByTimeAsync(500);
    leaving.cancel('gone');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.signals[0]?.aborted).toBe(true);

    api.special.clear();
    expect(outline(await define('SI_POV_DAY1'))).toEqual([['SI_POV_DAY1', 'named']]);
  });

  it('serves the other caller when one runs out of time', async () => {
    api.special.set('SI_POV_DAY1', {
      body: PUBLISHED.SI_POV_DAY1 ?? '',
      delayMs: 2_000,
      status: 200,
    });
    const hurried = ask('SI_POV_DAY1', createCaller(1_000).call);
    const patient = ask('SI_POV_DAY1');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(hurried.afterMs).toBe(1_000);
    expect(outline(hurried.value)).toEqual([['SI_POV_DAY1', 'unavailable']]);
    expect(outline(patient.value)).toEqual([['SI_POV_DAY1', 'named']]);
  });

  it('gives a failure to both callers of one series', async () => {
    api.special.set('SI_POV_DAY1', { status: 503 });
    const both = [ask('SI_POV_DAY1'), ask('SI_POV_DAY1')];
    await vi.advanceTimersByTimeAsync(5_000);
    for (const one of both) expect(outline(one.value)).toEqual([['SI_POV_DAY1', 'unavailable']]);
    expect(api.asked).toHaveLength(3);
  });

  it('does not hold up a caller for another series behind a slow one', async () => {
    api.special.set('SI_POV_DAY1', 'hang');
    const slow = ask('SI_POV_DAY1');
    const quick = ask('SI_POV_EMP1');
    await vi.advanceTimersByTimeAsync(10);
    expect(outline(quick.value)).toEqual([['SI_POV_EMP1', 'named']]);
    expect(slow.afterMs).toBeUndefined();
  });

  it('never turns a cancellation into an unavailable definition', async () => {
    const leaving = createCaller();
    leaving.cancel('gone before the start');
    const { error, value } = await finish(
      client.getDefinitions(seriesOf('SI_POV_DAY1'), leaving.call),
    );
    expect(value).toBeUndefined();
    expect(error).toBe('gone before the start');
    expect(api.asked).toEqual([]);
  });
});

describe('the client of the process', () => {
  it('is the one made at the start, and none before', () => {
    expect(() => getMetadataClient()).toThrow('before initMetadataClient()');
    const made = initMetadataClient({ baseUrl: BASE_URL, upstream });
    expect(getMetadataClient()).toBe(made);
  });
});
