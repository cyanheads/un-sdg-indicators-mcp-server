/**
 * @fileoverview Tests for `sdg_list_reference`: each topic whole and in pages, what a filter finds the
 * way people type it, and which topics need no answer from the source. The network is faked at `fetch`.
 * @module tests/mcp-server/tools/definitions/list-reference.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import { listReferenceTool } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import type { Reply } from '../../../helpers/fake-host.js';
import { missingFrom, readMarkdown } from '../../../helpers/surfaces.js';
import {
  type Answer,
  answerOf,
  type CallOptions,
  refusalOf,
  renewTools,
  shareTools,
  useFakeTime,
} from '../../../helpers/tool-services.js';

const SECOND = 1_000;

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = { ms: 4 * SECOND };

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };

const BUNDLED = ['goals', 'targets', 'areas', 'area_groups'] as const;
const LIVE = ['breakdowns', 'codes', 'about'] as const;

const NO_MATCH = 'No match for the filter. Try one word, or drop the filter to see the whole list.';

useFakeTime();

type Input = Parameters<typeof answerOf<typeof listReferenceTool>>[1];
type Listing = Answer<typeof listReferenceTool.output._output>;

/** Every answer has to hold the same on both surfaces, so each is checked as it comes in. */
async function list(input: Input, options?: CallOptions): Promise<Listing> {
  const answer = await answerOf(listReferenceTool, input, options);
  expect(missingFrom(answer.text, answer.data)).toEqual([]);
  return answer;
}

const refuse = (input: Input, options?: CallOptions) =>
  refusalOf(listReferenceTool, input, options);

const codesOf = ({ data }: Listing) => data.rows.map(({ code }) => code);

/** The one entry with this code. */
function rowOf({ data }: Listing, code: string) {
  const [row, ...others] = data.rows.filter((entry) => entry.code === code);
  if (!row || others.length > 0) throw new Error(`There is no single entry ${code}.`);
  return row;
}

