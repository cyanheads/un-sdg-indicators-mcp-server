/**
 * @fileoverview Tests for `sdg_describe_indicator`: the source's own definition and what the published
 * rows cover, on both surfaces, and what is said when either host does not answer. The network is faked
 * at `fetch`.
 * @module tests/mcp-server/tools/definitions/describe-indicator.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOURCE_AREAS } from '@/data/m49.generated.js';
import { describeIndicatorTool } from '@/mcp-server/tools/definitions/describe-indicator.tool.js';
import type { Reply } from '../../../helpers/fake-host.js';
import { type FakeSources, readLines } from '../../../helpers/fake-sources.js';
import { readFixture } from '../../../helpers/fixtures.js';
import { listMoreSeries, listRangesAndScores } from '../../../helpers/listed-series.js';
import { missingFrom, readMarkdown, tablesOf } from '../../../helpers/surfaces.js';
import {
  answerOf,
  type CallOptions,
  linesOf,
  refusalOf,
  renewTools,
  shareTools,
  useFakeTime,
  writeFigure,
} from '../../../helpers/tool-services.js';

const SECOND = 1_000;

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = { ms: 4 * SECOND };

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };

/** The excerpts share a few rows. */
const PUBLISHED = [
  ...new Set([
    ...readLines('tools/figures.csv', 'tools/ranking.csv'),
    ...linesOf('kenya.csv', 'SH_DYN_MORT', 'SP_TRN_PUBL'),
    ...linesOf('world.csv', 'VC_DTH_TOTPT'),
    ...linesOf('eleven-series.csv', 'PD_AGR_LSFP'),
  ]),
];

const DISASTERS = [
  'VC_DSR_AFFCT',
  'VC_DSR_DAFF',
  'VC_DSR_IJILN',
  'VC_DSR_MISS',
  'VC_DSR_MMHN',
  'VC_DSR_MORT',
  'VC_DSR_MTMP',
  'VC_DSR_PDAN',
  'VC_DSR_PDLN',
  'VC_DSR_PDYN',
];

const REPORTS: FakeSources['reports'] = {
  AG_LND_SUST: readFixture('describe/report-agricultural-area.xml'),
  EN_LND_SLUM: readFixture('definitions/report-slums.xml'),
  EN_LND_SLUMN: readFixture('definitions/report-slums.xml'),
  ER_MRN_MARIN: readFixture('catalogue/report-marine.xml'),
  ER_UNCLOS_IMPLE26: readFixture('catalogue/report-unclos.xml'),
  IT_USE_II99: readFixture('definitions/report-internet.xml'),
  SG_DMK_JDC: readFixture('definitions/report-judiciary.xml'),
  SH_H2O_SAFE: readFixture('describe/report-safe-water.xml'),
  SH_HLF_EMED: readFixture('describe/report-medicines-coverage.xml'),
  SI_POV_DAY1: readFixture('definitions/report-poverty.xml'),
  SI_POV_EMP1: readFixture('definitions/report-working-poverty.xml'),
  SL_TLF_UEM: readFixture('definitions/report-unemployment.xml'),
  SL_TLF_UEMDIS: readFixture('definitions/report-unemployment.xml'),
  ...Object.fromEntries(
    DISASTERS.map((code) => [code, readFixture('definitions/report-disasters.xml')]),
  ),
};

function prepare(sources: FakeSources): void {
  listMoreSeries(sources);
  sources.reports = REPORTS;
}

useFakeTime();

type Input = Parameters<typeof answerOf<typeof describeIndicatorTool>>[1];
type Answer = Awaited<ReturnType<typeof answerOf<typeof describeIndicatorTool>>>;

/** Every answer has to hold the same on both surfaces, so each is checked as it comes in. */
async function describeId(input: Input, options?: CallOptions): Promise<Answer> {
  const answer = await answerOf(describeIndicatorTool, input, options);
  const { definitions, series } = answer.data;
  const { flags, rest, sections } = readBack(answer.text);
  expect(sections).toEqual(definitions.flatMap((definition) => definition.sections));
  expect(flags.reports).toEqual(definitions.flatMap(({ names_series }) => names_series ?? []));
  const places = series.flatMap(({ areas = [], breakdowns }) => [
    { breakdowns, has_data: undefined },
    ...areas,
  ]);
  expect(flags.totals).toEqual(
    places.flatMap(({ breakdowns }) =>
      breakdowns.map(({ dimension, has_total }) => [dimension, has_total]),
    ),
  );
  expect(flags.places).toEqual(places.flatMap(({ has_data }) => has_data ?? []));
  // The flags and the texts of the sections are compared above.
  const lost = missingFrom(rest, answer.data).filter(
    (path) => !/ = (?:true|false)$|^definitions\.\d+\.sections\.\d+\.text = /.test(path),
  );
  expect(lost).toEqual([]);
  return answer;
}

