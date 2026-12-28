/**
 * @fileoverview Tests for `sdg_search_indicators`: what the tool adds to the word search, on both
 * surfaces. The order of the matches is tested with the search index. The network is faked at `fetch`.
 * @module tests/mcp-server/tools/definitions/search-indicators.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { searchIndicatorsTool } from '@/mcp-server/tools/definitions/search-indicators.tool.js';
import type { Reply } from '../../../helpers/fake-host.js';
import { listMoreSeries } from '../../../helpers/listed-series.js';
import { missingFrom, readMarkdown } from '../../../helpers/surfaces.js';
import {
  answerOf,
  type CallOptions,
  refusalOf,
  renewTools,
  shareTools,
  type ToolHosts,
  useFakeTime,
} from '../../../helpers/tool-services.js';

const SECOND = 1_000;

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = { ms: 4 * SECOND };

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };

useFakeTime();

type Input = Parameters<typeof answerOf<typeof searchIndicatorsTool>>[1];
type Answer = Awaited<ReturnType<typeof answerOf<typeof searchIndicatorsTool>>>;

/** Every answer has to hold the same on both surfaces, so each is checked as it comes in. */
async function search(input: Input, options?: CallOptions): Promise<Answer> {
  const answer = await answerOf(searchIndicatorsTool, input, options);
  const { indicators, ...rest } = answer.data;
  expect(entriesIn(answer.text)).toEqual(indicators);
  expect(missingFrom(answer.text, rest)).toEqual([]);
  return answer;
}

const refuse = (input: Input, options?: CallOptions) =>
  refusalOf(searchIndicatorsTool, input, options);

/** The indicators as the markdown tells them, one per heading. */
function entriesIn(text: string) {
  return text
    .split(/^### /m)
    .slice(1)
    .map((block) => {
      const [heading = '', ...lines] = block.split('\n');
      const [, indicator, title] = /^(\S+) (.*)$/.exec(readMarkdown(heading)) ?? [];
      const facts = readMarkdown(lines.find((line) => line.startsWith('Goal ')) ?? '');
      const [, goal, target] = /^Goal (\d+), target ([\w.]+)/.exec(facts) ?? [];
      const listIn = (label: string) =>
        new RegExp(` · ${label} ([^·]+)`).exec(facts)?.[1]?.trim().split(', ') ?? [];
      return {
        indicator,
        title,
        goal: Number(goal),
        target,
        also_listed_as: listIn('also listed as'),
        matched_on: listIn('matched on'),
        series: lines
          .filter((line) => line.startsWith('- '))
          .map((line) => {
            const [, code = '', name = '', state, matched] =
              /^- \*\*(.+?)\*\* (.*?) · (\w+)( · matched)?$/.exec(line) ?? [];
            return {
              code: readMarkdown(code),
              title: readMarkdown(name),
              matched: matched !== undefined,
              state,
            };
          }),
        metadata_urls: lines
          .filter((line) => line.startsWith('Official definition: '))
          .flatMap((line) => Array.from(line.matchAll(/\]\(<([^>]+)>\)/g), ([, url]) => url)),
      };
    });
}

const numbersOf = ({ data }: Answer) => data.indicators.map(({ indicator }) => indicator);

/** The one indicator of an answer. */
function onlyIndicator({ data }: Answer) {
  const [entry, ...others] = data.indicators;
  if (!entry || others.length > 0) throw new Error('The answer does not have one indicator.');
  return entry;
}

/** The notice as its reader sees it. */
const noticeOf = ({ notice }: Answer) => readMarkdown(notice);

/** Every indicator of a search, in order, read page by page. */
async function walk(input: Input, limit: number) {
  const pages: string[][] = [];
  let offset: number | undefined = 0;
  while (offset !== undefined) {
    const page: Answer = await search({ ...input, limit, offset });
    pages.push(numbersOf(page));
    offset = page.data.next_offset;
  }
  return pages;
}

const newRequests = ({ sources }: ToolHosts) => sources.news().map((label) => label.split(' ')[0]);

const GOAL_6 = [
  '6.1.1',
  '6.2.1',
  '6.3.1',
  '6.3.2',
  '6.4.1',
  '6.4.2',
  '6.5.1',
  '6.5.2',
  '6.6.1',
  '6.a.1',
  '6.b.1',
];

