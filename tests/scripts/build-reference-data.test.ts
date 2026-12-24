/**
 * @fileoverview Tests for the reference-data script: the reading of the saved page excerpts, and each
 * refusal on damaged pages. Runs of the whole script are in `tests/integration/`.
 * @module tests/scripts/build-reference-data.test
 */

import { describe, expect, it } from 'vitest';
import { GOALS, INDICATORS, TARGETS } from '@/data/framework.generated.js';
import { COUNTRIES, SOURCE_AREAS } from '@/data/m49.generated.js';
import {
  buildTables,
  parseAreasWithData,
  parseFramework,
  parseM49,
  parseStructure,
  parseStructureVersion,
  type Sources,
} from '../../scripts/build-reference-data.js';
import { readFixture } from '../helpers/fixtures.js';
import { replaceOnce, writeSources } from '../helpers/reference-sources.js';

const COMPLETE = writeSources();

/** The complete sources with one of them changed. */
const withSource = (name: keyof Sources, change: (text: string) => string): Sources => ({
  ...COMPLETE,
  [name]: change(COMPLETE[name]),
});

describe('the framework page', () => {
  const { goals, indicators, targets } = parseFramework(readFixture('framework-page.html.txt'));
  const indicator = (number: string) => indicators.find((row) => row.indicator === number);

  it('gives its goals, without the footnote mark of goal 13', () => {
    expect(goals).toStrictEqual([
      { goal: 1, title: 'End poverty in all its forms everywhere' },
      {
        goal: 2,
        title:
          'End hunger, achieve food security and improved nutrition and promote sustainable agriculture',
      },
      { goal: 3, title: 'Ensure healthy lives and promote well-being for all at all ages' },
      {
        goal: 11,
        title: 'Make cities and human settlements inclusive, safe, resilient and sustainable',
      },
      { goal: 13, title: 'Take urgent action to combat climate change and its impacts' },
    ]);
  });

  it('gives its targets under their goals', () => {
    expect(targets.map(({ goal, target }) => [goal, target])).toStrictEqual([
      [1, '1.1'],
      [1, '1.2'],
      [2, '2.a'],
      [3, '3.b'],
      [11, '11.6'],
      [13, '13.1'],
      [13, '13.2'],
      [13, '13.b'],
    ]);
    expect(targets[0]?.title).toBe(
      'By 2030, eradicate extreme poverty for all people everywhere, currently measured as people living on less than $1.25 a day',
    );
  });

  it('gives plain hyphens for the non-breaking ones', () => {
    expect(readFixture('framework-page.html.txt')).toContain('non\u{2011}communicable');
    expect(targets[3]?.title).toContain('communicable and non-communicable diseases');
  });

  it('gives its indicators with titles on one line', () => {
    expect(indicators.map((row) => row.indicator)).toStrictEqual(
      '1.1.1 1.2.1 1.2.2 2.a.1 2.a.2 3.b.1 3.b.2 3.b.3 11.6.1 11.6.2 13.1.1 13.1.2 13.1.3 13.2.1 13.2.2 13.b.1'.split(
        ' ',
      ),
    );
    expect(indicator('1.2.1')).toStrictEqual({
      goal: 1,
      target: '1.2',
      indicator: '1.2.1',
      title: 'Proportion of population living below the national poverty line, by sex and age',
      metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-02-01.pdf'],
      alsoListedAs: [],
    });
  });

  it('gives every PDF of an indicator as an absolute link, and no Word file', () => {
    expect(indicator('1.1.1')?.metadataUrls).toStrictEqual([
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-01-01a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-01-01b.pdf',
    ]);
    expect(indicator('3.b.3')?.metadataUrls).toStrictEqual([
      'https://unstats.un.org/sdgs/metadata/files/Metadata-03-0b-03.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-03-0b-03_NEW.pdf',
    ]);
  });

  it('ties the one pair that is repeated under another title', () => {
    expect(indicator('13.2.1')?.alsoListedAs).toStrictEqual(['13.b.1']);
    expect(indicator('13.b.1')?.alsoListedAs).toStrictEqual(['13.2.1']);
    expect(indicator('13.2.2')?.alsoListedAs).toStrictEqual([]);
  });

  /** A page of one goal. */
  const pageOf = (content: string): string =>
    `<div id="DivIdToPrint"><h4>Goal 8. Work</h4>${content}</div><footer></footer>`;

  it('is put in numeric order, whatever the order of the page', () => {
    const page = pageOf(
      ['8.B', '8.10', '8.a', '8.9'].map((number) => `<h5>Target ${number}: x</h5>`).join(''),
    );
    expect(parseFramework(page).targets.map(({ target }) => target)).toStrictEqual([
      '8.9',
      '8.10',
      '8.a',
      '8.b',
    ]);
  });

  it.each([
    ['fisheries subsidies negotiation4', 'fisheries subsidies negotiation'],
    ['climate change[a] and its impacts[b]', 'climate change and its impacts'],
    ['levels of PM2.5 and PM10', 'levels of PM2.5 and PM10'],
    ['export growth by 2030', 'export growth by 2030'],
    ['height for age &lt;-2 &amp; more', 'height for age <-2 & more'],
    ['&#8220;The future we want&#x201D;', '\u{201C}The future we want\u{201D}'],
    ['two\r\n   lines&nbsp;here ', 'two lines here'],
  ])('reads the title "%s" as "%s"', (html, title) => {
    expect(parseFramework(pageOf(`<h5>Target 8.1: ${html}</h5>`)).targets[0]?.title).toBe(title);
  });

  it('is read without its comments', () => {
    const page = pageOf('<h5>Target 8.1: x</h5><!-- <h5>Target 8.2: y</h5> -->');
    expect(parseFramework(page).targets).toHaveLength(1);
  });
});