/** What the markdown says in words or in a fence, where the structured answer has a flag or a text. */
function readBack(text: string) {
  const fenced =
    /^\*\*(\w+)\*\* · source text · pictures left out: (\d+)\n\n(`{3,})markdown\n([\s\S]*?)\n\3$/gm;
  const rest = text.replace(fenced, '**$1** · pictures left out: $2');
  return {
    flags: {
      places: Array.from(rest.matchAll(/^- .* · (has|no) data\b/gm), ([, has]) => has === 'has'),
      reports: Array.from(
        rest.matchAll(/ · names these series: (yes|no)\b/g),
        ([, named]) => named === 'yes',
      ),
      totals: Array.from(
        rest.matchAll(/^ *- By (\w+) \([^)]*?\b(with a|no) total\b/gm),
        ([, dimension, total]) => [dimension, total === 'with a'],
      ),
    },
    rest,
    sections: Array.from(text.matchAll(fenced), ([, name, images, , body]) => ({
      images_omitted: Number(images),
      name,
      text: body,
    })),
  };
}

const refuse = (input: Input, options?: CallOptions) =>
  refusalOf(describeIndicatorTool, input, options);

/** The one series of an answer. */
function onlySeries({ data }: Answer) {
  const [series, ...others] = data.series;
  if (!series || others.length > 0) throw new Error('The answer does not have one series.');
  return series;
}

/** The one report of an answer. */
function onlyDefinition({ data }: Answer) {
  const [definition, ...others] = data.definitions;
  if (!definition || others.length > 0) throw new Error('The answer does not have one report.');
  return definition;
}

const codesOf = ({ data }: Answer) => data.series.map(({ code }) => code);

/** The notice as its reader sees it. */
const noticeOf = ({ notice }: Answer) => readMarkdown(notice);

/** Requests about single series, in order. Those for the catalogue are left out. */
const requestsOf = (sources: FakeSources) =>
  sources.news().filter((label) => /^(?:coverage|data) \.\.\w|^report (?!ER_UNCLOS)/.test(label));

/** For a source that fails while the catalogue is already there. */
async function loadCatalogue(sources: FakeSources): Promise<void> {
  await describeId({ id: '6.1.1', offset: 9 });
  sources.news();
}

/** The text between the tags of a section, in order, as the report has it. */
function piecesOf(report: string, attribute: string): readonly string[] {
  const [, html = ''] =
    new RegExp(`id="${attribute}"><com:Text[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]>`).exec(report) ??
    [];
  return html
    .split(/<[^>]+>/)
    .map((piece) =>
      piece
        .replace(/&#x([\da-f]+);/gi, (_, code: string) =>
          String.fromCodePoint(Number.parseInt(code, 16)),
        )
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((piece) => piece !== '');
}

/** Pieces that the text does not have, or has in another order. */
function lostFrom(markdown: string, pieces: readonly string[]): readonly string[] {
  const text = readMarkdown(markdown).replace(/\s+/g, ' ');
  let from = 0;
  return pieces.filter((piece) => {
    const at = text.indexOf(piece, from);
    if (at === -1) return true;
    from = at + piece.length;
    return false;
  });
}

describe('an indicator', () => {
  const hosts = shareTools(PUBLISHED);
  beforeAll(() => prepare(hosts.sources));

  it('has its place in the framework, its series and the official definition', async () => {
    const { data, text } = await describeId({ id: '2.4.1' });
    expect(data).toMatchObject({
      also_listed_as: [],
      goal: 2,
      goal_title:
        'End hunger, achieve food security and improved nutrition and promote sustainable agriculture',
      indicator: '2.4.1',
      metadata_urls: [
        'https://unstats.un.org/sdgs/metadata/files/Metadata-02-04-01.pdf',
        'https://unstats.un.org/sdgs/metadata/files/Metadata-02-04-01proxy.pdf',
      ],
      resolved_areas: [],
      target: '2.4',
      title: 'Proportion of agricultural area under productive and sustainable agriculture',
      total_series: 7,
      unpublished_series: [],
      unresolved_areas: [],
    });
    expect(data.target_title).toMatch(/^By 2030, ensure sustainable food production systems /);
    expect(data).not.toHaveProperty('next_offset');
    expect(data.series.map(({ code }) => code).toSorted()).toEqual([
      'AG_LND_FERTMG',
      'AG_LND_FOVH',
      'AG_LND_NFI',
      'AG_LND_PSTCDSMG',
      'AG_LND_SDGRD',
      'AG_LND_SUST',
      'AG_LND_SUST_PRXTS',
    ]);
    expect(readMarkdown(text)).toContain(
      '## 2.4.1 Proportion of agricultural area under productive and sustainable agriculture',
    );
  });

  it('has the whole text of its definition and limitations', async () => {
    const report = REPORTS.AG_LND_SUST ?? '';
    const answer = await describeId({ id: '2.4.1' });
    const [definition] = answer.data.definitions;
    expect(definition).toMatchObject({
      custodian_agencies: 'Food and Agriculture Organization of the United Nations (FAO)',
      names_series: true,
      other_sections: [{ name: 'unit' }],
      status: 'ok',
      updated: '2024-07-29',
    });
    // The report lists twelve series, six of them besides the ones in this catalogue.
    expect(definition?.report_series).toHaveLength(12);
    expect(definition?.report_series[0]).toBe(
      'AG_LND_SUST - Proportion of agricultural area under productive and sustainable agriculture [2.4.1]',
    );
    expect(definition?.applies_to).toHaveLength(6);
    expect(definition?.applies_to).not.toContain('AG_LND_SUST_PRXTS');

    const [first, second] = definition?.sections ?? [];
    expect([first?.name, second?.name]).toEqual(['definition', 'limitations']);
    // Marks of the footnote and its way back are written differently, the numbers of the table stand alone.
    const isWord = (piece: string) => !/^(?:\[?\d+\]?|\u{2191})$/u.test(piece);
    const meant = piecesOf(report, 'STAT_CONC_DEF').filter(isWord);
    expect(meant.length).toBeGreaterThan(40);
    expect(lostFrom(first?.text ?? '', meant)).toEqual([]);
    expect(lostFrom(second?.text ?? '', piecesOf(report, 'REC_USE_LIM'))).toEqual([]);

    const [themes = []] = tablesOf(first?.text ?? '');
    expect(themes).toHaveLength(11);
    expect(Object.values(themes[10] ?? {})).toEqual([
      '11',
      'Land tenure',
      'Secure tenure rights to land',
    ]);
    expect(first?.text).toMatch(/hobby farms\[\^1\]/);
    expect(first?.text).toContain('will define hobby farms as per their national criteria');
    expect(second?.text).toMatch(/\[50 X 2030\]\(<?http:\/\/www\.data4sdgs\.org\/50by2030>?\)/);
  });

  it('is credited to the statistics division, the custodians and the sources of the figures', async () => {
    const { data } = await describeId({ id: 'SI_POV_DAY1' });
    expect(data.citation).toContain('UNdata (https://data.un.org)');
    expect(data.citation).toContain(
      'Proportion of population below international poverty line (SI_POV_DAY1)',
    );
    expect(data.citation).toMatch(
      /Definitions: .*United Nations Statistics Division, with World Bank \(WB\)\.$/,
    );
    const water = await describeId({ id: 'SP_ACS_BSRVH2O' });
    expect(water.data.citation).toContain(
      'Sources: WHO/UNICEF Joint Monitoring Programme for Water Supply, Sanitation and Hygiene (2025).',
    );
    // No report came back for it, so no definition is credited.
    expect(water.data.citation).not.toContain('Definitions');
  });

  it('with series that are defined apart has a report for each (1.1.1)', async () => {
    const answer = await describeId({ id: '1.1.1' });
    expect(answer.data.definitions).toMatchObject([
      {
        applies_to: ['SI_POV_DAY1'],
        custodian_agencies: 'World Bank (WB)',
        names_series: true,
        report_series: [
          'SI_POV_DAY1 - Proportion of population below international poverty line [1.1.1]',
        ],
        updated: '2025-08-14',
      },
      {
        applies_to: ['SI_POV_EMP1'],
        custodian_agencies: 'International Labour Organization (ILO)',
        names_series: true,
        updated: '2026-03-27',
      },
    ]);
    expect(noticeOf(answer)).toMatch(/2 different reports.*applies_to/);
    expect(answer.data.citation).toContain(
      'World Bank (WB); International Labour Organization (ILO)',
    );
  });

  it('listed under several numbers is the one that was asked for', async () => {
    const { data } = await describeId({ id: '13.1.1', limit: 1 });
    expect(data).toMatchObject({ goal: 13, indicator: '13.1.1', target: '13.1', total_series: 10 });
    expect(data.also_listed_as).toEqual(['1.5.1', '11.5.1']);
    // A series names no number, so it is described under its first.
    const one = await describeId({ id: 'VC_DSR_MISS' });
    expect(one.data).toMatchObject({ goal: 1, indicator: '1.5.1', total_series: 1 });
    expect(one.data.also_listed_as).toEqual(['11.5.1', '13.1.1']);
  });

  it('names the series that nobody has figures for apart from the others', async () => {
    const { data, text } = await describeId({ id: '16.7.1' });
    expect(codesOf({ data, notice: '', text }).toSorted()).toEqual([
      'SG_DMK_JDC',
      'SG_DMK_PARLYTHN_LC',
    ]);
    expect(data.unpublished_series).toEqual([
      {
        code: 'SG_DMK_PARLYP_LC',
        source_note: 'Metadata was updated. New series code used: SG_DMK_PARLYTHP_LC',
        state: 'retired',
        title: 'Proportion of youth in parliament (age 45 or below), Lower Chamber or Unicameral',
      },
    ]);
  });
});

describe('the id', () => {
  const hosts = shareTools(PUBLISHED);
  beforeAll(() => prepare(hosts.sources));

  it('of a series describes that series alone, in whatever case', async () => {
    const answer = await describeId({ id: 'it_use_ii99' });
    expect(answer.data).toMatchObject({ indicator: '17.8.1', total_series: 1 });
    expect(onlySeries(answer)).toMatchObject({
      code: 'IT_USE_II99',
      title: 'Proportion of individuals using the Internet',
    });
    // The report has "IT_USE_ii99", and a footnote on it.
    expect(onlyDefinition(answer)).toMatchObject({
      applies_to: ['IT_USE_II99'],
      names_series: true,
      report_series: ['IT_USE_ii99 - Proportion of individuals using the Internet [17.8.1]'],
    });
    expect(answer.notice).not.toContain('different measure');
  });

  it.each([
    [' 17.8.1\n', '17.8.1'],
    ['Indicator 17.8.1', '17.8.1'],
    ['indicator\u{A0}17.8.1', '17.8.1'],
    ['\tIT_USE_II99 ', 'IT_USE_II99'],
  ])('sent as "%s" is %s', async (id, plain) => {
    expect((await describeId({ id })).data).toEqual((await describeId({ id: plain })).data);
  });

  it('with a letter may have it in either case', async () => {
    expect((await describeId({ id: '3.B.3' })).data.indicator).toBe('3.b.3');
  });

  it.each([
    ['(17.8.1)', '17.8.1'],
    ['17.8.1.', '17.8.1'],
    ['\u{201C}17.8.1\u{201D}', '17.8.1'],
    ['SDG 17.8.1', '17.8.1'],
    ['"IT_USE_II99"', 'IT_USE_II99'],
    ['IT_USE_II99:', 'IT_USE_II99'],
  ])('pasted as "%s" is found, or refused with %s as the closest', async (id, plain) => {
    const result = await describeId({ id }).then(
      ({ data }) => data.series.map(({ code }) => code).join(),
      async () => (await refuse({ id })).message,
    );
    const { data } = await describeId({ id: plain });
    const [code = ''] = data.series.map((series) => series.code);
    const closest = `Close to it: ${plain} (`;
    expect(result === code || result.includes(closest), result).toBe(true);
  });

  it.each([
    ['SH_H2O_SAF', /SH_H2O_SAFE \(Proportion of population using safely managed drinking/],
    ['6.1.9', /6\.1\.1 \(Proportion of population using safely managed drinking/],
    ['malaria', /3\.3\.3 \(Malaria incidence per 1,000 population\)/],
  ])('"%s" is refused with close matches', async (id, match) => {
    const refusal = await refuse({ id });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      reason: 'unknown_id',
      recovery:
        'Call sdg_search_indicators with plain words to find the right indicator number or series code.',
    });
    expect(refusal.message).toContain(`"${id}"`);
    expect(refusal.message).toMatch(match);
    expect(refusal.text).toMatch(match);
    expect(refusal.text).toContain(refusal.recovery);
  });

  it('that is a target is refused with its indicators', async () => {
    const { message, reason } = await refuse({ id: 'SDG 6.1' });
    expect([reason, message]).toEqual([
      'unknown_id',
      '"SDG 6.1" is a target, and its indicator is 6.1.1.',
    ]);
  });

  it('is never answered with more than five of them', async () => {
    // Goal 3 has 28 indicators.
    const { message } = await refuse({ id: '3.1.9' });
    expect(message.match(/\b3\.\w+\.\d+ \(/g)).toHaveLength(5);
  });

  it.each(['zxqv', '99.9.9', '__proto__'])('"%s" is refused without a guess', async (id) => {
    const refusal = await refuse({ id });
    expect(refusal.reason).toBe('unknown_id');
    expect(refusal.message).toContain(`"${id}"`);
    expect(refusal.message).not.toContain('Close to it');
  });

  it.each(['', '  \n'])('left blank ("%s") is refused as blank', async (id) => {
    const refusal = await refuse({ id });
    expect(refusal).toMatchObject({ code: JsonRpcErrorCode.NotFound, reason: 'unknown_id' });
    expect(refusal.message).toContain('blank');
  });
});

describe('the sections', () => {
  const hosts = shareTools(PUBLISHED);
  beforeAll(() => prepare(hosts.sources));

  it('that are asked for come whole, and the others with their length', async () => {
    const answer = await describeId({ id: 'IT_USE_II99', sections: ['data_providers', 'unit'] });
    expect(onlyDefinition(answer)).toMatchObject({
      // The report also has 468 characters of limitations.
      other_sections: [{ characters: 468, name: 'limitations' }],
      sections: [
        {
          images_omitted: 0,
          name: 'data_providers',
          text: '## 3.e. Data providers\n\nNational Statistical Office (NSO).',
        },
        { images_omitted: 0, name: 'unit', text: 'Percent (%)' },
      ],
    });
    expect(answer.notice).toBe('');
  });

  it('are named only, for an empty list', async () => {
    const answer = await describeId({ id: 'IT_USE_II99', sections: [] });
    const { other_sections, sections } = onlyDefinition(answer);
    expect(sections).toEqual([]);
    expect(other_sections).toEqual([
      { characters: 468, name: 'limitations' },
      { characters: 58, name: 'data_providers' },
      { characters: 11, name: 'unit' },
    ]);
    expect(answer.notice).toBe('');
  });

  it('tell the data sources from the organisations that provide them (6.1.1)', async () => {
    const answer = await describeId({ id: 'SH_H2O_SAFE', sections: ['data_sources'] });
    const { other_sections, sections } = onlyDefinition(answer);
    expect(sections).toMatchObject([{ images_omitted: 0, name: 'data_sources' }]);
    expect(sections[0]?.text).toHaveLength(3_992);
    expect(sections[0]?.text).toMatch(/^Data sources included in .*\n\n- Censuses, which /);
    expect(other_sections.map(({ name }) => name)).toEqual(['release_calendar', 'data_providers']);
    expect(answer.notice).toBe('');

    const providers = await describeId({ id: 'SH_H2O_SAFE', sections: ['data_providers'] });
    expect(onlyDefinition(providers).sections.map(({ text }) => text)).toEqual([
      `## 3.e. Data providers

National statistics offices; ministries of water, health, and environment; regulators of drinking water service providers.

## 3.f. Data compilers

WHO/UNICEF Joint Monitoring Programme for Water Supply, Sanitation and Hygiene (JMP)

## 3.g. Institutional mandate

The WHO/UNICEF Joint Monitoring Programme (JMP) was established in 1990 to monitor global progress on drinking water, sanitation and hygiene (see <https://washdata.org/>).`,
    ]);
  });

  it('have the length that they are named with, headings included', async () => {
    const named = onlyDefinition(await describeId({ id: 'SH_H2O_SAFE', sections: [] }));
    const names = named.other_sections.map(({ name }) => name);
    const whole = onlyDefinition(await describeId({ id: 'SH_H2O_SAFE', sections: names }));
    expect(names).toEqual(['data_sources', 'release_calendar', 'data_providers']);
    expect(whole.other_sections).toEqual([]);
    expect(whole.sections.map(({ name, text }) => ({ characters: text.length, name }))).toEqual(
      named.other_sections,
    );
  });

  it('that join several parts are blank only when all of the parts are', async () => {
    // The report has the data providers, and neither compilers nor a mandate.
    const answer = await describeId({
      id: 'IT_USE_II99',
      sections: ['data_providers', 'release_calendar', 'quality'],
    });
    expect(onlyDefinition(answer).sections.map(({ name }) => name)).toEqual(['data_providers']);
    expect(noticeOf(answer)).toMatch(/IT_USE_II99 has no text for release_calendar and quality\./);
  });

  it('that the report leaves blank are named', async () => {
    const answer = await describeId({ id: 'IT_USE_II99', sections: ['quality', 'unit', 'method'] });
    expect(onlyDefinition(answer).sections.map(({ name }) => name)).toEqual(['unit']);
    expect(noticeOf(answer)).toMatch(/IT_USE_II99 has no text for quality and method\./);
  });

  it('refuse a name that is not one of them', async () => {
    const refusal = await refuse({ id: '6.1.1', sections: ['summary' as 'unit'] });
    expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(refusal.message).toContain('sections');
    expect(refusal.message).toContain('limitations');
  });

  it('have a line in place of a picture, which is counted', async () => {
    const answer = await describeId({ id: 'SH_HLF_EMED', sections: ['coverage'] });
    const [coverage] = onlyDefinition(answer).sections;
    expect(coverage?.images_omitted).toBe(1);
    expect(coverage?.text).toMatch(
      /Number of HAI\/WHO surveys across regions\s+\\?\[image in the source; see the PDF\\?\]\s+Overall 21 SARA surveys/,
    );
    expect(answer.text).not.toContain('data:image');
    expect(noticeOf(answer)).toMatch(/1 picture .*PDF in metadata_urls/);
    expect(answer.data.metadata_urls).toEqual([
      'https://unstats.un.org/sdgs/metadata/files/Metadata-03-0b-03.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-03-0b-03_NEW.pdf',
    ]);
  });

  it('do not count a picture of a section that was not asked for', async () => {
    const answer = await describeId({ id: 'SH_HLF_EMED', sections: [] });
    expect(onlyDefinition(answer).other_sections.map(({ name }) => name)).toEqual(['coverage']);
    expect(answer.notice).not.toContain('picture');
  });
});