describe('a topic', () => {
  shareTools([]);

  it('goals has the 17 goals in order, as a list that names each by its number', async () => {
    const answer = await list({ topic: 'goals' });
    expect(codesOf(answer)).toEqual(Array.from({ length: 17 }, (_, index) => String(index + 1)));
    expect(answer.data.rows[5]).toEqual({
      code: '6',
      label: 'Ensure availability and sustainable management of water and sanitation for all',
    });
    expect(answer.text).toContain('**goals**: 17 of 17 entries.');
    expect(answer.text).toContain(
      '- `6` Ensure availability and sustainable management of water and sanitation for all',
    );
    expect(answer.notice).toBe('');
  });

  it('targets has all 169, each under its goal', async () => {
    const answer = await list({ limit: 1_000, topic: 'targets' });
    expect(answer.data.total).toBe(169);
    expect(rowOf(answer, '6.1')).toEqual({
      code: '6.1',
      label:
        'By 2030, achieve universal and equitable access to safe and affordable drinking water for all',
      parent: '6',
    });
    expect(rowOf(answer, '6.a').parent).toBe('6');
  });

  it('areas has all 406 places, a country with its ISO codes', async () => {
    const answer = await list({ limit: 1_000, topic: 'areas' });
    expect(answer.data.total).toBe(406);
    expect(rowOf(answer, '404')).toEqual({
      code: '404',
      kind: 'country',
      label: 'Kenya',
      notes: 'ISO KE, KEN',
    });
    expect(rowOf(answer, '202')).toEqual({
      code: '202',
      kind: 'region',
      label: 'Sub-Saharan Africa',
    });
    expect(rowOf(answer, '199').kind).toBe('group');
    expect(answer.data.rows.filter(({ kind }) => kind === 'country')).toHaveLength(250);
  });

  it('area_groups has only what can be sent back as a group, with its size', async () => {
    const answer = await list({ limit: 1_000, topic: 'area_groups' });
    expect(rowOf(answer, '97')).toMatchObject({ label: 'European Union', notes: '27 countries' });
    expect(rowOf(answer, '1').notes).toBe('250 countries');
    // Three aggregates are published without a member list, and a country has none.
    for (const code of ['135', '514', '515', '404']) expect(codesOf(answer)).not.toContain(code);
    for (const { code, notes } of answer.data.rows) {
      const { data } = await answerOf(listReferenceTool, { group: code, topic: 'area_groups' });
      expect(`${data.total} countries`, code).toBe(notes);
    }
  });

  it('breakdowns has each dimension by the name the tools use, then its categories', async () => {
    const answer = await list({ limit: 1_000, topic: 'breakdowns' });
    expect(
      answer.data.rows.filter(({ kind }) => kind === 'dimension').map(({ code }) => code),
    ).toEqual([
      'sex',
      'age',
      'location',
      'wealth',
      'education',
      'occupation',
      'place',
      'category',
      'disability',
      'activity',
      'product',
    ]);
    expect(answer.data.rows.slice(1, 5)).toEqual([
      {
        code: '_T',
        kind: 'category',
        label: 'Both sexes or no breakdown by sex',
        notes: 'The overall figure. "Total" is accepted too.',
        parent: 'sex',
      },
      { code: 'F', kind: 'category', label: 'Female', parent: 'sex' },
      { code: 'M', kind: 'category', label: 'Male', parent: 'sex' },
      { code: '_U', kind: 'category', label: 'Unknown', parent: 'sex' },
    ]);
    expect(rowOf(answer, 'sex').notes).toContain('4 categories');
    // The one category that the source explains beyond its label.
    expect(rowOf(answer, 'CITY')).toMatchObject({ label: 'City', notes: 'Densely populated area' });
    // A code is sent back as it stands, so no character of it may be escaped.
    expect(answer.text).toContain('- `_T` ');
  });

  it('breakdowns lists no category of place, whose codes mean something else in each country', async () => {
    const answer = await list({ limit: 1_000, topic: 'breakdowns' });
    expect(answer.data.rows.filter(({ parent }) => parent === 'place')).toEqual([]);
    expect(answer.text).not.toContain('Custom code');
    expect(rowOf(answer, 'place').notes).toContain('sdg_query_data with place in breakdown');
  });

  it('codes has the natures in the words of the results, explained only where the source does', async () => {
    const answer = await list({ limit: 1_000, topic: 'codes' });
    const natures = answer.data.rows.filter(({ kind }) => kind === 'nature');
    expect(natures.map(({ code, label }) => [code, label])).toEqual([
      ['C', 'country data'],
      ['CA', 'country adjusted'],
      ['E', 'estimated'],
      ['G', 'global monitoring'],
      ['M', 'modelled'],
      ['N', 'not applicable (aggregate)'],
      ['_X', 'Not Available'],
    ]);
    expect(natures.filter(({ notes }) => notes === undefined).map(({ code }) => code)).toEqual([
      'CA',
      'G',
      'M',
    ]);
  });

  it('codes has the statuses and the units, and says which are never compared', async () => {
    const { data } = await list({ limit: 1_000, topic: 'codes' });
    const row = (kind: string, code: string) =>
      data.rows.find((entry) => entry.kind === kind && entry.code === code);
    expect(row('status', 'A')?.notes).toContain('Left out of results');
    expect(row('status', 'B')).toMatchObject({ label: 'Time series break' });
    expect(row('status', 'B')?.notes).toContain('series_break');
    expect(row('unit', 'PT')).toEqual({ code: 'PT', kind: 'unit', label: 'Percent' });
    expect(row('unit', 'CUR_LCU')?.notes).toContain('never ranked');
  });

  it('about has what the source holds, when it was read, its terms and how to cite it', async () => {
    const answer = await list({ topic: 'about' });
    const label = (code: string) => rowOf(answer, code).label;
    expect(label('observations')).toContain('2,928,581 observations');
    // Of the 60 listed series 8 have no figure, three of them retired. Two more have figures and are not listed.
    expect(label('series')).toBe(
      '54 series have figures. 8 more are listed with none for any place: 5 in state no_data and 3 retired.',
    );
    expect(label('places')).toMatch(/^67 /);
    expect(label('years')).toMatch(/^1963 to 2026\./);
    expect(label('release')).toBe(
      'Only the current release. Its structure is version 1.26, read from UNdata on 2026-12-23 at 12:00 UTC.',
    );
    expect(label('update_dates')).toContain('no update date for the database as a whole');
    expect(label('terms')).toContain('copied freely, duplicated and further distributed');
    expect(label('citation')).toContain('UNdata (https://data.un.org)');
    expect(label('independence')).toContain('independent of the United Nations');
    expect(answer.text).toContain('https://data.un.org/Host.aspx?Content=UNdataUse');
  });
});

