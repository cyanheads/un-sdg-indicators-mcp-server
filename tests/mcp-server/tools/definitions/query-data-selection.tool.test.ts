/**
 * @fileoverview Tests for what a call of `sdg_query_data` names: categories in `where`, series, and
 * places, each as people type and paste them, and the answer for a name that fits nothing or has no
 * figure. The network is faked at `fetch`.
 * @module tests/mcp-server/tools/definitions/query-data-selection.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { Reply } from '../../../helpers/fake-host.js';
import {
  ARGELIA,
  ARGELIA_ROWS,
  manyCities,
  NAMED,
  NAMED_ROWS,
} from '../../../helpers/named-categories.js';
import {
  ask,
  labelOf,
  only,
  PUBLISHED,
  type QueryInput,
  refuse,
  valuesOf,
} from '../../../helpers/query-answers.js';
import { readMarkdown } from '../../../helpers/surfaces.js';
import {
  renewTools,
  shareTools,
  useFakeTime,
  writeFigure,
} from '../../../helpers/tool-services.js';

const SECOND = 1_000;

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };

useFakeTime();

describe('another name of a category in where', () => {
  const inPlace = (area: string, code: string, place: string, value: number): string =>
    writeFigure({ area, dims: { CUST_BREAKDOWN: code }, place, series: 'SP_TRN_PUBL', value });

  shareTools([
    ...NAMED_ROWS,
    ...ARGELIA_ROWS,
    ...manyCities(27),
    inPlace('558', 'C2001', 'Granada', 10),
    inPlace('170', 'C2002', 'Antioquia_Granada', 20),
    inPlace('170', 'C2003', 'Cundinamarca_Granada', 30),
    inPlace('404', 'C2004', 'Nairobi', 40),
  ]);

  it.each(NAMED)('$where of $series gives the figures of $breakdown', async (named) => {
    const { area, breakdown, series, value, where } = named;
    const answer = await ask({ areas: [area], latest_only: true, series: [series], where });
    expect(only(answer.data.rows)).toMatchObject({ breakdown, value });
    expect(answer.data.missing).toEqual([]);
  });

  it('that three cities share gives each under its own label', async () => {
    const { data } = await ask({
      areas: ['Colombia'],
      series: ['SP_TRN_PUBL'],
      where: { place: 'argelia' },
    });
    expect(data.rows.map(({ breakdown, value }) => [breakdown.place, value])).toEqual(
      ARGELIA.map((place, index) => [place, 10 * (index + 1)]),
    );
  });

  it('is settled for each country by itself, also where one has it as the whole label', async () => {
    const { data } = await ask({
      areas: ['Nicaragua', 'Colombia', 'Kenya'],
      series: ['SP_TRN_PUBL'],
      where: { place: 'Granada' },
    });
    expect(data.rows.map(({ area, breakdown, value }) => [area, breakdown.place, value])).toEqual([
      ['Nicaragua', 'Granada', 10],
      ['Colombia', 'Antioquia_Granada', 20],
      ['Colombia', 'Cundinamarca_Granada', 30],
    ]);
    expect(data.missing).toMatchObject([{ area: 'Kenya', reason: 'no_such_category' }]);
  });

  it('that no category has is answered with the nearest of them', async () => {
    const levels = await refuse({
      areas: ['Equatorial Guinea'],
      series: ['SE_TOT_CPLR'],
      where: { education: 'secondary' },
    });
    expect(levels).toMatchObject({
      message:
        'education "secondary" fits no category of the figures read for these places. They have: "Lower secondary education"; "Upper secondary education"; "Primary education (ISCED11_1)".',
      reason: 'unknown_breakdown',
    });
    // 35 cities, of which one is a letter away.
    const { message } = await refuse({
      areas: ['Colombia'],
      series: ['SP_TRN_PUBL'],
      where: { place: 'Medelin' },
    });
    expect(message).toMatch(/They have: "Antioquia_Medell\u{ED}n"; .*"; and 10 more\.$/u);
    expect(message.match(/"; "/g)).toHaveLength(24);
  });
});

describe('a missing city beside a match', () => {
  const series = 'SP_TRN_PUBL';
  const input = {
    areas: ['Mexico', 'Colombia', 'Kenya', 'Canada'],
    latest_only: true,
    series: [series],
    where: { place: 'Nairobi' },
  };
  shareTools([
    ...manyCities(2300),
    writeFigure({ area: '484', series }),
    writeFigure({ area: '484', series, dims: { SEX: 'F' }, year: 2022 }),
    writeFigure({ area: '484', series, dims: { CUST_BREAKDOWN: 'C01' }, place: 'Aguascalientes' }),
    writeFigure({ area: '484', series, dims: { CUST_BREAKDOWN: 'C02' }, place: 'Monterrey' }),
    writeFigure({ area: '404', series, dims: { CUST_BREAKDOWN: 'C01' }, place: 'Nairobi' }),
  ]);

  it('counts distinct places and keeps their latest year across the other dimensions', async () => {
    const result = await ask(input);
    expect(result.data.total).toBe(1);
    expect(result.data.missing_total).toBe(3);
    expect(result.data.missing[0]?.available_breakdowns).toEqual([
      { breakdown: {}, last_year: 2022 },
      { breakdown: { place: 'Aguascalientes' }, last_year: 2020 },
      { breakdown: { place: 'Monterrey' }, last_year: 2020 },
    ]);
    expect(result.data.missing[2]).not.toHaveProperty('available_breakdowns');
  });

  it('limits each preview independently, even at the default size', async () => {
    const usual = await ask(input);
    expect(usual.data.missing[1]?.available_breakdowns).toHaveLength(100);
    expect(usual.text).toContain('100 of 2300');
    const two = await ask({ ...input, limit: 2 });
    expect(two.data.missing.map((gap) => gap.available_breakdowns?.length)).toEqual([2, 2]);
    expect(two.data.missing.map((gap) => gap.available_breakdowns_total)).toEqual([3, 2300]);
    expect(two.notice.match(/sdg_query_data/g)).toHaveLength(1);
    expect(two.data.next_offset).toBe(2);
    const complete = await ask({ ...input, limit: 2300 });
    expect(complete.data.missing[1]?.available_breakdowns).toHaveLength(2300);
    expect(complete.notice).not.toContain('sdg_query_data');
  });

  it('uses the outer offset only to choose entries, and gives one fresh lookup on visible cuts', async () => {
    const first = await ask({ ...input, limit: 1 });
    expect(only(first.data.missing)).toMatchObject({
      available_breakdowns: [{ breakdown: {}, last_year: 2022 }],
      available_breakdowns_total: 3,
      reason: 'no_such_category',
    });
    expect(first.data).toMatchObject({ total: 1, missing_total: 3, next_offset: 1 });
    expect(first.text).toContain('1 of 3');
    const next = await ask({ ...input, limit: 1, offset: 1 });
    expect(next.data.rows).toEqual([]);
    expect(only(next.data.missing).available_breakdowns).toEqual([
      { breakdown: { place: 'Region_City 1' }, last_year: 2020 },
    ]);
    for (const term of [
      'sdg_query_data',
      'areas',
      'breakdown',
      'latest_only',
      'where',
      'offset 0',
      'next_offset',
    ]) {
      expect(next.notice).toContain(term);
    }
    for (const offset of [2, 3]) {
      const last = await ask({ ...input, limit: 1, offset });
      expect(last.data.missing[0]?.available_breakdowns_total).toBeUndefined();
      expect(last.notice).not.toContain('sdg_query_data');
      expect(last.data).not.toHaveProperty('next_offset');
    }
  });
});

describe('where', () => {
  shareTools(PUBLISHED);

  const UNEMPLOYED = { areas: ['Kenya'], series: ['SL_TLF_UEM'], start_year: 2022 };

  it.each([
    '15 to 24 years old',
    '15 to 24',
    '15-24',
    '15\u{2013}24',
    '15 \u{2013} 24',
    '15\u{2014}24',
    '15\u{2011}24',
    '\u{201c}15 to 24\u{201d}',
    ' 15 TO 24 Years ',
    'Y15T24',
  ])('finds an age group typed as %s', async (age) => {
    const answer = await ask({ ...UNEMPLOYED, where: { age } });
    expect(only(answer.data.rows)).toMatchObject({
      breakdown: { age: '15 to 24 years old' },
      value: 16.7,
    });
    expect(only(answer.data.series).no_total_for).toEqual([]);
  });

  it.each(['15+', '15 +', '15 and over', '15 years old and over', 'y_ge15'])(
    'finds an open age group typed as %s',
    async (age) => {
      const answer = await ask({ ...UNEMPLOYED, where: { age } });
      expect(only(answer.data.rows)).toMatchObject({
        breakdown: { age: '15 years old and over' },
        value: 5.44,
      });
    },
  );

  it.each([
    ['Afghanistan', 'Kabul', 19.1],
    ['Afghanistan', 'KABUL', 19.1],
    ['Afghanistan', 'K\u{101}bul', 19.1],
    ['Afghanistan', 'Ka\u{304}bul', 19.1],
    ['Afghanistan', 'K\u{101}bul (Kabul)', 19.1],
    ['Afghanistan', 'Jalalabad', 44.2],
    ['Mexico', 'Mexico City', 43.3],
    ['Mexico', 'Ciudad de Mexico', 43.3],
  ])('finds in %s the city %s', async (area, place, value) => {
    const answer = await ask({ areas: [area], series: ['SP_TRN_PUBL'], where: { place } });
    expect(only(answer.data.rows).value).toBe(value);
  });

  it('finds a city by its name, never by the code that other cities share', async () => {
    // C01 is Yaren in Nauru, Eldoret in Kenya and Gulu in Uganda.
    const transport = { areas: ['Nauru', 'Kenya', 'Uganda'], series: ['SP_TRN_PUBL'] };
    const answer = await ask({ ...transport, where: { place: 'Eldoret' } });
    expect(only(answer.data.rows)).toMatchObject({
      area: 'Kenya',
      breakdown: { place: 'Eldoret' },
      value: 15.2,
    });
    expect(answer.data.missing.map(({ area, reason }) => [area, reason])).toEqual([
      ['Naoero', 'no_such_category'],
      ['Uganda', 'no_such_category'],
    ]);
    const refusal = await refuse({ ...transport, where: { place: 'C01' } });
    expect(refusal.reason).toBe('unknown_breakdown');
    for (const city of ['Yaren', 'Eldoret', 'Gulu']) expect(refusal.message).toContain(city);
  });

  it('is applied before the overall figure is looked for', async () => {
    // Without it there is no overall figure for judges in Kenya.
    const answer = await ask({
      areas: ['Kenya'],
      latest_only: true,
      series: ['SG_DMK_JDC'],
      where: { sex: 'female' },
    });
    expect(valuesOf(answer)).toEqual([
      [2024, 1.03109],
      [2019, 1.11111],
    ]);
    expect(only(answer.data.series).no_total_for).toEqual(['occupation']);
  });

  it.each([
    ['blank entries', { age: ' ', sex: '' }],
    ['the word Total', { sex: 'total' }],
    ['both sexes', { sex: 'both sexes' }],
    ['both', { sex: 'both' }],
    ['the code of the total', { sex: '_T' }],
    ['the label of the total', { sex: 'Both sexes or no breakdown by sex' }],
  ])('leaves the overall figure for %s', async (_, where) => {
    const child = { areas: ['Kenya'], series: ['SH_DYN_MORT'] };
    const answer = await ask({ ...child, where });
    expect(valuesOf(answer)).toEqual([
      [2015, 46.78631485],
      [2020, 42.09492585],
      [2024, 38.84781015],
    ]);
    expect(answer.data).toEqual((await ask(child)).data);
  });

  it('keeps to its category in a dimension that the call also splits by', async () => {
    const answer = await ask({
      areas: ['Kenya'],
      breakdown: ['sex', 'age'],
      series: ['SH_DYN_MORT'],
      where: { sex: 'M' },
    });
    expect(answer.data.rows.map(({ breakdown, value }) => [labelOf(breakdown), value])).toEqual([
      ['sex: Male; age: under 5 years old', 51.28891501],
      ['sex: Male; age: under 5 years old', 46.27456341],
      ['sex: Male; age: under 5 years old', 42.7484691],
    ]);
  });

  it('that fits one series and not another serves the one and explains the other', async () => {
    const answer = await ask({
      ...UNEMPLOYED,
      series: ['SL_TLF_UEM', 'SI_POV_NAHC'],
      where: { age: '15+' },
    });
    expect(only(answer.data.rows)).toMatchObject({ series: 'SL_TLF_UEM', value: 5.44 });
    expect(answer.data.missing).toEqual([
      {
        area: 'Kenya',
        available_breakdowns: [{ breakdown: {}, last_year: 2022 }],
        available_breakdowns_total: 1,
        m49: '404',
        reason: 'no_such_category',
        series: 'SI_POV_NAHC',
      },
    ]);
  });

  it('names what a place has instead in the dimension asked for, and leaves out the others', async () => {
    const answer = await ask({
      areas: ['Kenya', 'Nauru'],
      series: ['SH_DYN_MORT'],
      where: { sex: 'female' },
    });
    expect(answer.data.total).toBe(3);
    // The figures of Nauru are for children under 5 too, which was not asked about.
    expect(only(answer.data.missing)).toEqual({
      area: 'Naoero',
      available_breakdowns: [{ breakdown: {}, last_year: 2024 }],
      available_breakdowns_total: 1,
      m49: '520',
      reason: 'no_such_category',
      series: 'SH_DYN_MORT',
    });
  });

  it('names what a place has instead in each of several dimensions', async () => {
    const answer = await ask({
      areas: ['Kenya', 'Nauru', 'Mexico'],
      latest_only: true,
      series: ['SH_DYN_MORT', 'SL_TLF_UEM'],
      where: { age: 'under 5', sex: 'female' },
    });
    expect(only(answer.data.rows)).toMatchObject({ area: 'Kenya', value: 34.6771692 });
    const gaps = answer.data.missing.map(({ available_breakdowns, m49, reason, series }) => [
      `${series}.${m49}`,
      reason,
      available_breakdowns?.map(({ breakdown }) => labelOf(breakdown)),
    ]);
    expect(gaps).toEqual([
      ['SH_DYN_MORT.520', 'no_such_category', ['age: under 5 years old']],
      ['SH_DYN_MORT.484', 'no_data', undefined],
      [
        'SL_TLF_UEM.404',
        'no_such_category',
        ['age: 15 to 24 years old', 'age: 15 years old and over', 'age: 25 years old and over'],
      ],
      ['SL_TLF_UEM.520', 'no_data', undefined],
      ['SL_TLF_UEM.484', 'no_data', undefined],
    ]);
  });

  it('that fits nothing is refused with what there is', async () => {
    const refusal = await refuse({
      areas: ['Kenya'],
      series: ['SH_DYN_MORT', 'SI_POV_NAHC'],
      where: { sex: 'other' },
    });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      message:
        'sex "other" fits no category of the figures read for these places. They have: "Female"; "Male"; "Total".',
      reason: 'unknown_breakdown',
      recovery:
        'Use one of the categories listed in the message, or call sdg_describe_indicator with include all_categories for all of them. For place, name the country in its areas too.',
    });
    expect(refusal.text).toContain('"Female"; "Male"');
    expect(refusal.text).toContain('Use one of the categories listed in the message');
  });

  it('offers only a total in use for the requested places', async () => {
    const child = { areas: ['Kenya'], series: ['SH_DYN_MORT'] };
    const miss = await refuse({ ...child, where: { sex: 'all' } });
    expect(miss.reason).toBe('unknown_breakdown');
    expect(miss.message).toContain('"Total"');
    expect(miss.text).toContain(miss.message);
    const age = await refuse({ ...child, where: { age: 'both' } });
    expect(age.message).not.toContain('"Total"');
  });

  it('that fits nothing names every entry at fault, and only those', async () => {
    const { message, recovery } = await refuse({
      areas: ['Kenya'],
      series: ['SL_TLF_UEM'],
      where: { age: '15-24', location: 'rural', sex: 'girls' },
    });
    expect(message).toMatch(/sex "girls" [^.]*split by sex\./);
    expect(message).toMatch(/location "rural" [^.]*split by location\./);
    expect(message).not.toMatch(/\bage\b/);
    expect(message).toContain('Only "Total" applies.');
    expect(recovery).toBe(
      'Leave out of where what the figures are not split by. sdg_describe_indicator with the series and areas shows the dimensions and categories each place has.',
    );
  });

  it('with a dimension that does not exist is refused by its name', async () => {
    const refusal = await refuse({
      areas: ['Kenya'],
      series: ['SH_DYN_MORT'],
      where: { gender: 'female' } as QueryInput['where'],
    });
    expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(refusal.message).toContain('gender');
  });

  it('is not at fault where the source has placeholders only', async () => {
    const answer = await ask({
      areas: ['Kenya'],
      series: ['EN_WWT_TREAT_SF'],
      where: { activity: 'Manufacturing' },
    });
    expect(answer.data.missing).toEqual([
      {
        area: 'Kenya',
        m49: '404',
        reason: 'no_data',
        series: 'EN_WWT_TREAT_SF',
        source_note: 'Value not available or reported.',
      },
    ]);
  });
});

describe('the series asked for', () => {
  const hosts = shareTools(PUBLISHED);

  /** Requests for figures, or for what one series covers, since the last look. */
  const readsOfSeries = () =>
    hosts.sources.news().filter((label) => /^(data|coverage \.\.\w)/.test(label));

  it.each(['SH_STA_MORT', 'sh_sta_mort', ' SH_STA_MORT\n', '3.1.1', ' 3.1.1 ', 'Indicator 3.1.1'])(
    'can be written as %j',
    async (series) => {
      const answer = await ask({ areas: ['Kenya'], latest_only: true, series: [series] });
      expect(only(answer.data.rows)).toMatchObject({ series: 'SH_STA_MORT', value: 378.79578 });
    },
  );

  it('are all published ones of a number, in the order of the source', async () => {
    const answer = await ask({ areas: ['Kenya'], latest_only: true, series: ['3.2.1', '14.5.1'] });
    // 14.5.1 has two more that nobody has a figure for.
    expect(answer.data.series.map(({ code, indicator }) => [code, indicator])).toEqual([
      ['SH_DYN_IMRT', '3.2.1'],
      ['SH_DYN_MORT', '3.2.1'],
      ['ER_MRN_MPA', '14.5.1'],
    ]);
    expect(answer.data.series_without_data).toEqual([]);
  });

  it('are read once each, under the number asked for', async () => {
    const answer = await ask({
      areas: ['Kenya'],
      series: ['12.a.1', 'VC_DSR_MTMP', 'SI_POV_NAHC', '1.2.1', '', 'si_pov_nahc', 'EG_EGY_RNEW'],
    });
    expect(answer.data.series.map(({ code, indicator }) => [code, indicator])).toEqual([
      ['EG_EGY_RNEW', '12.a.1'],
      ['VC_DSR_MTMP', '1.5.1'],
      ['SI_POV_NAHC', '1.2.1'],
    ]);
    // Eight rows for poverty and two for disasters.
    expect(answer.data.total).toBe(10);
    const [capacity] = answer.data.series;
    expect(capacity?.metadata_urls).toEqual([
      'https://unstats.un.org/sdgs/metadata/files/Metadata-12-0a-01.pdf',
    ]);
    // Without a row of it there is nothing to read a unit or a date from.
    expect(capacity).not.toHaveProperty('unit');
    expect(capacity).not.toHaveProperty('updated');
  });

  it('that do not exist are named beside the figures of the others', async () => {
    const answer = await ask({
      areas: ['Kenya'],
      latest_only: true,
      series: ['3.1.1', 'SH_STA_MORTT', '6.1.9'],
    });
    expect(answer.data).toMatchObject({
      outcome: 'ok',
      total: 1,
      unknown_series: ['SH_STA_MORTT', '6.1.9'],
    });
    expect(readMarkdown(answer.text)).toContain('SH_STA_MORTT, 6.1.9');
  });

  it('that are targets are named with their indicators', async () => {
    const sentence = '"6.2" is a target, and its indicator is 6.2.1.';
    const { message, reason } = await refuse({ areas: ['Kenya'], series: ['6.2'] });
    expect([reason, message]).toEqual(['unknown_series', sentence]);
    const answer = await ask({ areas: ['Kenya'], latest_only: true, series: ['3.1.1', '6.2'] });
    expect(answer.data.unknown_series).toEqual(['6.2']);
    expect(readMarkdown(answer.notice)).toContain(sentence);
    const both = await refuse({ areas: ['Kenya'], series: ['6.2', 'NO_SUCH'] });
    expect(both.message).toBe(`${sentence} The source lists no series or indicator "NO_SUCH".`);
  });

  it('that nobody has a figure for are an answer, and nothing is asked of the source', async () => {
    readsOfSeries();
    const answer = await ask({ areas: ['Kenya'], series: ['ER_MRN_MARIN', 'SG_POV_DOM'] });
    expect(answer.data).toMatchObject({
      missing: [],
      missing_total: 0,
      outcome: 'no_data',
      rows: [],
      series: [],
      total: 0,
    });
    expect(answer.data.series_without_data).toEqual([
      {
        code: 'ER_MRN_MARIN',
        indicator: '14.5.1',
        same_indicator: [
          {
            code: 'ER_MRN_MPA',
            title:
              'Average proportion of Marine Key Biodiversity Areas (KBAs) covered by protected areas',
          },
        ],
        state: 'no_data',
        title: 'Coverage of protected areas in relation to marine areas (Exclusive Economic Zones)',
      },
      {
        code: 'SG_POV_DOM',
        indicator: null,
        same_indicator: [],
        source_note:
          'This series has been retired following the 2020 Revision of the SDG Global Indicator Framework.',
        state: 'retired',
        title:
          'Proportion of domestically generated resources allocated by the government directly to poverty reduction programmes',
      },
    ]);
    expect(answer.notice).toContain(
      'The source lists ER_MRN_MARIN and SG_POV_DOM and publishes no observation for any place.',
    );
    expect(readsOfSeries()).toEqual([]);
  });

  it('that nobody has a figure for stand beside the figures of the others', async () => {
    const answer = await ask({
      areas: ['Kenya', 'Nauru'],
      latest_only: true,
      series: ['ER_MRN_MARIN', 'SI_POV_NAHC'],
    });
    expect(answer.data).toMatchObject({ outcome: 'ok', total: 1 });
    expect(answer.data.series_without_data.map(({ code }) => code)).toEqual(['ER_MRN_MARIN']);
    // Not repeated among the places without a figure.
    expect(answer.data.missing.map(({ m49, series }) => [series, m49])).toEqual([
      ['SI_POV_NAHC', '520'],
    ]);
  });

  it('are listed to pick from when a number stands for too many', async () => {
    readsOfSeries();
    const answer = await ask({
      areas: ['Kenya', 'Atlantis'],
      limit: 1,
      offset: 3,
      series: ['3.1.1', '1.5.1', 'ER_MRN_MARIN', 'NO_SUCH'],
    });
    expect(answer.data).toMatchObject({
      deferred_series: ['SH_STA_MORT'],
      lines: [],
      missing: [],
      outcome: 'choose_series',
      rows: [],
      series: [],
      total: 0,
      unknown_series: ['NO_SUCH'],
      unresolved_areas: [{ candidates: [], input: 'Atlantis', reason: 'unknown' }],
    });
    // The list is whole, whatever page was asked for.
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(answer.data.options).toHaveLength(10);
    expect(answer.data.options[3]).toEqual({
      code: 'VC_DSR_MTMP',
      indicator: '1.5.1',
      title: 'Number of deaths and missing persons attributed to disasters per 100,000 population',
    });
    expect(answer.data.series_without_data.map(({ code }) => code)).toEqual(['ER_MRN_MARIN']);
    expect(answer.notice).toMatch(/Nothing was read, .* 1\.5\.1 has 10\./);
    expect(answer.notice).toContain('Send SH_STA_MORT again with them.');
    expect(readsOfSeries()).toEqual([]);
  });

  it('can be sent as the codes of that list', async () => {
    const answer = await ask({
      areas: ['Kenya'],
      latest_only: true,
      series: ['VC_DSR_MTMP', 'VC_DSR_MISS'],
    });
    expect(valuesOf(answer)).toEqual([
      [2025, 1.180202638],
      [2025, 1],
    ]);
  });
});