describe('the M49 page', () => {
  const countries = parseM49(readFixture('m49-page.html.txt'));

  it('gives its rows by code, without leading zeros', () => {
    expect(countries.map(({ iso3, m49 }) => [m49, iso3])).toStrictEqual([
      ['10', 'ATA'],
      ['12', 'DZA'],
      ['174', 'COM'],
      ['332', 'HTI'],
      ['384', 'CIV'],
      ['404', 'KEN'],
      ['854', 'BFA'],
    ]);
  });

  it('gives the names of all six tables, the regions and the flags', () => {
    expect(countries.find(({ m49 }) => m49 === '174')).toStrictEqual({
      m49: '174',
      iso2: 'KM',
      iso3: 'COM',
      region: '2',
      subRegion: '202',
      intermediateRegion: '14',
      ldc: true,
      lldc: false,
      sids: true,
      names: {
        ar: 'جزر القمر',
        en: 'Comoros',
        es: 'Comoras',
        fr: 'Comores',
        ru: 'Коморские Острова',
        zh: '科摩罗',
      },
    });
    expect(countries.find(({ m49 }) => m49 === '854')).toMatchObject({ ldc: true, lldc: true });
  });

  it('gives no region where the cell is blank', () => {
    const [antarctica, algeria] = countries;
    expect(antarctica).not.toHaveProperty('region');
    expect(antarctica).not.toHaveProperty('subRegion');
    expect(antarctica).not.toHaveProperty('intermediateRegion');
    expect(algeria).toMatchObject({ region: '2', subRegion: '15' });
    expect(algeria).not.toHaveProperty('intermediateRegion');
  });
});

describe('the data service', () => {
  it('names the version of the structure', () => {
    expect(parseStructureVersion(readFixture('dataflow.xml'))).toBe('1.26');
  });

  it('without the dataflow is refused', () => {
    const other = readFixture('dataflow.xml').replaceAll('DF_SDG_GLH', 'DF_SDG_OTHER');
    expect(() => parseStructureVersion(other)).toThrow('DF_SDG_GLH');
  });

  it('gives the labels of its areas and the indicators of its series', () => {
    const { areaLabels, indicators } = parseStructure(readFixture('structure.xml'));
    expect([...areaLabels]).toStrictEqual([
      ['1', 'World'],
      ['178', 'Congo'],
      ['384', "Côte d'Ivoire"],
      ['404', 'Kenya'],
    ]);
    expect([...indicators].toSorted()).toStrictEqual([
      '1.5.1',
      '1.b.1',
      '11.5.1',
      '13.1.1',
      '14.5.1',
      '3.1.1',
    ]);
  });

  it('gives the areas that hold data, one or several', () => {
    expect(parseAreasWithData(readFixture('education-completion-coverage.xml'))).toStrictEqual([
      '1',
      '4',
      '226',
      '404',
    ]);
    expect(parseAreasWithData(readFixture('coverage-one-place.xml'))).toStrictEqual(['492']);
  });

  it.each(['CL_AREA', 'CL_SERIES'])('without %s is refused', (list) => {
    const structure = COMPLETE.structure.replace(`id="${list}"`, 'id="CL_OTHER"');
    expect(() => parseStructure(structure)).toThrow(list);
  });
});