describe('a filter', () => {
  it.each([
    ['one long word', '\u{FDFA}'.repeat(100_000)],
    ['many words', 'SI_POV_NAHC, '.repeat(50_000)],
  ])('of %s is read once, not once for each entry', async (_, filter) => {
    expect((await list({ filter, topic: 'areas' })).data.total).toBe(0);
  });

  shareTools([]);

  it.each([
    ['6.1', ['6.1']],
    // Not 8.10, and not 17.10 to 17.19.
    ['8.1', ['8.1']],
    ['8.10', ['8.10']],
    ['17.1', ['17.1']],
    ['6.A', ['6.a']],
    ['Target 6.1', ['6.1']],
    ['SDG 6.1', ['6.1']],
    ['goal 6', ['6.1', '6.2', '6.3', '6.4', '6.5', '6.6', '6.a', '6.b']],
  ])('finds the targets that %s names and no others', async (filter, codes) => {
    expect(codesOf(await list({ filter, topic: 'targets' }))).toEqual(codes);
  });

  it('takes no goal from 10 to 17 for goal 1', async () => {
    const answer = await list({ filter: 'Goal 1', topic: 'targets' });
    expect(codesOf(answer).slice(0, 7)).toEqual(['1.1', '1.2', '1.3', '1.4', '1.5', '1.a', '1.b']);
    expect(answer.data.rows.filter(({ parent }) => /^1\d$/.test(parent ?? ''))).toEqual([]);
  });

  it.each(['Target 6.1:', '6.1.', '(6.1)', '6.1,', '“6.1”', 'Target\u{A0}6.1'])(
    'finds a target whose number was pasted as %s',
    async (filter) => {
      expect(codesOf(await list({ filter, topic: 'targets' }))).toEqual(['6.1']);
    },
  );

  it.each(['goal 6', '6', 'SDG 6', 'Goal 6:'])('finds one goal for %s', async (filter) => {
    expect(codesOf(await list({ filter, topic: 'goals' }))).toEqual(['6']);
  });

  it('finds every entry with a word that starts so, in any case', async () => {
    // The targets with a word that starts with "water", hyphenated ones included.
    const found = ['3.3', '3.9', '6.1', '6.3', '6.4', '6.5', '6.6', '6.a', '6.b', '11.5', '12.4'];
    expect(codesOf(await list({ filter: 'water', topic: 'targets' }))).toEqual([...found, '15.8']);
    expect(codesOf(await list({ filter: 'WATE', topic: 'targets' }))).toEqual([...found, '15.8']);
    expect((await list({ filter: 'ater', topic: 'targets' })).data.total).toBe(0);
  });

  it('wants every one of its words', async () => {
    expect(codesOf(await list({ filter: 'drinking water', topic: 'targets' }))).toEqual(['6.1']);
    expect(codesOf(await list({ filter: 'water, drinking', topic: 'targets' }))).toEqual(['6.1']);
    expect((await list({ filter: 'water unicorns', topic: 'targets' })).data.total).toBe(0);
  });

  it.each([
    ["Côte d'Ivoire", '384'],
    ['Côte d\u{2019}Ivoire', '384'],
    ['Co\u{302}te d\u{2019}Ivoire', '384'],
    ['cote divoire', '384'],
    ['Ivory Coast', '384'],
    ['Guinea\u{2013}Bissau', '624'],
    ['Кения', '404'],
    ['KEN', '404'],
    ['404', '404'],
    ['Nauru', '520'],
  ])('finds one place for %s', async (filter, code) => {
    expect(codesOf(await list({ filter, topic: 'areas' }))).toEqual([code]);
  });

  it('puts the place it names before others that share the word', async () => {
    expect(codesOf(await list({ filter: 'Guinea', topic: 'areas' }))[0]).toBe('324');
    // Every place with the word in its French name, all but one of them called "Islands" here.
    for (const filter of ['\u{ce}les', 'I\u{302}LES', 'iles']) {
      const { data } = await list({ filter, topic: 'areas' });
      expect([data.total, data.rows.length]).toEqual([17, 17]);
      expect(data.rows.map(({ code }) => code)).toContain('876');
    }
    expect(codesOf(await list({ filter: 'UK', topic: 'areas' }))[0]).toBe('826');
    // Two places are called so.
    expect(codesOf(await list({ filter: 'Congo', topic: 'areas' })).slice(0, 2)).toEqual([
      '178',
      '180',
    ]);
  });

  it('takes the kind of an entry for one of its words', async () => {
    const { data } = await list({ filter: 'group', limit: 1_000, topic: 'areas' });
    expect(data.rows.length).toBeGreaterThan(3);
    expect(new Set(data.rows.map(({ kind }) => kind))).toEqual(new Set(['group']));
  });

  it.each(['age 15 to 24', '15-24', '15\u{2013}24', 'Y15T24', 'y15t24'])(
    'finds one age group for %s',
    async (filter) => {
      expect(codesOf(await list({ filter, topic: 'breakdowns' }))).toEqual(['Y15T24']);
    },
  );

  it('finds the total of each dimension by its code', async () => {
    const { data } = await list({ filter: '_T', topic: 'breakdowns' });
    // Ten of the eleven dimensions list categories.
    expect(data.rows.map(({ code }) => code)).toEqual(Array.from({ length: 10 }, () => '_T'));
    expect(new Set(data.rows.map(({ parent }) => parent)).size).toBe(10);
  });

  it('finds a dimension by the name the source gives it', async () => {
    const answer = await list({ filter: 'CUST_BREAKDOWN', topic: 'breakdowns' });
    expect(codesOf(answer)).toEqual(['place']);
  });

  it.each(['?', '\u{2014}', '" "'])(
    'of marks only (%s) matches nothing and says so',
    async (filter) => {
      const answer = await list({ filter, topic: 'goals' });
      expect(answer.data).toEqual({ notice: NO_MATCH, rows: [], topic: 'goals', total: 0 });
    },
  );

  it.each([...BUNDLED, ...LIVE])('that finds nothing in %s says what to try', async (topic) => {
    const answer = await list({ filter: 'unicorns', topic });
    expect(answer.data).toEqual({ notice: NO_MATCH, rows: [], topic, total: 0 });
    expect(answer.text).toContain(`**${topic}**: 0 of 0 entries.`);
    expect(answer.text).toContain(NO_MATCH);
  });

  it.each([
    ['areas', 'Hondruas', 'Honduras (M49 340)'],
    ['areas', 'C\u{F4}te d\u{2019}Ivore', "C\u{F4}te d'Ivoire (M49 384)"],
    ['area_groups', 'Central Amerca', 'Central America (M49 13); Middle Africa (M49 17)'],
  ] as const)('that misspells a place of %s, "%s", names it', async (topic, filter, place) => {
    const answer = await list({ filter, topic });
    expect(answer.data).toMatchObject({ rows: [], total: 0 });
    expect(readMarkdown(answer.notice)).toBe(
      `No match for the filter. Places with a similar name: ${place}.`,
    );
  });

  it('names no place that the topic does not list', async () => {
    const answer = await list({ filter: 'Hondruas', topic: 'area_groups' });
    expect(answer.notice).toBe(NO_MATCH);
  });

  it('that is blank, like a blank group, is none', async () => {
    const answer = await list({ filter: '  ', group: '', topic: 'goals' });
    expect(answer.data.total).toBe(17);
    expect(answer.notice).toBe('');
  });
});