describe('a report', () => {
  const hosts = renewTools(PUBLISHED);
  beforeEach(() => prepare(hosts.sources));

  it('about another series is not taken for the definition', async () => {
    const answer = await describeId({ id: 'ER_MRN_MARIN' });
    expect(onlyDefinition(answer)).toMatchObject({
      applies_to: ['ER_MRN_MARIN'],
      names_series: false,
      report_series: [
        'ER_MRN_MPA - Average proportion of Marine Key Biodiversity Areas (KBAs) covered by protected areas [14.5.1]',
      ],
      status: 'ok',
    });
    expect(noticeOf(answer)).toMatch(
      /answers for ER_MRN_MARIN with a report on other series.*may define a different measure/,
    );
    expect(answer.text).toContain('may define a different measure');
  });

  it('without a list of series leaves open what it is about', async () => {
    const answer = await describeId({ id: 'EN_LND_SLUMN' });
    expect(onlyDefinition(answer)).toMatchObject({
      applies_to: ['EN_LND_SLUMN'],
      custodian_agencies: 'United Nations Human Settlements Programme (UN-Habitat)',
      names_series: false,
      report_series: [],
    });
    expect(noticeOf(answer)).toMatch(/for EN_LND_SLUMN does not say which series it covers/);
    expect(answer.text).toContain('Series the report says it covers: none listed');
    expect(answer.notice).not.toContain('report on other series');
  });

  it('that lists titles alone is matched by the title', async () => {
    const answer = await describeId({ id: 'SG_DMK_JDC' });
    const { names_series, report_series } = onlyDefinition(answer);
    expect(names_series).toBe(true);
    expect(report_series).toHaveLength(4);
    expect(answer.notice).not.toContain('which series it covers');
  });

  it('that does not come back is said to be missing, beside the ones that do', async () => {
    const answer = await describeId({ id: '2.4.1' });
    expect(answer.data.definitions.map(({ status }) => status)).toEqual(['ok', 'unavailable']);
    expect(answer.data.definitions[1]).toEqual({
      applies_to: ['AG_LND_SUST_PRXTS'],
      other_sections: [],
      report_series: [],
      sections: [],
      status: 'unavailable',
    });
    expect(noticeOf(answer)).toMatch(
      /No definition report came back for AG_LND_SUST_PRXTS: the source has none, or did not answer\..*PDF in metadata_urls/,
    );
    expect(answer.notice).not.toContain('different reports');
  });

  it('is given to every series it names, also to one whose own request failed', async () => {
    hosts.sources.disturb = (label) => (label === 'report SL_TLF_UEM' ? DOWN : undefined);
    const answer = await describeId({ id: '8.5.2' }, RETRIES);
    expect(codesOf(answer)).toEqual(['SL_TLF_UEM', 'SL_TLF_UEMDIS']);
    expect(onlyDefinition(answer)).toMatchObject({
      applies_to: ['SL_TLF_UEM', 'SL_TLF_UEMDIS'],
      status: 'ok',
    });
  });

  it('with backticks and headings in its text stays inside its fence', async () => {
    const lines = '<p>```</p><p>## 9.9.9 Not a heading</p><p>````</p>';
    hosts.sources.reports = {
      IT_USE_II99: (REPORTS.IT_USE_II99 ?? '').replace(
        '<p>National Statistical Office (NSO).</p>',
        () => lines,
      ),
    };
    const answer = await describeId({ id: 'IT_USE_II99', sections: ['data_providers'] });
    const [section] = onlyDefinition(answer).sections;
    expect(section?.text).toMatch(/^## 3\.e\. Data providers\n\n/);
    expect(readMarkdown(section?.text ?? '')).toContain('## 9.9.9 Not a heading');
    expect(readBack(answer.text).rest).not.toContain('9.9.9');
  });
});

describe('what a series covers', () => {
  const hosts = shareTools(PUBLISHED);
  beforeAll(() => prepare(hosts.sources));

  it('is told of the figure without a breakdown, bounds included', async () => {
    // 75 rows for 15 countries, World and Sub-Saharan Africa. Only those two have a figure for 2025.
    const answer = await describeId({ id: 'SN_ITK_DEFC' });
    expect(onlySeries(answer)).toEqual({
      breakdowns: [],
      code: 'SN_ITK_DEFC',
      coverage: 'ok',
      observations: 75,
      overall: {
        breakdown_used: {},
        countries: 15,
        first_year: 2001,
        last_year: 2025,
        no_total_for: [],
        other_places: 2,
      },
      places_listed: 17,
      sources: ['Food and Agriculture Organization of the United Nations (FAO)'],
      state: 'published',
      title: 'Prevalence of undernourishment',
      unit: 'Percent',
      updated: '2026-07-30',
    });
    const text = readMarkdown(answer.text);
    for (const line of [
      'State: published · coverage: ok · unit: Percent · updated: 2026-07-30',
      '- Overall figure: published for 15 countries and 2 other places · 2001 to 2025',
      '- Rows, placeholders included: 75',
      '- Places with a row, placeholders included: 17',
      'Sources of 2025:\n- Food and Agriculture Organization of the United Nations (FAO)',
    ]) {
      expect(text).toContain(line);
    }
  });

  it('names the one category there is where nothing has a total', async () => {
    // 17 rows, all of them under 5 years old: the total and both sexes for Kenya, the total for Nauru.
    const answer = await describeId({ id: 'SH_DYN_MORT' });
    expect(onlySeries(answer)).toMatchObject({
      breakdowns: [
        {
          categories: ['Female', 'Male'],
          categories_total: 2,
          dimension: 'sex',
          has_total: true,
        },
        {
          categories: ['under 5 years old'],
          categories_total: 1,
          dimension: 'age',
          has_total: false,
        },
      ],
      observations: 17,
      overall: {
        breakdown_used: { age: 'under 5 years old' },
        countries: 2,
        first_year: 2015,
        last_year: 2024,
        no_total_for: [],
        other_places: 0,
      },
      places_listed: 2,
      unit: 'Per 1,000 live births',
    });
    expect(answer.text).toContain('Overall figure (age: under 5 years old): published for');
  });

  it('counts nobody where no figure stands at all the totals', async () => {
    // World by sex, by age, by both or by cause, never all together.
    const answer = await describeId({ id: 'VC_DTH_TOTPT' });
    const series = onlySeries(answer);
    expect(series.overall).toEqual({
      breakdown_used: {},
      countries: 0,
      no_total_for: [],
      other_places: 0,
    });
    expect(series).toMatchObject({ observations: 19, places_listed: 1, sources: [] });
    expect(series).not.toHaveProperty('unit');
    expect(series.breakdowns.map(({ dimension, has_total }) => [dimension, has_total])).toEqual([
      ['sex', true],
      ['age', true],
      ['category', true],
    ]);
    expect(answer.text).toContain('published for 0 countries and 0 other places');
    expect(answer.text).toContain('other combinations of categories may have figures');
  });

  it('does not claim other categories where every row is a placeholder', async () => {
    // Austria: three rows for 2001, in total and by sex, each "A figure was not provided".
    const answer = await describeId({ id: 'PD_AGR_LSFP' });
    const series = onlySeries(answer);
    expect(series.overall).toMatchObject({ countries: 0, other_places: 0 });
    expect(series.overall).not.toHaveProperty('last_year');
    expect(series).toMatchObject({ observations: 3, places_listed: 1, sources: [] });
    expect(answer.text).not.toContain('only other combinations of categories have figures');
  });

  it('lists no names of cities for the whole series, only that there are some', async () => {
    // Mexico, World and Sub-Saharan Africa have a total. Kenya, Nauru, Afghanistan and Uganda do not.
    const answer = await describeId({ id: 'SP_TRN_PUBL' });
    const series = onlySeries(answer);
    expect(series.breakdowns).toEqual([{ categories: [], dimension: 'place', has_total: true }]);
    expect(series).toMatchObject({
      observations: 19,
      overall: { breakdown_used: {}, countries: 1, last_year: 2020, other_places: 2 },
      places_listed: 7,
    });
    expect(readMarkdown(answer.text)).toContain('sdg_query_data with breakdown ["place"]');
    for (const city of ['Nairobi', 'Yaren', 'Kampala']) expect(answer.text).not.toContain(city);
  });

  it('spells out a multiplier and gives the base period', async () => {
    const answer = await describeId({ id: 'DC_TOF_WASHL' });
    expect(onlySeries(answer)).toMatchObject({
      base_period: '2024',
      sources: ['The Organisation for Economic Co-operation and Development (OECD).'],
      unit: 'million constant USD',
      updated: '2026-05-07',
    });
    expect(answer.text).toContain('unit: million constant USD · base period: 2024');
  });

  it('names the places counted, countries first, when asked to', async () => {
    const answer = await describeId({ id: 'SN_ITK_DEFC', include: ['area_list'] });
    const { area_list = [], overall } = onlySeries(answer);
    expect(area_list.map(({ m49 }) => m49)).toEqual([
      ...['8', '12', '76', '152', '156', '408', '258', '404', '450', '484', '496', '566', '800'],
      ...['834', '894'],
      ...['202', '1'],
    ]);
    expect(area_list).toHaveLength((overall?.countries ?? 0) + (overall?.other_places ?? 0));
    expect(area_list[7]).toEqual({
      iso2: 'KE',
      iso3: 'KEN',
      kind: 'country',
      m49: '404',
      name: 'Kenya',
    });
    expect(answer.text).toContain('Places counted above (17): ');
    expect(onlySeries(await describeId({ id: 'SN_ITK_DEFC' }))).not.toHaveProperty('area_list');
  });

  it('has an empty list of places where nobody is counted', async () => {
    const answer = await describeId({ id: 'VC_DTH_TOTPT', include: ['area_list'] });
    expect(onlySeries(answer).area_list).toEqual([]);
    expect(answer.text).toContain('Places counted above (0): none');
  });

  it('refuses an include that is not one of the two', async () => {
    const refusal = await refuse({ id: '6.1.1', include: ['everything' as 'area_list'] });
    expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(refusal.message).toContain('all_categories');
  });
});

describe('what a series covers, over other rows', () => {
  const hosts = renewTools(PUBLISHED);
  beforeEach(() => prepare(hosts.sources));

  const SERIES = 'SG_XPD_ESSRV';

  /** One row per activity, for codes that the list has no label for. */
  const rowsPerActivity = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      writeFigure({ area: '404', dims: { ACTIVITY: `X${index + 1}` }, series: SERIES }),
    ).reverse();

  it('lists the first 25 of more categories, or all of them when asked to', async () => {
    hosts.sources.rows = rowsPerActivity(30);
    const first = await describeId({ areas: ['Kenya'], id: SERIES });
    const [split] = onlySeries(first).breakdowns;
    expect(split).toMatchObject({
      categories_total: 30,
      dimension: 'activity',
      has_total: false,
    });
    expect(split?.categories).toEqual(Array.from({ length: 25 }, (_, index) => `X${index + 1}`));
    expect(onlySeries(first).areas?.[0]?.breakdowns).toEqual([split]);
    expect(first.text).toContain('30 categories, no total, first 25 shown');

    const all = await describeId({ areas: ['Kenya'], id: SERIES, include: ['all_categories'] });
    const [whole] = onlySeries(all).breakdowns;
    expect(whole?.categories).toHaveLength(30);
    expect(whole?.categories.at(-1)).toBe('X30');
    expect(onlySeries(all).areas?.[0]?.breakdowns).toEqual([whole]);
    expect(all.text).not.toContain('shown');
  });

  it('does not speak of a cut at exactly 25', async () => {
    hosts.sources.rows = rowsPerActivity(25);
    const answer = await describeId({ id: SERIES });
    expect(onlySeries(answer).breakdowns[0]).toMatchObject({ categories_total: 25 });
    expect(onlySeries(answer).breakdowns[0]?.categories).toHaveLength(25);
    expect(answer.text).not.toContain('shown');
  });

  it('takes both includes in one call', async () => {
    hosts.sources.rows = rowsPerActivity(26);
    const answer = await describeId({ id: SERIES, include: ['all_categories', 'area_list'] });
    const series = onlySeries(answer);
    expect(series.breakdowns[0]?.categories).toHaveLength(26);
    expect(series.area_list?.map(({ name }) => name)).toEqual(['Kenya']);
    expect(series.overall).toMatchObject({ countries: 1, no_total_for: ['activity'] });
    expect(answer.text).toContain('No overall figure, only one per category of activity');
  });

  it('never takes cities for a national figure, not even a single one', async () => {
    // Yaren is the only place that Nauru publishes.
    hosts.sources.rows = PUBLISHED.filter((line) => line.includes(',SP_TRN_PUBL,520,'));
    const answer = await describeId({ areas: ['520'], id: 'SP_TRN_PUBL' });
    const series = onlySeries(answer);
    expect(series.overall).toMatchObject({ breakdown_used: {}, no_total_for: ['place'] });
    expect(series.breakdowns).toEqual([{ categories: [], dimension: 'place', has_total: false }]);
    expect(series.areas?.[0]).toMatchObject({
      breakdowns: [{ categories: ['Yaren'], dimension: 'place', has_total: false }],
      first_year: 2020,
      last_year: 2025,
    });
    expect(answer.text).toContain('No overall figure, only one per category of place');
  });

  it('has the sources of the newest year, the latest update and every unit', async () => {
    const figures = { area: '404', series: SERIES };
    // The others were last updated on 2026-03-24.
    const older = writeFigure({ ...figures, source: 'Survey of 2019', year: 2019 });
    hosts.sources.rows = [
      older.replace('2026-03-24', '2025-11-02'),
      writeFigure({ ...figures, source: 'Survey B', unit: 'NUMBER', year: 2021 }),
      writeFigure({ ...figures, area: '484', source: 'Survey A', year: 2021 }),
      writeFigure({
        ...figures,
        area: '520',
        comment: 'NaN = Not relevant',
        value: 'NaN',
        year: 2022,
      }),
    ];
    const answer = await describeId({ id: SERIES });
    expect(onlySeries(answer)).toMatchObject({
      observations: 4,
      overall: { countries: 2, first_year: 2019, last_year: 2021 },
      places_listed: 3,
      sources: ['Survey A', 'Survey B'],
      unit: 'Percent; Number',
      updated: '2026-03-24',
    });
    expect(answer.text).toContain('Sources of 2021:');
    expect(answer.data.citation).not.toContain('Survey of 2019');
  });

  it('counts a country that has only ranges among those with a figure', async () => {
    listRangesAndScores(hosts.sources);
    hosts.sources.rows = linesOf('figures/figures.csv', 'DI_ILL_IN');
    const answer = await describeId({ areas: ['Afghanistan'], id: 'DI_ILL_IN' });
    // Numbers in Mexico and Peru up to 2018, and ranges in three more up to 2025.
    expect(onlySeries(answer)).toMatchObject({
      areas: [{ first_year: 2018, has_data: true, last_year: 2023 }],
      overall: { countries: 5, first_year: 2015, last_year: 2025, no_total_for: ['category'] },
    });
    expect(onlySeries(answer).sources.join()).toContain('Myanmar Opium Survey 2025');
  });

  it('counts a place that the bundled table does not know yet', async () => {
    hosts.sources.rows = [writeFigure({ area: '99999', series: SERIES })];
    const answer = await describeId({ id: SERIES, include: ['area_list'] });
    expect(onlySeries(answer).overall).toMatchObject({ countries: 0, other_places: 1 });
    expect(onlySeries(answer).area_list).toEqual([{ kind: 'other', m49: '99999', name: '99999' }]);
  });
});