describe('the places asked for', () => {
  shareTools(PUBLISHED);

  const CHILD = { latest_only: true, series: ['SH_DYN_MORT'] };

  it('are read once each and in that order, and those under another name are listed', async () => {
    const answer = await ask({ ...CHILD, areas: ['Nauru', 'ken', '', 'Kenya', '0404', 'Naoero'] });
    expect(answer.data.rows.map(({ area, value }) => [area, value])).toEqual([
      ['Naoero', 8.261405741],
      ['Kenya', 38.84781015],
    ]);
    expect(answer.data.resolved_areas).toEqual([
      { input: 'Nauru', m49: '520', name: 'Naoero' },
      { input: 'ken', m49: '404', name: 'Kenya' },
      { input: '0404', m49: '404', name: 'Kenya' },
    ]);
  });

  it('that cannot be settled are listed with what they could mean', async () => {
    const answer = await ask({ ...CHILD, areas: ['Kenya', 'Congo', 'Atlantis'] });
    expect(answer.data.total).toBe(1);
    const unresolved = answer.data.unresolved_areas.map(({ candidates, input, reason }) => [
      input,
      reason,
      candidates.map(({ m49 }) => m49),
    ]);
    expect(unresolved).toEqual([
      ['Congo', 'ambiguous', ['178', '180']],
      ['Atlantis', 'unknown', []],
    ]);
  });

  it.each([
    ['curly apostrophe', 'C\u{f4}te d\u{2019}Ivoire', '384'],
    ['decomposed accent', 'Co\u{302}te d\u{2019}Ivoire', '384'],
    ['plain spelling', "Cote d'Ivoire", '384'],
    ['dash for a hyphen', 'Guinea\u{2013}Bissau', '624'],
    ['non-breaking space', 'South\u{a0}Africa', '710'],
    ['leading article', 'the Netherlands', '528'],
  ])('are found with a %s', async (_, area, m49) => {
    const answer = await ask({ ...CHILD, areas: [area] });
    expect(only(answer.data.missing)).toMatchObject({ m49, reason: 'no_data' });
  });

  it.each(['Polynesia', 'polynesia', '61', ' Polynesia\u{a0}'])(
    'are the countries of the group %j too, and not the group itself',
    async (group) => {
      const answer = await ask({ ...CHILD, areas: ['Kenya'], members_of: group });
      expect(answer.data.rows.map(({ m49 }) => m49)).toEqual(['404']);
      const codes = answer.data.missing.map(({ m49 }) => m49);
      // Samoa, Tonga and Tuvalu.
      expect(codes).toEqual(expect.arrayContaining(['882', '776', '798']));
      expect(codes).not.toContain('61');
    },
  );

  it('are only those of the list when the group is blank', async () => {
    const answer = await ask({ ...CHILD, areas: ['Kenya'], members_of: '  ' });
    expect(answer.data).toMatchObject({ missing_total: 0, total: 1 });
  });
});