describe('an indicator that is found', () => {
  const hosts = shareTools([]);
  beforeAll(() => listMoreSeries(hosts.sources));

  it('refuses punctuation and empty folds before lookup', async () => {
    for (const query of [
      '!!!',
      '—',
      '?!',
      '\u0301',
      'ʼ',
      ...[500, 1001].map((size) => `${'!'.repeat(size)}water`),
    ]) {
      const error = await refuse({ query });
      expect(error.reason).toBe('empty_query');
      expect(error.text).toContain('word or code');
      expect(error.recovery).toContain('omit query');
    }
    expect(hosts.sources.news()).toEqual([]);
    const cut = await search({ query: `${'! '.repeat(249)}water` });
    expect(cut.data.total).toBe(0);
    expect(cut.notice).toContain('500 characters');
  });

  it('discloses both limits alongside a past-end notice', async () => {
    const words = Array.from({ length: 40 }, (_, i) => `zzq${i}`).join(' ');
    const query = `${`water ${words}`.padEnd(500)}SECRET_SUFFIX`;
    const answer = await search({ query, offset: 5000 });
    for (const surface of [answer.notice, answer.text]) {
      expect(surface).toContain('500 characters');
      expect(surface).toContain('40 distinct terms');
      expect(surface).toContain('zzq39');
      expect(surface).toContain('past the last');
      expect(surface).not.toContain('SECRET');
    }
    expect(answer.data.unmatched_words).not.toContain('zzq39');
  });

  it('has its number, titles, series and official definition', async () => {
    const answer = await search({ query: '6.1.1' });
    expect(answer.data).toEqual({
      indicators: [
        {
          also_listed_as: [],
          goal: 6,
          indicator: '6.1.1',
          matched_on: ['indicator'],
          metadata_urls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-01-01.pdf'],
          series: [
            {
              code: 'SH_H2O_SAFE',
              matched: false,
              state: 'published',
              title: 'Proportion of population using safely managed drinking water services',
            },
          ],
          target: '6.1',
          title: 'Proportion of population using safely managed drinking water services',
        },
      ],
      total: 1,
      unmatched_words: [],
    });
    expect(readMarkdown(answer.text)).toContain('1 of 1 indicators.');
  });

  it('has every published series, and the other numbers of the same measure', async () => {
    const entry = onlyIndicator(await search({ query: '1.5.1' }));
    expect(entry.also_listed_as).toEqual(['11.5.1', '13.1.1']);
    expect(entry.series.map(({ code }) => code).toSorted()).toEqual([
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
    ]);
  });

  it('has a link to each of its official definitions', async () => {
    const entry = onlyIndicator(await search({ query: '1.1.1' }));
    expect(entry.metadata_urls).toEqual([
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-01-01a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-01-01b.pdf',
    ]);
  });

  it('is still listed when the source has no series for it', async () => {
    // The excerpt of the catalogue has none for 6.b.1.
    const answer = await search({ query: '6.b.1' });
    expect(onlyIndicator(answer)).toMatchObject({ indicator: '6.b.1', series: [] });
  });

  it('marks the series that a code or a word names, and says where the query met it', async () => {
    const byCode = onlyIndicator(await search({ query: 'sp_acs_bsrvh2o' }));
    expect(byCode).toMatchObject({ indicator: '1.4.1', matched_on: ['series'] });
    expect(byCode.series).toEqual([
      {
        code: 'SP_ACS_BSRVSAN',
        matched: false,
        state: 'published',
        title: 'Proportion of population using basic sanitation services',
      },
      {
        code: 'SP_ACS_BSRVH2O',
        matched: true,
        state: 'published',
        title: 'Proportion of population using basic drinking water services',
      },
    ]);

    // Malaria is in the titles of one series and one indicator, and in the text of target 3.3.
    const byWord = await search({ query: 'malaria' });
    expect(byWord.data.total).toBe(5);
    expect(byWord.data.indicators[0]).toMatchObject({
      indicator: '3.3.3',
      matched_on: ['series', 'indicator', 'target'],
      series: [{ code: 'SH_STA_MALR', matched: true }],
    });
    expect(byWord.data.indicators.slice(1).map(({ matched_on }) => matched_on)).toEqual([
      ['target'],
      ['target'],
      ['target'],
      ['target'],
    ]);
  });

  it('says that it was found by another wording', async () => {
    const { data, notice } = await search({ query: 'domestic violence' });
    expect(data.indicators[0]).toMatchObject({ goal: 5, target: '5.2' });
    expect(data.indicators[0]?.matched_on).toContain('synonym');
    expect(notice).toBe('');
  });
});