describe('a group', () => {
  it('lists its countries, each under it', async () => {
    const answer = await list({ group: 'Central America', topic: 'area_groups' });
    expect(answer.data.rows.map(({ label }) => label)).toEqual([
      'Belize',
      'Costa Rica',
      'El Salvador',
      'Guatemala',
      'Honduras',
      'Mexico',
      'Nicaragua',
      'Panama',
    ]);
    expect(rowOf(answer, '484')).toEqual({
      code: '484',
      kind: 'country',
      label: 'Mexico',
      notes: 'ISO MX, MEX',
      parent: '13',
    });
    expect(answer.notice).toBe('');
  });

  it('that was sent under another name is named as the source has it', async () => {
    for (const group of ['SSA', '202', 'sub\u{2013}saharan africa']) {
      const answer = await list({ group, limit: 1, topic: 'area_groups' });
      expect(answer.notice).toBe('These are the countries of Sub-Saharan Africa (M49 202).');
    }
  });

  it('can be filtered', async () => {
    const answer = await list({ filter: 'guinea', group: 'SSA', topic: 'area_groups' });
    expect(answer.data.rows.map(({ label }) => label)).toEqual([
      'Guinea',
      'Equatorial Guinea',
      'Guinea-Bissau',
    ]);
  });

  it('is ignored with another topic, and the answer says so', async () => {
    const answer = await list({ group: 'SSA', topic: 'goals' });
    expect(answer.data.total).toBe(17);
    expect(answer.notice).toBe('group applies only to topic area_groups and was ignored.');
  });

  it.each([
    ['Kenya', '"Kenya" is Kenya (M49 404), which has no list of member countries.'],
    [
      '514',
      '"514" is Developed regions (Europe, Cyprus, Israel, Northern America, Japan, Australia & New Zealand) (M49 514), which has no list of member countries.',
    ],
    [
      'Micronesia',
      '"Micronesia" fits several places: Micronesia (Federated States of) (M49 583); Micronesia (M49 57).',
    ],
    ['Atlantis', '"Atlantis" matches no place that has data.'],
  ])('that has no countries is refused: %s', async (group, message) => {
    const refusal = await refuse({ group, topic: 'area_groups' });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      message,
      reason: 'unknown_group',
      recovery: 'Call sdg_list_reference with topic area_groups and no group to see the groups.',
    });
    expect(refusal.text).toContain(message);
    expect(refusal.text).toContain(refusal.recovery);
  });
});