describe('the places asked for', () => {
  const hosts = shareTools(PUBLISHED);
  beforeAll(() => prepare(hosts.sources));

  it('have their own years and categories, cities by name', async () => {
    const answer = await describeId({ areas: ['Kenya', 'Mexico', 'World'], id: 'SP_TRN_PUBL' });
    expect(onlySeries(answer).areas).toEqual([
      {
        area: { iso2: 'KE', iso3: 'KEN', kind: 'country', m49: '404', name: 'Kenya' },
        breakdowns: [
          {
            categories: [
              'Eldoret',
              'Kisumu',
              'Malaba',
              'Meru',
              'Mombasa',
              'Nairobi',
              'Nakuru',
              'Nyeri',
            ],
            categories_total: 8,
            dimension: 'place',
            has_total: false,
          },
        ],
        first_year: 2020,
        has_data: true,
        last_year: 2020,
      },
      {
        area: { iso2: 'MX', iso3: 'MEX', kind: 'country', m49: '484', name: 'Mexico' },
        breakdowns: [
          {
            categories: ['Ciudad de México (Mexico City)'],
            categories_total: 1,
            dimension: 'place',
            has_total: true,
          },
        ],
        first_year: 2020,
        has_data: true,
        last_year: 2020,
      },
      {
        area: { kind: 'region', m49: '1', name: 'World' },
        breakdowns: [],
        first_year: 2020,
        has_data: true,
        last_year: 2020,
      },
    ]);
  });

  it('have data in any category, also where nobody has an overall figure', async () => {
    const answer = await describeId({ areas: ['World', 'Kenya'], id: 'VC_DTH_TOTPT' });
    const [world, kenya] = onlySeries(answer).areas ?? [];
    expect(world).toMatchObject({ first_year: 2015, has_data: true, last_year: 2015 });
    expect(world?.breakdowns.map(({ dimension }) => dimension)).toEqual(['sex', 'age', 'category']);
    expect(kenya).toEqual({
      area: { iso2: 'KE', iso3: 'KEN', kind: 'country', m49: '404', name: 'Kenya' },
      breakdowns: [],
      has_data: false,
    });
  });

  it('with placeholders only have the words of the source', async () => {
    const answer = await describeId({ areas: ['Austria', 'Kenya'], id: 'PD_AGR_LSFP' });
    const [austria, kenya] = onlySeries(answer).areas ?? [];
    expect(austria).toEqual({
      area: { iso2: 'AT', iso3: 'AUT', kind: 'country', m49: '40', name: 'Austria' },
      breakdowns: [],
      has_data: false,
      source_note: expect.stringContaining('A figure was not provided'),
    });
    expect(kenya).toMatchObject({ has_data: false });
    expect(kenya).not.toHaveProperty('source_note');
  });

  it('count a bound as a value and a placeholder as none', async () => {
    // Algeria has "<2.5" from 2022 to 2024. The Democratic People's Republic of Korea stops in 2018.
    const answer = await describeId({ areas: ['DZA', '408'], id: 'SN_ITK_DEFC' });
    expect(onlySeries(answer).areas).toMatchObject([
      { area: { m49: '12' }, first_year: 2022, has_data: true, last_year: 2024 },
      { area: { m49: '408' }, first_year: 2017, has_data: true, last_year: 2018 },
    ]);
    expect(onlySeries(answer).areas?.[1]).not.toHaveProperty('source_note');
  });

  it('are listed for each series of the page, in the order asked', async () => {
    const answer = await describeId({ areas: ['Nauru', 'Kenya'], id: '3.2.1' });
    expect(
      answer.data.series.map(({ areas = [], code }) => [
        code,
        areas.map(({ area, has_data }) => [area.name, has_data]),
      ]),
    ).toEqual([
      [
        'SH_DYN_IMRT',
        [
          ['Naoero', false],
          ['Kenya', true],
        ],
      ],
      [
        'SH_DYN_MORT',
        [
          ['Naoero', true],
          ['Kenya', true],
        ],
      ],
    ]);
  });

  it('are named where they were found under another name or not at all', async () => {
    const answer = await describeId({
      areas: ['Congo', ' nauru', 'Atlantis', '', 'KEN', '404', 'Kenya'],
      id: 'SH_DYN_MORT',
    });
    expect(onlySeries(answer).areas?.map(({ area }) => area.m49)).toEqual(['520', '404']);
    expect(answer.data.resolved_areas.map(({ m49, name }) => [m49, name])).toEqual([
      ['520', 'Naoero'],
      ['404', 'Kenya'],
      ['404', 'Kenya'],
    ]);
    expect(
      answer.data.unresolved_areas.map(({ candidates, input, reason }) => [
        input,
        reason,
        candidates.map(({ m49 }) => m49),
      ]),
    ).toEqual([
      ['Congo', 'ambiguous', ['178', '180']],
      ['Atlantis', 'unknown', []],
    ]);
  });

  it('that cannot be settled do not fail the call', async () => {
    const answer = await describeId({ areas: ['Atlantis', 'Congo'], id: 'SH_DYN_MORT' });
    expect(answer.data.unresolved_areas).toHaveLength(2);
    expect(onlySeries(answer).overall?.countries).toBe(2);
    expect(onlySeries(answer)).not.toHaveProperty('areas');
  });

  it.each<[string, Record<string, unknown>]>([
    ['indicator and country', { country: 'Kenya', indicator: 'SH_DYN_MORT' }],
    ['series and area', { area: 'Kenya', series: 'SH_DYN_MORT' }],
    ['countries', { countries: ['Kenya'], id: 'SH_DYN_MORT' }],
  ])('and the id can be sent under the names of other tools: %s', async (_, input) => {
    const { areas, code } = onlySeries(await describeId(input as Input));
    expect([code, areas?.map(({ area }) => area.name)]).toEqual(['SH_DYN_MORT', ['Kenya']]);
  });

  it.each([{ areas: [] }, { areas: ['', '  '] }])('are none for %o', async (input) => {
    const answer = await describeId({ id: 'SH_DYN_MORT', ...input });
    expect(onlySeries(answer)).not.toHaveProperty('areas');
    expect(answer.data.unresolved_areas).toEqual([]);
  });

  it.each([
    'C\u{F4}te d\u{2019}Ivoire',
    'Co\u{302}te d\u{27}Ivoire',
    'Cote dIvoire',
    'Ivory Coast',
  ])('may be typed or pasted as "%s"', async (name) => {
    const answer = await describeId({ areas: [name], id: 'SH_DYN_MORT' });
    expect(onlySeries(answer).areas?.map(({ area }) => area.m49)).toEqual(['384']);
  });

  it('takes up to 500 entries and checks the first 50 distinct places', async () => {
    const codes = (count: number) => Array.from({ length: count }, (_, index) => String(index + 1));
    const refusal = await refuse({ areas: codes(501), id: '6.1.1' });
    expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(refusal.message).toContain('areas');
    expect(refusal.message).toContain('500');
    const { data } = await describeId({ areas: codes(50), id: 'SH_H2O_SAFE' });
    expect((data.series[0]?.areas?.length ?? 0) + data.unresolved_areas.length).toBe(50);
    expect(data).not.toHaveProperty('deferred_areas');
  });

  it('keeps the series page fixed while the caller requests deferred places', async () => {
    const first = SOURCE_AREAS.map(({ m49 }) => m49)
      .filter((id) => !['404', '520'].includes(id))
      .slice(0, 50);
    const areas = [...Array<string>(447).fill(' '), 'Atlantis', ...first, 'KEN', '520'];
    const page = { id: '3.2.1', limit: 1 };
    const answer = await describeId({ ...page, areas });
    expect(answer.data.next_offset).toBe(1);
    expect(onlySeries(answer).areas?.map(({ area }) => area.m49)).toEqual(first);
    expect(answer.data.unresolved_areas.map(({ input }) => input)).toEqual(['Atlantis']);
    expect(answer.data.deferred_areas).toEqual(['404', '520']);
    expect(noticeOf(answer)).toContain('deferred_areas');
    expect(readMarkdown(answer.text)).toContain('404, 520');
    const retry = await describeId({ ...page, areas: answer.data.deferred_areas });
    expect(onlySeries(retry).areas?.map(({ has_data }) => has_data)).toEqual([true, false]);
    expect(retry.data).not.toHaveProperty('deferred_areas');
    const next = await describeId({ ...page, areas, offset: 1 });
    expect(next.data.deferred_areas).toEqual(['404', '520']);
    expect(next.data).not.toHaveProperty('next_offset');
    expect((await describeId({ ...page, areas, offset: 2 })).data).not.toHaveProperty(
      'deferred_areas',
    );
  });
});