describe('a call without a query', () => {
  const hosts = shareTools([]);
  beforeAll(() => listMoreSeries(hosts.sources));

  it('lists all indicators in the order of the framework, ten at a time', async () => {
    const answer = await search({});
    expect(answer.data).toMatchObject({ next_offset: 10, total: 251, unmatched_words: [] });
    expect(numbersOf(answer)).toEqual([
      '1.1.1',
      '1.2.1',
      '1.2.2',
      '1.3.1',
      '1.4.1',
      '1.4.2',
      '1.5.1',
      '1.5.2',
      '1.5.3',
      '1.5.4',
    ]);
    expect(answer.data.indicators.every(({ matched_on }) => matched_on.length === 0)).toBe(true);
    expect(answer.text).toContain('10 of 251 indicators. Next page: offset 10.');
    expect(answer.notice).toBe('');
  });

  it('lists a goal', async () => {
    const answer = await search({ goal: 6, limit: 20 });
    expect(numbersOf(answer)).toEqual(GOAL_6);
    expect(answer.data.total).toBe(11);
    expect(answer.data).not.toHaveProperty('next_offset');
  });

  it('lists a target, and the same with its own goal beside it', async () => {
    expect(numbersOf(await search({ target: '6.3' }))).toEqual(['6.3.1', '6.3.2']);
    expect(numbersOf(await search({ goal: 6, target: '6.3' }))).toEqual(['6.3.1', '6.3.2']);
  });

  it.each([{ query: '' }, { query: ' \n', target: '  ' }, { query: '', target: '' }])(
    'takes the blank inputs of %o as left out',
    async (input) => {
      const answer = await search(input);
      expect(answer.data.total).toBe(251);
      expect(numbersOf(answer)[0]).toBe('1.1.1');
      expect(answer.notice).toBe('');
    },
  );
});

describe('a target', () => {
  const hosts = shareTools([]);
  beforeAll(() => listMoreSeries(hosts.sources));

  it.each([
    ' 6.1 ',
    'Target 6.1',
    'target 6.1',
    'SDG 6.1',
    'SDG target 6.1',
    'Target 6.1:',
    '6.1.',
    '6.1:',
    '(6.1)',
    '"6.1"',
    '\u{201C}6.1\u{201D}',
    'Target\u{A0}6.1',
  ])('pasted as "%s" is target 6.1', async (target) => {
    expect(numbersOf(await search({ target }))).toEqual(['6.1.1']);
  });

  it('may have its letter in either case', async () => {
    expect(numbersOf(await search({ target: '6.A' }))).toEqual(['6.a.1']);
  });

  it('that does not exist is refused, with the way to find one', async () => {
    const refusal = await refuse({ target: '99.9' });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      reason: 'unknown_target',
      recovery: 'Call sdg_list_reference with topic targets to see the valid target numbers.',
    });
    expect(refusal.message).toContain('"99.9"');
    expect(refusal.text).toContain('"99.9"');
    expect(refusal.text).toContain(refusal.recovery);
  });

  it.each(['6.1.1', 'Indicator 6.1.1'])(
    'given as the indicator "%s" is refused with both ways to send it',
    async (target) => {
      const refusal = await refuse({ target });
      expect(refusal.reason).toBe('unknown_target');
      expect(refusal.message).toContain('is an indicator of target 6.1');
      expect(refusal.message).toMatch(/\bquery\b.*\b6\.1 in target/);
    },
  );

  it.each(['6', 'clean water', '__proto__'])('given as "%s" is refused', async (target) => {
    const refusal = await refuse({ target });
    expect(refusal.reason).toBe('unknown_target');
    expect(refusal.message).toContain(`"${target}"`);
  });

  it('of another goal than the one sent leaves nothing, and the notice says why', async () => {
    const answer = await search({ goal: 5, query: 'water', target: '6.1' });
    expect(answer.data).toMatchObject({ indicators: [], total: 0, unmatched_words: [] });
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(answer.notice).toContain('Target 6.1 belongs to goal 6, not to goal 5');
  });
});