describe('a place without a figure', () => {
  shareTools(PUBLISHED);

  it('is named with the reason, the years there are and the words of the source', async () => {
    const answer = await ask({
      areas: ['Nauru', 'Kenya'],
      series: ['AG_PRD_FIESMSN', 'EN_WWT_TREAT_SF'],
      start_year: 2023,
    });
    expect(answer.data).toMatchObject({ missing_total: 4, outcome: 'no_data', total: 0 });
    expect(answer.data.missing).toEqual([
      {
        area: 'Naoero',
        m49: '520',
        reason: 'no_value_in_years',
        series: 'AG_PRD_FIESMSN',
        source_note: 'NaN = A figure was not provided',
        years_available: { first_year: 2020, last_year: 2022 },
      },
      { area: 'Kenya', m49: '404', reason: 'no_data', series: 'AG_PRD_FIESMSN' },
      { area: 'Naoero', m49: '520', reason: 'no_data', series: 'EN_WWT_TREAT_SF' },
      {
        area: 'Kenya',
        m49: '404',
        reason: 'no_data',
        series: 'EN_WWT_TREAT_SF',
        source_note: 'Value not available or reported.',
      },
    ]);
    expect(answer.notice).toContain('No figure was found.');
    expect(answer.notice).toMatch(/no_data, call sdg_get_area_profile with that place/);
  });

  it.each([
    [{ start_year: 2023 }, 'from 2023 on'],
    [{ end_year: 1990 }, 'up to 1990'],
    [{ end_year: 2014, start_year: 2006 }, 'from 2006 to 2014'],
    [{ start_year: 2027 }, 'from 2027 on'],
    [{ years: [2023, 2000] }, 'for 2000 and 2023'],
  ])('in the years %o is told from one without any', async (years, span) => {
    const answer = await ask({ areas: ['Kenya'], series: ['SI_POV_NAHC'], ...years });
    expect(only(answer.data.missing)).toEqual({
      area: 'Kenya',
      m49: '404',
      reason: 'no_value_in_years',
      series: 'SI_POV_NAHC',
      years_available: { first_year: 1992, last_year: 2022 },
    });
    expect(answer.notice).toContain(`No value is published ${span}.`);
  });

  it('names a period to send only where exact years were asked for', async () => {
    const poverty = { areas: ['Kenya'], series: ['SI_POV_NAHC'] };
    const advice = 'To see those between, send start_year and end_year in place of years.';
    const exact = await ask({ ...poverty, years: [1990, 2000] });
    expect(exact.notice).toContain(advice);
    const between = await ask({ ...poverty, end_year: 2000, start_year: 1990 });
    expect(between.data.rows.map((row) => row.year)).toEqual([1992, 1994, 1997]);
    const later = await ask({ ...poverty, start_year: 2023 });
    expect(later.notice).not.toContain(advice);
  });
});