describe('a series that nobody has figures for', () => {
  const hosts = renewTools(PUBLISHED);
  beforeEach(() => prepare(hosts.sources));

  it('is described without a request for figures, beside the published ones', async () => {
    const answer = await describeId({ areas: ['Kenya'], id: 'ER_MRN_MARIN' });
    expect(answer.data).toMatchObject({ indicator: '14.5.1', total_series: 1 });
    expect(onlySeries(answer)).toEqual({
      breakdowns: [],
      code: 'ER_MRN_MARIN',
      coverage: 'ok',
      sources: [],
      state: 'no_data',
      title: 'Coverage of protected areas in relation to marine areas (Exclusive Economic Zones)',
    });
    expect(answer.data.unpublished_series.map(({ code }) => code).toSorted()).toEqual([
      'ER_MRN_MARINT',
      'ER_MRN_TOTL',
    ]);
    expect(noticeOf(answer)).toMatch(
      /ER_MRN_MARIN and publishes no observation for any place\. .*14\.5\.1: ER_MRN_MPA\./,
    );
    expect(requestsOf(hosts.sources)).toEqual(['report ER_MRN_MARIN']);
  });

  it('that was retired has the reason of the source', async () => {
    const answer = await describeId({ id: 'AG_FLS_IDX' });
    expect(onlySeries(answer)).toMatchObject({
      source_note: 'This series code has been deprecated. Refer to code AG_FLS_INDEX.',
      state: 'retired',
    });
    expect(readMarkdown(answer.text)).toContain('Refer to code AG_FLS_INDEX.');
    expect(noticeOf(answer)).toMatch(/12\.3\.1: AG_FOOD_WST and AG_FLS_INDEX\./);
  });

  it('and that no indicator has leaves the indicator blank', async () => {
    const answer = await describeId({ id: 'SG_POV_DOM' });
    expect(answer.data).toMatchObject({
      also_listed_as: [],
      indicator: null,
      metadata_urls: [],
      title: null,
      total_series: 1,
      unpublished_series: [],
    });
    for (const field of ['goal', 'goal_title', 'target', 'target_title']) {
      expect(answer.data).not.toHaveProperty(field);
    }
    expect(onlySeries(answer).state).toBe('retired');
    const notice = noticeOf(answer);
    expect(notice).toContain('No indicator is tied to it.');
    // It has no PDF to send the caller to.
    expect(notice).toContain('No definition report came back for SG_POV_DOM');
    expect(notice).not.toContain('PDF');
    expect(answer.text).toContain('ties to no indicator');
  });

  it('stands for its indicator when that has no other', async () => {
    const answer = await describeId({ id: '14.2.1' });
    expect(answer.data).toMatchObject({ total_series: 1, unpublished_series: [] });
    expect(onlySeries(answer)).toMatchObject({ code: 'EN_SCP_EZECO', state: 'no_data' });
    expect(noticeOf(answer)).toContain('Indicator 14.2.1 has no published series.');
  });

  it('is answered with both hosts down', async () => {
    await loadCatalogue(hosts.sources);
    hosts.sources.disturb = () => DOWN;
    const answer = await describeId({ areas: ['Kenya'], id: 'EN_LND_SLUMN' }, RETRIES);
    expect(onlySeries(answer)).toMatchObject({ coverage: 'ok', state: 'no_data' });
    expect(onlyDefinition(answer).status).toBe('unavailable');
    expect(noticeOf(answer)).toMatch(/EN_LND_SLUMN .*11\.1\.1: EN_LND_SLUM\./);
    expect(answer.notice).not.toContain('UNdata');
  });
});

