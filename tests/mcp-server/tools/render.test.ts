/**
 * @fileoverview Tests for the shared markdown: every field on the page, and names, labels and notes
 * that read back as the source wrote them whatever characters they hold.
 * @module tests/mcp-server/tools/render.test
 */

import { describe, expect, it } from 'vitest';
import {
  breakdownText,
  buildCitation,
  createTextList,
  type FigureRow,
  joinNotices,
  renderAreaRef,
  renderAreaResolution,
  renderBreakdown,
  renderChange,
  renderComparability,
  renderEmptySeries,
  renderFigureTable,
  renderTexts,
} from '@/mcp-server/tools/render.js';
import { breakdownOf, toFigure } from '@/services/sdg/figures.js';
import type { EmptySeries, Figure } from '@/services/sdg/shapes.js';
import { readLabels, readRow } from '../../helpers/fixtures.js';

const row = (lead: Record<string, string>, figure: Partial<Figure> = {}): FigureRow => ({
  figure: { year: 2020, value: 1, ...figure },
  lead: new Map(Object.entries(lead)),
});

describe('a table of figures', () => {
  it('has a column for each of the nine fields', () => {
    expect(
      renderFigureTable([
        row(
          { Series: 'AG_PRD_FIESMS' },
          {
            year: 2019,
            period_covered: '2018-2020',
            value: 67.7,
            value_text: '>=67',
            value_scaled: 67_700,
            lower: 66.1,
            upper: 69.2,
            nature: 'estimated',
            status: 'Estimated value',
          },
        ),
      ]),
    ).toBe(
      [
        '| Series | Year | Period covered | Value | Published bound or range | Value in base unit | Lower bound | Upper bound | Nature | Status |',
        '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
        // The backslash reads back as nothing: a line that starts with ">" would be a quotation.
        String.raw`| AG_PRD_FIESMS | 2019 | 2018-2020 | 67.7 | \>=67 | 67700 | 66.1 | 69.2 | estimated | Estimated value |`,
      ].join('\n'),
    );
  });

  it('shows a published row with its interval and its period', async () => {
    const labels = readLabels();
    const published = await readRow(
      'kenya.csv',
      'AG_PRD_FIESMS',
      ({ dims }) => dims.SEX === '_T' && dims.AGE === '_T',
    );
    const [headings, , cells] = renderFigureTable([
      { figure: toFigure(published, labels), lead: new Map([['Place', 'Kenya']]) },
    ]).split('\n');
    expect(headings).toBe(
      '| Place | Year | Period covered | Value | Lower bound | Upper bound | Nature | Status |',
    );
    expect(cells).toBe(
      '| Kenya | 2019 | 2018-2020 | 67.7 | 66.1 | 69.2 | estimated | Estimated value |',
    );
  });

  it('leaves out a field that no row has, and leaves the cell of one row blank', () => {
    expect(
      renderFigureTable([
        row({ Place: 'Kenya' }, { value: 12.5 }),
        row({ Place: 'Austria' }, { value: null, value_text: '<2.5' }),
      ]),
    ).toBe(
      [
        '| Place | Year | Value | Published bound or range |',
        '| --- | --- | --- | --- |',
        '| Kenya | 2020 | 12.5 |  |',
        '| Austria | 2020 |  | <2.5 |',
      ].join('\n'),
    );
  });

  it('shows a figure of zero, and a negative one', () => {
    const table = renderFigureTable([
      row({ Place: 'A' }, { lower: 0, upper: 0, value: 0, value_scaled: 0 }),
      row({ Place: 'B' }, { lower: -2, upper: -1, value: -1.5, value_scaled: -1500 }),
    ]);
    expect(table).toContain('| A | 2020 | 0 | 0 | 0 | 0 |');
    expect(table).toContain('| B | 2020 | -1.5 | -1500 | -2 | -1 |');
  });

  it('keeps the columns of a field that is zero in every row', () => {
    expect(renderFigureTable([row({}, { lower: 0, value: 0 })]).split('\n')).toStrictEqual([
      '| Year | Value | Lower bound |',
      '| --- | --- | --- |',
      '| 2020 | 0 | 0 |',
    ]);
  });

  it('keeps every digit of a figure', () => {
    const table = renderFigureTable([
      row({}, { value: 9_900_000_000 }),
      row({}, { value: 0.000_123_456_789 }),
      row({}, { value: 99.123_456_789_012 }),
    ]);
    expect(table.split('\n').slice(2)).toStrictEqual([
      '| 2020 | 9900000000 |',
      '| 2020 | 0.000123456789 |',
      '| 2020 | 99.123456789012 |',
    ]);
  });

  it.each([
    ['a pipe', 'a|b', String.raw`a\|b`],
    ['an escaped pipe', String.raw`a\|b`, String.raw`a\\\|b`],
    ['a backslash', String.raw`C:\data`, String.raw`C:\data`],
    ['a backslash at the end', 'a\\', String.raw`a\\`],
    ['two backslashes before a pipe', String.raw`a\\|b`, String.raw`a\\\\\|b`],
    ['CRLF', 'a\r\nb', 'a&#10;b'],
    ['LF', 'a\nb', 'a&#10;b'],
    ['a lone CR', 'a\rb', 'a&#10;b'],
    ['an empty line', 'a\n\nb', 'a&#10;&#10;b'],
    ['a line break at the end', 'a\n', 'a&#10;'],
    ['a backslash before a line break', 'a\\\nb', String.raw`a\\&#10;b`],
    ['emphasis', '*Homo* _sapiens_', String.raw`\*Homo\* \_sapiens\_`],
    ['markup', '<b>x</b>', String.raw`\<b>x\</b>`],
    ['an entity', '&lt;', String.raw`\&lt;`],
    ['a link', '[a](https://example.org)', String.raw`\[a\](https://example.org)`],
    ['spaces around it', ' a ', '&#32;a&#32;'],
  ])('holds a cell with %s in one cell of one line', (_, text, cell) => {
    const lines = renderFigureTable([row({ Place: text, Source: 'after' })]).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe(`| ${cell} | after | 2020 | 1 |`);
  });

  it('escapes its own headings, and the texts of the figure', () => {
    const table = renderFigureTable([
      row({ 'a|b': 'x' }, { nature: 'n|n', period_covered: 'p|p', status: 's|s' }),
    ]);
    expect(table.split('\n')[0]).toContain(String.raw`| a\|b | Year |`);
    expect(table.split('\n')[2]).toBe(String.raw`| x | 2020 | p\|p | 1 | n\|n | s\|s |`);
  });

  it('of no rows is nothing', () => {
    expect(renderFigureTable([])).toBe('');
  });
});