describe('a series over other sources', () => {
  const hosts = renewTools(PUBLISHED);

  it('is in the list without data with all others of its number when nobody has any', async () => {
    hosts.sources.coverage = hosts.sources.coverage.replace(
      / *<common:Value>ER_MRN_MPA<.*\r?\n/,
      '',
    );
    const answer = await ask({ areas: ['Kenya'], series: ['14.5.1'] });
    expect(answer.data.outcome).toBe('no_data');
    expect(answer.data.series_without_data.map(({ code }) => code).toSorted()).toEqual([
      'ER_MRN_MARIN',
      'ER_MRN_MPA',
      'ER_MRN_TOTL',
    ]);
    expect(answer.data.series_without_data.flatMap((one) => one.same_indicator)).toEqual([]);
  });

  it('is served without a title when that could not be read', async () => {
    const series = 'ER_UNCLOS_IMPLE26';
    hosts.sources.disturb = (label) => (label.startsWith('report') ? DOWN : undefined);
    hosts.sources.rows = [writeFigure({ area: '404', series, value: 88 })];
    const answer = await ask({ areas: ['Kenya'], series: [series] }, { ms: 11 * SECOND });
    expect(only(answer.data.rows).value).toBe(88);
    expect(only(answer.data.series)).toMatchObject({
      code: series,
      indicator: null,
      metadata_urls: [],
      title: null,
    });
    expect(answer.text).toContain('(no title published)');
    expect(answer.text).toContain('Indicator: none');
  });
});
