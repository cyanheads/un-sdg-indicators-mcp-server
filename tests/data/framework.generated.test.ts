/**
 * @fileoverview Tests for the bundled indicator framework: its size as the UN states it, and rows as
 * https://unstats.un.org/sdgs/metadata/ prints them.
 * @module tests/data/framework.generated.test
 */

import { describe, expect, it } from 'vitest';
import { GOALS, INDICATORS, TARGETS } from '@/data/framework.generated.js';

const indicator = (number: string) => INDICATORS.find((row) => row.indicator === number);

describe('the framework', () => {
  it('has 17 goals, in order', () => {
    expect(GOALS.map(({ goal }) => goal)).toStrictEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
    ]);
  });

  it('has 169 targets, each once, as many per goal as the goal has', () => {
    expect(TARGETS).toHaveLength(169);
    expect(new Set(TARGETS.map(({ target }) => target)).size).toBe(169);
    expect(
      GOALS.map(({ goal }) => TARGETS.filter((target) => target.goal === goal).length),
    ).toStrictEqual([7, 8, 13, 10, 9, 8, 5, 12, 8, 10, 10, 11, 5, 10, 12, 12, 19]);
  });

  it('has 251 indicators, each once', () => {
    expect(INDICATORS).toHaveLength(251);
    expect(new Set(INDICATORS.map((row) => row.indicator)).size).toBe(251);
  });

  it('has 234 distinct indicators', () => {
    const counted = new Set<string>();
    for (const row of INDICATORS) {
      if (!row.alsoListedAs.some((other) => counted.has(other))) counted.add(row.indicator);
    }
    expect(counted.size).toBe(234);
  });

  it('is in numeric order: 1.10 after 1.9, letters after numbers', () => {
    const targets = TARGETS.filter(({ goal }) => goal === 8).map(({ target }) => target);
    expect(targets).toStrictEqual('8.1 8.2 8.3 8.4 8.5 8.6 8.7 8.8 8.9 8.10 8.a 8.b'.split(' '));
    const last = INDICATORS.filter(({ goal }) => goal === 16).map((row) => row.indicator);
    expect(last.slice(-5)).toStrictEqual(['16.9.1', '16.10.1', '16.10.2', '16.a.1', '16.b.1']);
  });
});

describe('a target', () => {
  it('belongs to a goal by its number', () => {
    for (const { goal, target } of TARGETS) {
      expect(target).toMatch(/^\d{1,2}\.(?:\d{1,2}|[a-d])$/);
      expect(target.split('.')[0]).toBe(String(goal));
    }
  });
});

describe('an indicator', () => {
  it('belongs to a listed target by its number', () => {
    const targets = new Set(TARGETS.map(({ target }) => target));
    for (const row of INDICATORS) {
      expect(row.indicator).toMatch(/^\d{1,2}\.(?:\d{1,2}|[a-d])\.\d$/);
      expect(targets).toContain(row.target);
      expect(row.indicator.startsWith(`${row.target}.`)).toBe(true);
      expect(row.target.startsWith(`${row.goal}.`)).toBe(true);
    }
  });

  it('has one to three PDFs, 267 in all, 15 of the indicators more than one', () => {
    const counts = INDICATORS.map(({ metadataUrls }) => metadataUrls.length);
    expect(Math.min(...counts)).toBe(1);
    expect(Math.max(...counts)).toBe(3);
    expect(counts.reduce((sum, count) => sum + count)).toBe(267);
    expect(counts.filter((count) => count > 1)).toHaveLength(15);
  });

  it('links each PDF by an absolute address, once', () => {
    const urls = INDICATORS.flatMap(({ metadataUrls }) => metadataUrls);
    expect(new Set(urls).size).toBe(267);
    expect(
      urls.filter(
        (url) =>
          !/^https:\/\/unstats\.un\.org\/sdgs\/metadata\/files\/Metadata-[\w-]+\.pdf$/.test(url),
      ),
    ).toStrictEqual([]);
  });

  it.each([
    ['2.a.1', ['Metadata-02-0A-01.pdf']],
    ['3.b.3', ['Metadata-03-0b-03.pdf', 'Metadata-03-0b-03_NEW.pdf']],
    ['6.2.1', ['Metadata-06-02-01a.pdf', 'Metadata-06-02-01b.pdf']],
    ['16.7.1', ['Metadata-16-07-01A.pdf', 'Metadata-16-07-01b.pdf', 'Metadata-16-07-01c.pdf']],
  ])('%s keeps the irregular names of its PDFs', (number, files) => {
    expect(indicator(number)?.metadataUrls).toStrictEqual(
      files.map((file) => `https://unstats.un.org/sdgs/metadata/files/${file}`),
    );
  });

  it.each([
    ['1.5.1', ['11.5.1', '13.1.1']],
    ['11.5.1', ['1.5.1', '13.1.1']],
    ['4.7.1', ['12.8.1', '13.3.1']],
    ['7.b.1', ['12.a.1']],
    ['10.6.1', ['16.8.1']],
    ['15.7.1', ['15.c.1']],
    ['6.1.1', []],
  ])('%s is also listed as %j', (number, others) => {
    expect(indicator(number)?.alsoListedAs).toStrictEqual(others);
  });

  it('13.b.1 is counted with 13.2.1, whose title differs', () => {
    expect(indicator('13.2.1')?.alsoListedAs).toStrictEqual(['13.b.1']);
    expect(indicator('13.b.1')?.alsoListedAs).toStrictEqual(['13.2.1']);
    expect(indicator('13.b.1')?.title).toMatch(/^Number of least developed countries and small/);
    expect(indicator('13.2.1')?.title).toMatch(/^Number of countries with reports under the Paris/);
  });

  it('that is listed elsewhere is listed there under this number too, and never as itself', () => {
    for (const row of INDICATORS) {
      expect(row.alsoListedAs).not.toContain(row.indicator);
      for (const other of row.alsoListedAs) {
        expect(indicator(other)?.alsoListedAs).toContain(row.indicator);
      }
    }
  });
});

describe('a title', () => {
  const titles = [...GOALS, ...TARGETS, ...INDICATORS].map(({ title }) => title);

  it('has no number in front, no markup, no footnote mark and no stray space', () => {
    expect(
      titles.filter(
        (title) =>
          title === '' ||
          title !== title.trim() ||
          /^(?:Goal|Target|Indicator) \d|\s{2}|[\r\n\u{A0}\u{2011}]|\[\w\]|<\/?\w|&#?\w+;|\p{Ll}{2}\d+$/u.test(
            title,
          ),
      ),
    ).toStrictEqual([]);
  });

  it('that the page prints with a footnote mark is without it', () => {
    expect(GOALS[12]?.title).toBe('Take urgent action to combat climate change and its impacts');
    expect(TARGETS.find(({ target }) => target === '14.6')?.title).toMatch(
      /World Trade Organization fisheries subsidies negotiation$/,
    );
  });

  it('keeps figures, signs and brackets that belong to it', () => {
    expect(TARGETS[0]?.title).toBe(
      'By 2030, eradicate extreme poverty for all people everywhere, currently measured as people living on less than $1.25 a day',
    );
    expect(indicator('11.6.2')?.title).toBe(
      'Annual mean levels of fine particulate matter (e.g. PM2.5 and PM10) in cities (population weighted)',
    );
    expect(indicator('2.2.1')?.title).toContain('(height for age <-2 standard deviation');
    expect(indicator('9.4.1')?.title).toBe('CO2 emission per unit of value added');
  });
});