describe('a breakdown', () => {
  const ALL = {
    sex: 'Female',
    age: '15 to 24 years old',
    location: 'Rural',
    wealth: 'Quintile 1 (poorest)',
    education: 'Primary education',
    occupation: 'Professionals',
    place: 'Eldoret',
    category: 'Planted explosives',
    disability: 'Persons with disability',
    activity: 'Manufacturing',
    product: 'Wheat',
  };

  it('names each of the eleven dimensions with its category', () => {
    expect(breakdownText(ALL)).toBe(
      'sex: Female; age: 15 to 24 years old; location: Rural; wealth: Quintile 1 (poorest); education: Primary education; occupation: Professionals; place: Eldoret; category: Planted explosives; disability: Persons with disability; activity: Manufacturing; product: Wheat',
    );
  });

  it('at its totals is nothing', () => {
    expect(breakdownText({})).toBe('');
    expect(renderBreakdown({})).toBe('');
  });

  it('is raw as text and escaped as markdown', () => {
    expect(breakdownText({ place: 'Puebla_Tehuacán [*]' })).toBe('place: Puebla_Tehuacán [*]');
    expect(renderBreakdown({ place: 'Puebla_Tehuacán [*]' })).toBe(
      String.raw`place: Puebla_Tehuacán \[\*\]`,
    );
  });

  it('names a published category in the words of the source', () => {
    const labels = readLabels();
    expect(renderBreakdown(breakdownOf(new Map([['SEX', 'F']]), labels))).toBe('sex: Female');
  });
});

describe('a place', () => {
  it('comes with its kind and all its codes', () => {
    expect(
      renderAreaRef({ name: 'Kenya', m49: '404', iso2: 'KE', iso3: 'KEN', kind: 'country' }),
    ).toBe('Kenya (country, M49 404, ISO KE, KEN)');
  });

  it('without ISO codes says nothing about them', () => {
    expect(renderAreaRef({ name: 'Sudan [former]', m49: '736', kind: 'other' })).toBe(
      String.raw`Sudan \[former\] (other, M49 736)`,
    );
  });
});