describe('a query', () => {
  const hosts = shareTools([]);
  beforeAll(() => listMoreSeries(hosts.sources));

  it('can be sent as topic, its name in the profile of a place', async () => {
    const input: Record<string, unknown> = { topic: '6.1.1' };
    expect(numbersOf(await search(input as Input))).toEqual(['6.1.1']);
  });

  it.each([
    ['\u{201C}6.1.1\u{201D}', '6.1.1'],
    ['Indicator 6.1.1:', '6.1.1'],
    ['(SH_H2O_SAFE)', 'SH_H2O_SAFE'],
    ['women\u{2019}s \u{201C}anaemia\u{201D}', "women's anaemia"],
    ['under\u{2013}five mortality', 'under-five mortality'],
    ['mal\u{E1}ria', 'malaria'],
    ['mala\u{301}ria', 'malaria'],
    ['  Clean\u{A0}Water?\n', 'clean water'],
  ])('pasted as "%s" finds what "%s" finds', async (pasted, plain) => {
    const [found, expected] = [await search({ query: pasted }), await search({ query: plain })];
    expect(expected.data.total).toBeGreaterThan(0);
    expect(found.data).toEqual(expected.data);
  });

  it('with an amount of dollars per day finds the poverty line, and no word is missing', async () => {
    const answer = await search({ query: 'less than 2.15 dollars per day' });
    expect(onlyIndicator(answer)).toMatchObject({ goal: 1, indicator: '1.1.1' });
    expect(answer.data.unmatched_words).toEqual([]);
    expect(answer.text).not.toContain('Words nothing here is about');
    expect(answer.notice).toBe('');
    const inPart = await search({ query: '$2.15 a day zxqv' });
    expect(inPart.data.unmatched_words).toEqual(['zxqv']);
  });

  it('names the words that nothing has, beside what the others find', async () => {
    const answer = await search({ query: 'malaria zxqv' });
    expect(answer.data).toMatchObject({ total: 5, unmatched_words: ['zxqv'] });
    expect(answer.text).toContain('Words nothing here is about: zxqv');
    expect(answer.notice).toBe('');
  });

  it('whose words the source does not use says so and what to try', async () => {
    const answer = await search({ query: 'zxqv blorp' });
    expect(answer.data).toMatchObject({
      indicators: [],
      total: 0,
      unmatched_words: ['zxqv', 'blorp'],
    });
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(answer.text).toContain('0 of 0 indicators.');
    expect(answer.notice).toMatch(/does not use these words.*broader term.*topic goals/);
    expect(answer.notice).not.toContain('Did you mean');
  });

  it.each([
    ['malaira', '"malaria"'],
    ['unemploymnet', '"unemployment"'],
    ['maternel mortalty', '"maternal mortality"'],
  ])('that is misspelt, "%s", asks whether %s was meant', async (query, meant) => {
    const answer = await search({ query });
    expect(readMarkdown(answer.notice)).toContain(`Did you mean ${meant}?`);
  });

  it('that is misspelt in part finds the rest and asks the same', async () => {
    const answer = await search({ query: 'malaira deaths' });
    expect(answer.data.total).toBeGreaterThan(0);
    expect(answer.data.unmatched_words).toEqual(['malaira']);
    expect(readMarkdown(answer.notice)).toBe('Did you mean "malaria deaths"?');
  });

  it.each(['how many of the', '2030'])('without a subject, "%s", asks for one', async (query) => {
    const answer = await search({ query });
    expect(answer.data).toMatchObject({ indicators: [], total: 0, unmatched_words: [] });
    expect(answer.notice).toMatch(/no word to search for.*topic goals/);
    expect(answer.notice).not.toContain('does not use these words');
  });

  it('with an unknown code shows it as it was typed', async () => {
    const answer = await search({ query: 'zz_not_*real*' });
    expect(answer.data.unmatched_words).toEqual(['zz_not_*real']);
    expect(readMarkdown(answer.text)).toContain('Words nothing here is about: zz_not_*real');
    expect(answer.text).not.toContain('_*real');
  });

  it.each([
    ['6.1.9', 'There is no indicator 6.1.9.', ['6.1.1']],
    ['6.3.7', 'There is no indicator 6.3.7.', ['6.3.1', '6.3.2']],
    ['6.9', 'There is no target 6.9.', ['6.1', '6.2', '6.3', '6.4', '6.5', '6.6', '6.a', '6.b']],
    ['6.9.1', 'There is no indicator 6.9.1.', ['6.1', '6.6', '6.b']],
    ['goal 18', 'There is no goal 18.', ['from 1 to 17']],
    ['18.1.1', 'There is no indicator 18.1.1.', ['from 1 to 17']],
  ])('for %s, which does not exist, names the numbers near it', async (query, missing, near) => {
    const answer = await search({ query });
    expect(answer.data).toMatchObject({ indicators: [], total: 0 });
    expect(answer.notice).toContain(missing);
    const rest = answer.notice.replace(missing, '');
    for (const number of near) expect(rest).toContain(number);
    expect(answer.notice).not.toContain('does not use these words');
  });

  it('is searched within a goal or a target, and counted there', async () => {
    expect(numbersOf(await search({ query: 'drinking water' }))[0]).toBe('6.1.1');
    const answer = await search({ query: 'drinking water', target: '1.4' });
    expect(answer.data.total).toBe(1);
    expect(onlyIndicator(answer)).toMatchObject({
      indicator: '1.4.1',
      matched_on: ['series'],
      series: [
        { code: 'SP_ACS_BSRVSAN', matched: false },
        { code: 'SP_ACS_BSRVH2O', matched: true },
      ],
    });
  });

  it.each<[Input, string, string]>([
    [{ goal: 6, query: 'malaria' }, 'goal 6', 'goal 3'],
    [{ query: 'malaria', target: '3.4' }, 'target 3.4', 'goal 3'],
    [{ goal: 6, query: '1.1.1 and 14.5.1' }, 'goal 6', 'goals 1 and 14'],
    [{ goal: 6, query: 'ER_MRN_MARIN' }, 'goal 6', 'goal 14'],
  ])('that only %o excludes says where the matches are', async (input, filter, goals) => {
    const answer = await search(input);
    expect(answer.data).toMatchObject({ indicators: [], total: 0 });
    expect(answer.notice).toContain(`No indicator of ${filter} matches.`);
    expect(answer.notice).toContain(`matches in ${goals}.`);
    expect(answer.notice).not.toContain('past the last');
  });

  it('that nothing matches does not blame the filter', async () => {
    const answer = await search({ goal: 6, query: 'zxqv' });
    expect(answer.notice).toContain('does not use these words');
    expect(answer.notice).not.toContain('filter');
  });
});