describe('the tables', () => {
  it('of complete pages are the bundled ones', () => {
    expect(buildTables(COMPLETE)).toStrictEqual({
      areas: SOURCE_AREAS,
      countries: COUNTRIES,
      goals: GOALS,
      indicators: INDICATORS,
      targets: TARGETS,
    });
  });

  it('of an excerpt are refused, with everything that is missing', () => {
    const excerpt = withSource('framework', () => readFixture('framework-page.html.txt'));
    expect(() => buildTables(excerpt)).toThrow(
      /5 goals, not 17\n.*8 targets, not 169\n.*15 unique indicators, not 234\n/,
    );
  });
});

/** One damage each, and what the error says about it. */
const REFUSED: readonly (readonly [
  what: string,
  source: keyof Sources,
  damage: (text: string) => string,
  messages: readonly string[],
])[] = [
  [
    'a goal is missing',
    'framework',
    (text) => replaceOnce(text, /<h4>Goal 17\.[^<]*<\/h4>/, ''),
    ['16 goals, not 17', 'Targets of no listed goal: 17.1, 17.2,'],
  ],
  [
    'a goal is listed twice',
    'framework',
    (text) => replaceOnce(text, '<h4>Goal 17. ', '<h4>Goal 16. Again</h4>\n<h4>Goal 17. '),
    [],
  ],
  [
    'a target is missing',
    'framework',
    (text) => replaceOnce(text, /<h5>Target 6\.1:[^<]*<\/h5>/, ''),
    ['168 targets, not 169', 'Indicators of no listed target: 6.1.1'],
  ],
  [
    'a target is listed twice',
    'framework',
    (text) => replaceOnce(text, '<h5>Target 6.2: ', '<h5>Target 6.1: Again</h5>\n<h5>Target 6.2: '),
    [],
  ],
  [
    'an indicator is missing',
    'framework',
    (text) => replaceOnce(text, '<strong>Indicator 6.1.1:</strong>', ''),
    [
      '233 unique indicators, not 234',
      'Indicators that series are filed under and the page leaves out: 6.1.1',
    ],
  ],
  [
    'an indicator is listed twice',
    'framework',
    (text) =>
      replaceOnce(
        text,
        '<strong>Indicator 6.2.1:</strong>',
        '<strong>Indicator 6.1.1:</strong> Again\n</small><a href="/a.pdf">PDF</a><small><strong>Indicator 6.2.1:</strong>',
      ),
    ['235 unique indicators, not 234'],
  ],
  [
    'a repeated indicator has a title of its own',
    'framework',
    (text) =>
      replaceOnce(
        text,
        /<strong>Indicator 12\.2\.1:<\/strong> [^\n]*/,
        '<strong>Indicator 12.2.1:</strong> Another measure',
      ),
    ['235 unique indicators, not 234'],
  ],
  [
    'an indicator has no PDF',
    'framework',
    (text) => replaceOnce(text, /<a href="[^"]*Metadata-06-01-01\.pdf">PDF<\/a>/, ''),
    ['Indicators without a PDF: 6.1.1'],
  ],
  [
    'a title carries an unknown footnote mark',
    'framework',
    (text) => replaceOnce(text, 'Goal 1. End poverty', 'Goal 1. End\u{2020} poverty'),
    ['still carry a mark: "End\u{2020} poverty in all its forms everywhere"'],
  ],
  [
    'a heading has another form',
    'framework',
    (text) => replaceOnce(text, '<h4>Goal 1. ', '<h4>Objective 1. '),
    ['Unexpected heading', 'Objective 1. End poverty'],
  ],
  [
    'a title holds an entity it cannot read',
    'framework',
    (text) => replaceOnce(text, 'Goal 1. End poverty', 'Goal 1. End&hellip; poverty'),
    ['&hellip;'],
  ],
  [
    'an indicator number differs from those of the series',
    'structure',
    (text) => replaceOnce(text, '>6.1.1</common:AnnotationText>', '>6.1.2</common:AnnotationText>'),
    [
      'Indicators that no series is filed under: 6.1.1',
      'Indicators that series are filed under and the page leaves out: 6.1.2',
    ],
  ],
  [
    'an area that holds data has no label',
    'structure',
    (text) => replaceOnce(text, '<structure:Code id="404">', '<structure:Code id="40404">'),
    ['Area 404', 'CL_AREA'],
  ],
  [
    'two places have one name',
    'structure',
    (text) => replaceOnce(text, '>Albania<', '>Algeria<'),
    ['Names that several places share: "algeria" (8 and 12)'],
  ],
  [
    'a code of the hand-written tables holds no data',
    'coverage',
    (text) => replaceOnce(text, '<common:Value>97</common:Value>', ''),
    ['Codes of the hand-written tables that hold no data: 97'],
  ],
  [
    'no area holds data',
    'coverage',
    (text) => replaceOnce(text, 'id="REF_AREA"', 'id="AREA"'),
    ['Codes of the hand-written tables that hold no data: '],
  ],
  [
    'a column of the M49 table has another name',
    'm49',
    (text) =>
      replaceOnce(
        text,
        /(?<="downloadTableRU">\n<thead><tr>\n<td>)Global Code/,
        'Global region code',
      ),
    ['ru M49 table', 'Global region code'],
  ],
  [
    'an M49 row is short of a cell',
    'm49',
    (text) => text.replaceAll('<td>KEN</td>\n', ''),
    ['14 cells', '"404"'],
  ],
  [
    'an M49 row lacks an ISO code',
    'm49',
    (text) => text.replaceAll('<td>KEN</td>', '<td></td>'),
    ['lacks a code', 'Kenya'],
  ],
  [
    'a country has no name in one language',
    'm49',
    (text) => replaceOnce(text, '<td>Кения</td>\n<td>404</td>', '<td>Кения</td>\n<td>405</td>'),
    ['404', 'ru table'],
  ],
  [
    'the M49 tables hold their headings and no rows',
    'm49',
    (text) => text.replaceAll(/<tbody>.*?<\/tbody>/gs, '<tbody></tbody>'),
    ['countries and areas'],
  ],
  [
    'the table of one language is missing',
    'm49',
    (text) => replaceOnce(text, 'downloadTableAR', 'downloadTablePT'),
    ['downloadTableAR'],
  ],
];