describe('a change', () => {
  const FALL = {
    absolute: -3.2,
    percent: -18.5,
    first_year: 2015,
    last_year: 2022,
    unit: 'percentage points',
  };

  it('comes with its unit, its share and both years', () => {
    expect(renderChange(FALL)).toBe('-3.2 percentage points (-18.5%) from 2015 to 2022');
  });

  it('says that a rise is one', () => {
    expect(renderChange({ ...FALL, absolute: 12, percent: 4.1 })).toBe(
      '+12 percentage points (+4.1%) from 2015 to 2022',
    );
  });

  it('of nothing has no sign', () => {
    expect(renderChange({ ...FALL, absolute: 0, percent: 0 })).toBe(
      '0 percentage points (0%) from 2015 to 2022',
    );
  });

  it('from zero has no share, and says why', () => {
    const text = renderChange({ ...FALL, absolute: 5, percent: null });
    expect(text).toContain('+5 percentage points');
    expect(text).toMatch(/first value is 0/);
    expect(text).not.toMatch(/null|%|Infinity|NaN/);
  });

  it('escapes its unit', () => {
    expect(renderChange({ ...FALL, unit: 'kg [CO2] | GDP' })).toContain(
      String.raw`-3.2 kg \[CO2\] \| GDP`,
    );
  });
});

describe('the comparability of two figures', () => {
  it('is a bullet per difference, with its kind', () => {
    expect(
      renderComparability([
        { kind: 'source', detail: '2015: KDHS *2014*; 2022: KDHS 2022' },
        { kind: 'nature', detail: 'country data; estimated' },
        { kind: 'status', detail: 'Break' },
        { kind: 'note', detail: 'a\nb' },
        { kind: 'series_break', detail: 'Break in series: revised | new' },
      ]),
    ).toBe(
      [
        String.raw`- **source** 2015: KDHS \*2014\*; 2022: KDHS 2022`,
        '- **nature** country data; estimated',
        '- **status** Break',
        '- **note** a\\\nb',
        String.raw`- **series_break** Break in series: revised \| new`,
      ].join('\n'),
    );
  });

  it('without a difference is nothing', () => {
    expect(renderComparability([])).toBe('');
  });
});

describe('sources and notes', () => {
  it('are numbered in order of first use, each once', () => {
    const sources = createTextList();
    expect(['WHO', 'KDHS 2014', 'WHO', '__proto__', 'KDHS 2014'].map(sources.idOf)).toStrictEqual([
      1, 2, 1, 3, 2,
    ]);
    expect(sources.list()).toStrictEqual([
      { id: 1, text: 'WHO' },
      { id: 2, text: 'KDHS 2014' },
      { id: 3, text: '__proto__' },
    ]);
  });

  it('are counted apart in two lists', () => {
    const sources = createTextList();
    const notes = createTextList();
    sources.idOf('WHO');
    expect(notes.list()).toStrictEqual([]);
    expect(notes.idOf('Preliminary')).toBe(1);
  });

  it('render as a list whose numbers are the ids', () => {
    const notes = createTextList();
    for (let index = 1; index <= 11; index++) notes.idOf(`Note ${index}`);
    expect(renderTexts('Notes', notes.list()).split('\n')).toStrictEqual([
      '### Notes',
      '',
      ...Array.from({ length: 11 }, (_, index) => `${index + 1}. Note ${index + 1}`),
    ]);
  });

  it('keep their characters and their line breaks', () => {
    expect(
      renderTexts('Sources', [
        { id: 1, text: 'WHO [global] *estimates*' },
        { id: 2, text: 'First line\r\n- second line' },
        { id: 3, text: '1. A text that starts like a list' },
      ]),
    ).toBe(
      [
        '### Sources',
        '',
        String.raw`1. WHO \[global\] \*estimates\*`,
        '2. First line&#13;\\',
        String.raw`\- second line`,
        String.raw`3. 1\. A text that starts like a list`,
      ].join('\n'),
    );
  });

  it('that are none have no heading either', () => {
    expect(renderTexts('Sources', [])).toBe('');
  });
});

describe('the citation', () => {
  it('names UNdata, the series and the source organisations', () => {
    const citation = buildCitation({
      series: [
        { code: 'SH_H2O_SAFE', title: 'Safely managed drinking water services (%)' },
        { code: 'XX_NEW', title: null },
      ],
      sources: ['WHO/UNICEF JMP', 'KNBS'],
    });
    expect(citation).toContain('UNdata');
    expect(citation).toContain('https://data.un.org');
    expect(citation).toContain('Global SDG Indicators Database');
    expect(citation).toContain('Safely managed drinking water services (%) (SH_H2O_SAFE)');
    expect(citation).toMatch(/; XX_NEW\./);
    expect(citation).not.toContain('null');
    expect(citation).toMatch(/WHO\/UNICEF JMP; KNBS\.$/);
  });

  it('names a source once, on one line, however the source spaces it', () => {
    const citation = buildCitation({
      series: [],
      sources: ['KNBS,\r\n   Nairobi. ', 'KNBS, Nairobi.', '  ', ''],
    });
    expect(citation.match(/KNBS, Nairobi\./g)).toHaveLength(1);
    expect(citation).toMatch(/[^.]\.$/);
    expect(citation).not.toMatch(/[\r\n]/);
  });

  it('without series or sources names UNdata alone', () => {
    const citation = buildCitation({ series: [], sources: [] });
    expect(citation).toMatch(/^UNdata .*Statistics Division\.$/);
    expect(citation).not.toMatch(/Series:|Sources:/);
  });
});