describe('a series without data', () => {
  const hosts = shareTools([]);
  beforeAll(() => listMoreSeries(hosts.sources));

  it('named by its code stands beside the published one of its indicator', async () => {
    const answer = await search({ query: 'ER_MRN_MARIN' });
    expect(onlyIndicator(answer)).toMatchObject({ indicator: '14.5.1', matched_on: ['series'] });
    // The source lists two more without data under 14.5.1, which were not asked for.
    expect(onlyIndicator(answer).series).toEqual([
      {
        code: 'ER_MRN_MPA',
        matched: false,
        state: 'published',
        title:
          'Average proportion of Marine Key Biodiversity Areas (KBAs) covered by protected areas',
      },
      {
        code: 'ER_MRN_MARIN',
        matched: true,
        state: 'no_data',
        title: 'Coverage of protected areas in relation to marine areas (Exclusive Economic Zones)',
      },
    ]);
    expect(noticeOf(answer)).toMatch(
      /ER_MRN_MARIN with no figure for any place\..*14\.5\.1: ER_MRN_MPA\./,
    );
  });

  it('that was retired has the reason of the source', async () => {
    const answer = await search({ query: 'AG_FLS_IDX' });
    expect(onlyIndicator(answer)).toMatchObject({ indicator: '12.3.1' });
    expect(onlyIndicator(answer).series).toContainEqual({
      code: 'AG_FLS_IDX',
      matched: true,
      state: 'retired',
      title: 'Global food loss index',
    });
    const notice = noticeOf(answer);
    expect(notice).toContain('This series code has been deprecated. Refer to code AG_FLS_INDEX.');
    expect(notice).toMatch(/12\.3\.1: AG_FOOD_WST and AG_FLS_INDEX\./);
  });

  it('that belongs to no indicator is named in the notice alone', async () => {
    const answer = await search({ query: 'SG_POV_DOM' });
    expect(answer.data).toMatchObject({ indicators: [], total: 0, unmatched_words: [] });
    const notice = noticeOf(answer);
    expect(notice).toContain('SG_POV_DOM');
    expect(notice).toContain(
      'This series has been retired following the 2020 Revision of the SDG Global Indicator Framework.',
    );
    expect(notice).toContain('no figure for any place');
    expect(notice).toContain('ties no indicator to it');
    expect(notice).not.toContain('does not use these words');
  });

  it('whose indicator has no other says so', async () => {
    const answer = await search({ query: 'EN_SCP_EZECO' });
    expect(onlyIndicator(answer)).toMatchObject({
      indicator: '14.2.1',
      series: [{ code: 'EN_SCP_EZECO', matched: true, state: 'no_data' }],
    });
    expect(noticeOf(answer)).toContain('Indicator 14.2.1 has no published series.');
  });

  it('is added where its title holds every word of the query', async () => {
    const answer = await search({ query: 'suicide' });
    expect(answer.data.indicators[0]).toMatchObject({
      indicator: '3.4.2',
      series: [
        { code: 'SH_STA_SCIDE', matched: true, state: 'published' },
        { code: 'SH_STA_SCIDEN', matched: true, state: 'no_data' },
      ],
    });
    expect(noticeOf(answer)).toMatch(/SH_STA_SCIDEN with no figure.*3\.4\.2: SH_STA_SCIDE\./);

    // "Number of deaths attributed to suicide" does not hold "rate".
    const other = await search({ query: 'suicide rate' });
    expect(other.data.indicators[0]?.series.map(({ code }) => code)).toEqual(['SH_STA_SCIDE']);
    expect(other.notice).toBe('');
  });

  it('leads to its indicator, after those that published titles lead to', async () => {
    const query = 'exclusive economic zones';
    const whole = await search({ limit: 251, query });
    // The four titles that hold all three words belong to these two indicators.
    expect(numbersOf(whole).slice(-2).toSorted()).toEqual(['14.2.1', '14.5.1']);
    const marine = whole.data.indicators.find(({ indicator }) => indicator === '14.5.1');
    expect(marine?.matched_on).toEqual(['series']);
    expect(marine?.series.map(({ code, matched }) => [code, matched]).toSorted()).toEqual([
      ['ER_MRN_MARIN', true],
      ['ER_MRN_MARINT', true],
      ['ER_MRN_MPA', false],
      ['ER_MRN_TOTL', true],
    ]);
    for (const code of ['ER_MRN_MARIN', 'ER_MRN_MARINT', 'ER_MRN_TOTL', 'EN_SCP_EZECO']) {
      expect(noticeOf(whole)).toContain(code);
    }

    const offset = numbersOf(whole).indexOf('14.5.1');
    expect(noticeOf(await search({ limit: 1, offset, query }))).toContain('ER_MRN_MARIN');
  });

  it('has the words of its title counted as matched when it is in the answer', async () => {
    const answer = await search({ limit: 251, query: 'exclusive economic zones' });
    expect(numbersOf(answer)).toContain('14.5.1');
    expect(answer.data.unmatched_words).toEqual([]);
  });
});