describe('the tables are refused when', () => {
  it.each(REFUSED)('%s', (_, source, damage, messages) => {
    const damaged = withSource(source, damage);
    expect(damaged[source]).not.toBe(COMPLETE[source]);
    expect(() => buildTables(damaged)).toThrow();
    for (const message of messages) expect(() => buildTables(damaged)).toThrow(message);
  });

  it('an M49 code is not in the area list', () => {
    const damaged = {
      ...COMPLETE,
      coverage: replaceOnce(COMPLETE.coverage, '<common:Value>404</common:Value>', ''),
      structure: replaceOnce(
        COMPLETE.structure,
        '<structure:Code id="404">',
        '<structure:Code id="40404">',
      ),
    };
    expect(() => buildTables(damaged)).toThrow('M49 codes missing from CL_AREA: 404');
  });

  describe.each(['coverage', 'framework', 'm49', 'structure'] as const)('the %s', (source) => {
    it.each([0, 0.01, 0.25, 0.5, 0.9, 0.99])('is cut off after %d of it', (share) => {
      const damaged = withSource(source, (text) => text.slice(0, Math.floor(text.length * share)));
      expect(() => buildTables(damaged)).toThrow();
    });

    it('is an error page', () => {
      const damaged = withSource(source, () => '<html><body><h1>Unavailable</h1></body></html>');
      expect(() => buildTables(damaged)).toThrow();
    });
  });
});