describe('the pages', () => {
  shareTools([]);

  it('walk a topic to its end, each entry once', async () => {
    const codes: string[] = [];
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const answer: Listing = await list({ limit: 150, offset, topic: 'areas' });
      codes.push(...codesOf(answer));
      offset = answer.data.next_offset;
      expect(answer.text.includes('Next page: offset')).toBe(offset !== undefined);
    }
    expect(codes).toHaveLength(406);
    expect(new Set(codes).size).toBe(406);
  });

  it('have 100 entries unless asked for otherwise', async () => {
    const answer = await list({ topic: 'targets' });
    expect(answer.data.rows).toHaveLength(100);
    expect(answer.data).toMatchObject({ next_offset: 100, total: 169 });
    expect(answer.text).toContain('**targets**: 100 of 169 entries. Next page: offset 100.');
  });

  it.each([...BUNDLED, ...LIVE])('of %s fit into one at the largest limit', async (topic) => {
    const { data, notice } = await list({ limit: 1_000, topic });
    expect(data.rows).toHaveLength(data.total);
    expect(data.next_offset).toBeUndefined();
    expect(data).not.toHaveProperty('applied_limit');
    expect(notice).toBe('');
  });

  it.each([...BUNDLED, ...LIVE])('past the end of %s say how much there is', async (topic) => {
    const { data, notice } = await list({ offset: 1_000, topic });
    expect(data.rows).toEqual([]);
    expect(data.total).toBeGreaterThan(0);
    expect(data.next_offset).toBeUndefined();
    expect(notice).toBe(`offset 1000 is past the last of the ${data.total} entries.`);
  });

  it('serve a limit above the largest as the largest, and say so', async () => {
    const answer = await list({ limit: 1_001, topic: 'goals' });
    expect(answer.data).toMatchObject({ applied_limit: 1_000, total: 17 });
    expect(answer.notice).toBe(
      'limit 1001 is above the most this tool serves, so 1000 was applied.',
    );
  });

  it('refuse a limit above the largest where the operator wants it so', async () => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
    vi.resetModules();
    try {
      const strict = await import('@/mcp-server/tools/definitions/list-reference.tool.js');
      const refusal = await refusalOf(strict.listReferenceTool, { limit: 1_001, topic: 'goals' });
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toContain('limit');
      expect(refusal.message).toContain('1000');
      const { data } = await answerOf(strict.listReferenceTool, { limit: 1_000, topic: 'goals' });
      expect(data.total).toBe(17);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it.each([{ limit: 0 }, { limit: 1.5 }, { offset: -1 }])(
    'cannot start or end at %j',
    async (page) => {
      expect((await refuse({ topic: 'goals', ...page })).code).toBe(JsonRpcErrorCode.InvalidParams);
    },
  );
});

describe('the source', () => {
  const hosts = renewTools([]);

  it.each(BUNDLED)('is not needed for %s', async (topic) => {
    hosts.sources.disturb = () => DOWN;
    expect((await list({ topic })).data.rows.length).toBeGreaterThan(0);
    expect(hosts.sources.asked).toEqual([]);
  });

  it('is not needed to refuse a group either', async () => {
    await refuse({ group: 'Atlantis', topic: 'area_groups' });
    expect(hosts.sources.asked).toEqual([]);
  });

  it('is asked once for the three topics that need it', async () => {
    await list({ topic: 'about' });
    expect(hosts.sources.news()).toContain('structure 1.26');
    await list({ topic: 'codes' });
    await list({ topic: 'breakdowns' });
    expect(hosts.sources.news()).toEqual([]);
  });

  it.each(LIVE)('that is down leaves %s for another try', async (topic) => {
    hosts.sources.disturb = () => DOWN;
    const refusal = await refuse({ topic }, RETRIES);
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
    expect(await refuse({ topic: 'about' }, { ms: 55 * SECOND })).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      reason: 'upstream_timeout',
      recovery: 'Wait a few seconds and send the same call again.',
      retryable: true,
    });
  });

  it('that asks for a pause passes its length on', async () => {
    hosts.sources.disturb = () => ({ headers: { 'Retry-After': '120' }, status: 429 });
    expect(await refuse({ topic: 'about' }, RETRIES)).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      reason: 'upstream_rate_limited',
      retryable: true,
      retryAfter: 120,
    });
  });

  it('is no longer waited for once the caller cancels', async () => {
    const controller = new AbortController();
    hosts.sources.disturb = () => 'hang';
    setTimeout(() => controller.abort(new Error('The user pressed stop.')), SECOND);
    const refusal = await refuse({ topic: 'about' }, { ms: SECOND, signal: controller.signal });
    expect(refusal.code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(refusal.message).toContain('The user pressed stop.');
  });
});