describe('the pages', () => {
  const hosts = shareTools([]);
  beforeAll(() => listMoreSeries(hosts.sources));

  it('hold every indicator once', async () => {
    const pages = await walk({}, 100);
    expect(pages.map(({ length }) => length)).toEqual([100, 100, 51]);
    const all = pages.flat();
    expect(new Set(all).size).toBe(251);
    expect([all[0], all.at(-1)]).toEqual(['1.1.1', '17.19.2']);
  });

  it('of a query hold every match once, in one order', async () => {
    const whole = numbersOf(await search({ limit: 251, query: 'malaria' }));
    const pages = await walk({ query: 'malaria' }, 2);
    expect(pages.map(({ length }) => length)).toEqual([2, 2, 1]);
    expect(pages.flat()).toEqual(whole);
  });

  it.each<[Input, number]>([
    [{ offset: 251 }, 251],
    [{ goal: 6, offset: 11 }, 11],
    [{ offset: 40, query: 'malaria' }, 5],
  ])('end before %o, and the notice says where', async (input, total) => {
    const answer = await search(input);
    expect(answer.data).toMatchObject({ indicators: [], total });
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(answer.notice).toContain(`offset ${input.offset} is past the last of the ${total} `);
  });

  it('serve the largest limit as it is', async () => {
    const answer = await search({ limit: 251 });
    expect(answer.data.indicators).toHaveLength(251);
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(answer.data).not.toHaveProperty('applied_limit');
    expect(answer.notice).toBe('');
  });

  it('lower a limit above it, and say so beside what else there is to say', async () => {
    const answer = await search({ limit: 252 });
    expect(answer.data.indicators).toHaveLength(251);
    expect(answer.data.applied_limit).toBe(251);
    expect(answer.notice).toMatch(/limit 252 .* 251 was applied/);

    const both = await search({ goal: 5, limit: 1_000_000, target: '6.1' });
    expect(both.data.applied_limit).toBe(251);
    expect(both.notice).toContain('belongs to goal 6');
    expect(both.notice).toMatch(/limit 1000000 .* 251 was applied/);
  });

  it('refuse a limit above the cap where the operator wants it so', async () => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
    vi.resetModules();
    try {
      const strict = await import('@/mcp-server/tools/definitions/search-indicators.tool.js');
      const refusal = await refusalOf(strict.searchIndicatorsTool, { limit: 252 });
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toContain('limit');
      expect(refusal.message).toContain('251');
      expect(strict.searchIndicatorsTool.input.safeParse({ limit: 251 }).success).toBe(true);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it.each([{ goal: 0 }, { goal: 18 }, { goal: 6.1 }, { limit: 0 }, { offset: -1 }])(
    'and filters refuse %o with the name of the input',
    async (input) => {
      const refusal = await refuse(input);
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toContain(Object.keys(input)[0]);
    },
  );
});

describe('the source', () => {
  const hosts = renewTools([]);
  beforeEach(() => listMoreSeries(hosts.sources));

  it('is asked for its catalogue once, for all searches', async () => {
    await search({ query: 'clean water' });
    expect(newRequests(hosts)).toEqual(['version', 'structure', 'coverage', 'report']);
    await search({ goal: 3, query: 'malaria' });
    await search({});
    expect(newRequests(hosts)).toEqual([]);
  });

  it('is not asked when the input settles the answer', async () => {
    await refuse({ query: 'water', target: '99.9' });
    await search({ goal: 5, target: '6.1' });
    expect(newRequests(hosts)).toEqual([]);
  });

  it('that is down is reported as something to try again', async () => {
    hosts.sources.disturb = () => DOWN;
    const refusal = await refuse({ query: 'clean water' }, RETRIES);
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'upstream_unavailable',
      recovery:
        'UNdata is not answering right now. Wait a minute and send the same call again; sdg_list_reference with topic goals or areas still works.',
      retryable: true,
    });
    expect(refusal.text).toContain(refusal.recovery);
  });

  it('that never answers ends the call within its time limit', async () => {
    hosts.sources.disturb = () => 'hang';
    const refusal = await refuse({ query: 'clean water' }, { ms: 55 * SECOND });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      reason: 'upstream_timeout',
      recovery: 'Wait a few seconds and send the same call again.',
      retryable: true,
    });
  });

  it('that asks for a pause passes its length on', async () => {
    hosts.sources.disturb = () => ({ headers: { 'Retry-After': '120' }, status: 429 });
    const refusal = await refuse({ query: 'clean water' }, RETRIES);
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      reason: 'upstream_rate_limited',
      retryable: true,
      retryAfter: 120,
    });
    expect(refusal.recovery).toContain('retryAfter');
  });

  it('is no longer waited for once the caller cancels', async () => {
    const controller = new AbortController();
    hosts.sources.disturb = () => 'hang';
    setTimeout(() => controller.abort(new Error('The user pressed stop.')), SECOND);
    const refusal = await refuse(
      { query: 'clean water' },
      { ms: SECOND, signal: controller.signal },
    );
    expect(refusal.code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(refusal.message).toContain('The user pressed stop.');
    expect(refusal.reason).toBeUndefined();
    expect(hosts.sources.asked.every(({ signal }) => signal.aborted)).toBe(true);
  });

  it('gives title and number of a series outside its code list in a report', async () => {
    const entry = onlyIndicator(await search({ query: 'ER_UNCLOS_IMPLE26' }));
    expect(entry.indicator).toBe('14.c.1');
    expect(entry.series).toContainEqual(
      expect.objectContaining({ code: 'ER_UNCLOS_IMPLE26', matched: true, state: 'published' }),
    );
  });

  it('that cannot tell the indicator of a published series leaves a reason, not a blank answer', async () => {
    hosts.sources.disturb = (label) => (label.startsWith('report') ? DOWN : undefined);
    const answer = await search({ query: 'ER_UNCLOS_IMPLE26' }, { ms: 11 * SECOND });
    expect(answer.data).toMatchObject({ indicators: [], total: 0 });
    expect(noticeOf(answer)).toContain('ER_UNCLOS_IMPLE26');
  });
});