describe('the pages', () => {
  const hosts = renewTools(PUBLISHED);
  beforeEach(() => prepare(hosts.sources));

  it('hold each series once, eight at a time, with the one report they share (1.5.1)', async () => {
    const first = await describeId({ id: '1.5.1' });
    expect(first.data).toMatchObject({ next_offset: 8, total_series: 10 });
    expect(first.data.series).toHaveLength(8);
    expect(onlyDefinition(first).applies_to).toEqual(codesOf(first));
    expect(first.text).toContain('Series on this page: 8 of 10. Next page: offset 8.');

    const second = await describeId({ id: '1.5.1', offset: 8 });
    expect(second.data).not.toHaveProperty('next_offset');
    expect(onlyDefinition(second).applies_to).toEqual(codesOf(second));
    expect([...codesOf(first), ...codesOf(second)].toSorted()).toEqual(DISASTERS);
    expect(second.data.citation).not.toContain(`(${codesOf(first)[0]})`);

    const reports = requestsOf(hosts.sources).filter((label) => label.startsWith('report'));
    expect(reports).toHaveLength(1);
  });

  it('all name the series without figures', async () => {
    const [first, second] = [
      await describeId({ id: '3.b.1', limit: 1 }),
      await describeId({ id: '3.b.1', limit: 1, offset: 1 }),
    ];
    expect([...codesOf(first), ...codesOf(second)].toSorted()).toEqual([
      'SH_ACS_DTP3',
      'SH_ACS_HPV',
    ]);
    expect(first.data.next_offset).toBe(1);
    expect(second.data).not.toHaveProperty('next_offset');
    for (const { data } of [first, second]) {
      expect(data.unpublished_series.map(({ code }) => code)).toEqual(['SH_ACS_VACN']);
    }
  });

  it('past the end say how much there is, and ask for nothing', async () => {
    const answer = await describeId({ areas: ['Kenya'], id: '1.5.1', offset: 10 });
    expect(answer.data).toMatchObject({
      definitions: [],
      indicator: '1.5.1',
      series: [],
      total_series: 10,
    });
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(answer.notice).toContain('offset 10 is past the last of the 10 series');
    expect(requestsOf(hosts.sources)).toEqual([]);
  });

  it('serve the largest limit as it is, and lower one above it', async () => {
    const largest = await describeId({ id: '1.5.1', limit: 24 });
    expect(largest.data.series).toHaveLength(10);
    expect(largest.data).not.toHaveProperty('applied_limit');
    expect(largest.notice).not.toContain('was applied');
    const above = await describeId({ id: '1.5.1', limit: 25 });
    expect(above.data.applied_limit).toBe(24);
    expect(above.notice).toMatch(/limit 25 .* 24 was applied/);
  });

  it('refuse a limit above the cap where the operator wants it so', async () => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
    vi.resetModules();
    try {
      const strict = await import('@/mcp-server/tools/definitions/describe-indicator.tool.js');
      const refusal = await refusalOf(strict.describeIndicatorTool, { id: '1.5.1', limit: 25 });
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toContain('limit');
      expect(refusal.message).toContain('24');
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it.each([{ limit: 0 }, { offset: -1 }, { limit: 1.5 }])(
    'refuse %o with the name of the input',
    async (input) => {
      const refusal = await refuse({ id: '6.1.1', ...input });
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toContain(Object.keys(input)[0]);
    },
  );
});

describe('the two hosts', () => {
  const hosts = renewTools(PUBLISHED);
  beforeEach(async () => {
    prepare(hosts.sources);
    await loadCatalogue(hosts.sources);
  });

  const isReport = (label: string) => label.startsWith('report');
  /** The request for the figures of places by name, which has their codes in the fourth position. */
  const isForPlaces = (label: string) => /^data \.\.[^.]+\.\d/.test(label);

  it('are asked side by side, twice for each series and once for the places and a report', async () => {
    await describeId({ areas: ['Kenya', 'Nauru'], id: '3.2.1' });
    const labels = requestsOf(hosts.sources);
    expect(labels.toSorted()).toEqual([
      'coverage ..SH_DYN_IMRT............',
      'coverage ..SH_DYN_MORT............',
      'data ..SH_DYN_IMRT+SH_DYN_MORT.404+520...........',
      'data ..SH_DYN_IMRT.._T.Y0._T._T._T._T._T._T._T._T._T',
      'data ..SH_DYN_MORT.._T.Y0T4._T._T._T._T._T._T._T._T._T',
      'report SH_DYN_IMRT',
      'report SH_DYN_MORT',
    ]);
    // Neither host waits for the other.
    const first = labels.findIndex((label) => label.startsWith('data ..SH_DYN_IMRT..'));
    expect(labels.slice(0, first)).toContain('report SH_DYN_IMRT');

    await describeId({ areas: ['Nauru'], id: 'SH_DYN_MORT' });
    expect(requestsOf(hosts.sources).filter((label) => !isReport(label))).toEqual([]);
  });

  it('do not need each other: without the reports there is the coverage', async () => {
    hosts.sources.disturb = (label) => (isReport(label) ? DOWN : undefined);
    const answer = await describeId({ id: 'IT_USE_II99' }, RETRIES);
    expect(onlyDefinition(answer)).toMatchObject({
      applies_to: ['IT_USE_II99'],
      status: 'unavailable',
    });
    expect(onlySeries(answer).coverage).toBe('ok');
    expect(noticeOf(answer)).toMatch(
      /No definition report came back for IT_USE_II99.*PDF in metadata_urls.*same call again/,
    );

    hosts.sources.disturb = () => undefined;
    hosts.sources.news();
    const again = await describeId({ id: 'IT_USE_II99' });
    expect(onlyDefinition(again).status).toBe('ok');
    expect(requestsOf(hosts.sources)).toEqual(['report IT_USE_II99']);
  });

  it('do not need each other: without the figures there is the definition', async () => {
    hosts.sources.disturb = (label) => (isReport(label) ? undefined : DOWN);
    const input = { areas: ['Kenya'], id: 'SI_POV_DAY1', include: ['area_list' as const] };
    const answer = await describeId(input, RETRIES);
    expect(onlyDefinition(answer).status).toBe('ok');
    expect(onlySeries(answer)).toEqual({
      breakdowns: [],
      code: 'SI_POV_DAY1',
      coverage: 'unavailable',
      sources: [],
      state: 'published',
      title: 'Proportion of population below international poverty line',
    });
    const notice = noticeOf(answer);
    expect(notice).toMatch(/UNdata did not answer for .*SI_POV_DAY1/);
    expect(notice).toContain('does not mean there is no data');
    // The series is missing twice, over all places and for the one asked for. Once is enough.
    expect(notice.match(/UNdata did not answer/g)).toHaveLength(1);

    hosts.sources.disturb = () => undefined;
    hosts.sources.news();
    expect(onlySeries(await describeId(input)).coverage).toBe('ok');
    expect(requestsOf(hosts.sources).filter(isReport)).toEqual([]);
  });

  it('may leave out one series and answer for the others', async () => {
    hosts.sources.disturb = (label) =>
      label.startsWith('coverage ..SH_DYN_MORT') ? DOWN : undefined;
    const answer = await describeId({ id: '3.2.1' }, RETRIES);
    expect(answer.data.series.map(({ code, coverage }) => [code, coverage])).toEqual([
      ['SH_DYN_IMRT', 'ok'],
      ['SH_DYN_MORT', 'unavailable'],
    ]);
    expect(noticeOf(answer)).toMatch(/did not answer for the coverage of SH_DYN_MORT\./);
  });

  it('may leave out the places asked for, which is not the same as no data', async () => {
    hosts.sources.disturb = (label) => (isForPlaces(label) ? DOWN : undefined);
    const answer = await describeId({ areas: ['Kenya'], id: 'SH_DYN_MORT' }, RETRIES);
    expect(onlySeries(answer)).toMatchObject({ coverage: 'ok', overall: { countries: 2 } });
    expect(onlySeries(answer)).not.toHaveProperty('areas');
    expect(noticeOf(answer)).toMatch(
      /places asked for in SH_DYN_MORT\..*not mean there is no data/,
    );
  });

  it.each<[string, (label: string) => boolean, Reply]>([
    [
      'the coverage',
      (label) => label.startsWith('coverage'),
      {
        body: "Conversion failed when converting the varchar value 'XYZ' to data type int.",
        status: 500,
      },
    ],
    [
      'the places',
      isForPlaces,
      { body: 'Not enough key values in query, expecting 15 got 4', status: 422 },
    ],
  ])('never pass off a wrong request for %s as an outage or as no data', async (_, isIt, reply) => {
    hosts.sources.disturb = (label) => (isIt(label) ? reply : undefined);
    const refusal = await refuse({ areas: ['Kenya'], id: 'SH_DYN_MORT' }, RETRIES);
    expect(refusal.code).toBe(JsonRpcErrorCode.InternalError);
    expect(refusal.reason).toBeUndefined();
  });

  it.each<[string, Reply, RegExp]>([
    ['does not answer in time', 'hang', /time limit .*SH_DYN_MORT/],
    [
      'asks for a pause',
      { headers: { 'Retry-After': '120' }, status: 429 },
      /asked for a pause .*SH_DYN_MORT/,
    ],
  ])('leave the definition when UNdata %s', async (_, reply, said) => {
    hosts.sources.reports = { SH_DYN_MORT: REPORTS.IT_USE_II99 ?? '' };
    hosts.sources.disturb = (label) => (isReport(label) ? undefined : reply);
    const input = { areas: ['Kenya'], id: 'SH_DYN_MORT' };
    const answer = await describeId(input, { ms: 50 * SECOND });
    expect(onlyDefinition(answer).status).toBe('ok');
    expect(onlySeries(answer).coverage).toBe('unavailable');
    expect(noticeOf(answer)).toMatch(said);
    expect(noticeOf(answer)).toContain('does not mean there is no data');
  });

  it('leave the coverage when the reports do not come in time', async () => {
    hosts.sources.disturb = (label) => (isReport(label) ? 'hang' : undefined);
    const answer = await describeId({ id: 'SH_DYN_MORT' }, { ms: 50 * SECOND });
    expect(onlyDefinition(answer).status).toBe('unavailable');
    expect(onlySeries(answer)).toMatchObject({ coverage: 'ok', observations: 17 });
  });

  it('separates timed-out coverage from places beyond the read limit', async () => {
    hosts.sources.disturb = (label) => (isForPlaces(label) ? 'hang' : undefined);
    const first = SOURCE_AREAS.map(({ m49 }) => m49)
      .filter((id) => id !== '404')
      .slice(0, 50);
    const answer = await describeId(
      { areas: [...first, 'KEN'], id: 'SH_DYN_MORT' },
      { ms: 50 * SECOND },
    );
    expect(onlySeries(answer)).not.toHaveProperty('areas');
    expect(answer.data.deferred_areas).toEqual(['404']);
    expect(noticeOf(answer)).toContain('time limit');
    expect(noticeOf(answer)).toContain('deferred_areas');
  });

  it.each<[string, Reply, number, object]>([
    [
      'are down',
      DOWN,
      4 * SECOND,
      { code: JsonRpcErrorCode.ServiceUnavailable, reason: 'upstream_unavailable' },
    ],
    [
      'never answer',
      'hang',
      55 * SECOND,
      { code: JsonRpcErrorCode.Timeout, reason: 'upstream_timeout' },
    ],
    [
      'ask for a pause',
      { headers: { 'Retry-After': '120' }, status: 429 },
      4 * SECOND,
      { code: JsonRpcErrorCode.RateLimited, reason: 'upstream_rate_limited', retryAfter: 120 },
    ],
  ])('fail the call when both %s', async (_, reply, ms, error) => {
    hosts.sources.disturb = () => reply;
    const refusal = await refuse({ areas: ['Kenya'], id: 'SH_DYN_MORT' }, { ms });
    expect(refusal).toMatchObject({ ...error, retryable: true });
    expect(refusal.recovery).toMatch(/send the same call again/);
    expect(refusal.text).toContain(refusal.recovery);
  });

  it('are no longer waited for once the caller cancels', async () => {
    const controller = new AbortController();
    hosts.sources.disturb = (label) => (isReport(label) ? undefined : 'hang');
    setTimeout(() => controller.abort(new Error('The user pressed stop.')), SECOND);
    const refusal = await refuse(
      { areas: ['Kenya'], id: '3.2.1' },
      { ms: SECOND, signal: controller.signal },
    );
    expect(refusal.code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(refusal.message).toContain('The user pressed stop.');
    expect(refusal.reason).toBeUndefined();
    const open = hosts.sources.asked.filter(({ label }) => /^(?:coverage|data) \.\.\w/.test(label));
    expect(open.length).toBeGreaterThan(0);
    expect(open.every(({ signal }) => signal.aborted)).toBe(true);
  });
});

describe('the catalogue', () => {
  const hosts = renewTools(PUBLISHED);
  beforeEach(() => prepare(hosts.sources));

  it('that cannot be read fails the call as something to try again', async () => {
    hosts.sources.disturb = (label) => (label.startsWith('report') ? undefined : DOWN);
    expect(await refuse({ id: '6.1.1' }, RETRIES)).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'upstream_unavailable',
      recovery:
        'UNdata is not answering right now. Wait a minute and send the same call again; sdg_list_reference with topic goals or areas still works.',
      retryable: true,
    });
  });

  it('is not needed to refuse a blank id', async () => {
    await refuse({ id: ' ' });
    expect(hosts.sources.news()).toEqual([]);
  });

  it('leaves the title of a series blank when the report that has it does not come', async () => {
    hosts.sources.disturb = (label) => (label.startsWith('report') ? DOWN : undefined);
    const answer = await describeId({ id: 'ER_UNCLOS_IMPLE26' }, { ms: 15 * SECOND });
    expect(answer.data).toMatchObject({ indicator: null, title: null, total_series: 1 });
    expect(onlySeries(answer)).toMatchObject({ state: 'published', title: null });
    expect(answer.text).toContain('(no title published)');
  });
});