describe('notices', () => {
  it('that apply together become one string', () => {
    expect(joinNotices(['limit 500 was cut.', undefined, '', '  ', 'No figure for 2030.'])).toBe(
      'limit 500 was cut. No figure for 2030.',
    );
  });

  it.each([[[]], [[undefined, '', '  ']]])('that do not apply are undefined: %j', (fragments) => {
    expect(joinNotices(fragments)).toBeUndefined();
  });
});

describe('series with no figures', () => {
  const RETIRED: EmptySeries = {
    code: 'SG_POV_DOM',
    title: 'Resources [1.a.1]',
    indicator: '1.a.1',
    state: 'retired',
    source_note: 'Withdrawn in *2020*',
    same_indicator: [
      { code: 'DC_ODA_POVLG', title: 'Official development assistance' },
      { code: 'DC_ODA_POVDLG', title: null },
    ],
  };

  it('come with their state, the reason given, and the published ones', () => {
    expect(renderEmptySeries([RETIRED]).split('\n')).toStrictEqual([
      '### Listed by the source, no figure published for any place',
      '',
      String.raw`- **SG_POV_DOM** Resources \[1.a.1\]`,
      '  - State: retired',
      '  - Indicator: 1.a.1',
      String.raw`  - Reason given by the source: Withdrawn in \*2020\*`,
      '  - Published series of the same indicator:',
      '    - **DC_ODA_POVLG** Official development assistance',
      '    - **DC_ODA_POVDLG** (no title published)',
    ]);
  });

  it('say what the source does not give', () => {
    const text = renderEmptySeries([
      { code: 'ER_X', title: null, indicator: null, state: 'no_data', same_indicator: [] },
    ]);
    expect(text).toContain('**ER_X** (no title published)');
    expect(text).toContain('State: no_data');
    expect(text).toContain('Indicator: none');
    expect(text).toMatch(/same indicator: none$/);
    expect(text).not.toMatch(/undefined|null|Reason/);
  });

  it('that are none are nothing', () => {
    expect(renderEmptySeries([])).toBe('');
  });
});

describe('places found and not found', () => {
  const NAURU = { input: 'Nauru', name: 'Naoero', m49: '520' };

  it('come with what was sent, the label, the code and the candidates', () => {
    expect(
      renderAreaResolution(
        [NAURU],
        [
          {
            input: 'Congo',
            reason: 'ambiguous',
            candidates: [
              { name: 'Congo', m49: '178', iso2: 'CG', iso3: 'COG', kind: 'country' },
              { name: 'Sudan [former]', m49: '736', kind: 'other' },
            ],
          },
          { input: 'Narnia *', reason: 'unknown', candidates: [] },
        ],
      ).split('\n'),
    ).toStrictEqual([
      '### Places sent as a code or under another name',
      '',
      '- "Nauru" is Naoero (M49 520)',
      '',
      '### Places not settled',
      '',
      expect.stringMatching(/^- "Congo": .*ambiguous.*M49 code/),
      '  - Congo (country, M49 178, ISO CG, COG)',
      String.raw`  - Sudan \[former\] (other, M49 736)`,
      expect.stringMatching(/^- "Narnia \\\*": .*unknown/),
    ]);
  });

  it('do not ask for one of these when there is none', () => {
    const text = renderAreaResolution([], [{ input: 'Narnia', reason: 'unknown', candidates: [] }]);
    expect(text).not.toMatch(/one of these|:$/);
    expect(text).not.toContain('Places sent as a code or under another name');
  });

  it('leave out the heading of an empty list', () => {
    expect(renderAreaResolution([NAURU], [])).toBe(
      '### Places sent as a code or under another name\n\n- "Nauru" is Naoero (M49 520)',
    );
    expect(renderAreaResolution([], [])).toBe('');
  });
});
