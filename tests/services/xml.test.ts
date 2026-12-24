/**
 * @fileoverview Tests for the XML parser and its reads.
 * @module tests/services/xml.test
 */

import { describe, expect, it } from 'vitest';
import { attributeOf, childList, parseXml, textOf } from '@/services/xml.js';
import { readFixture } from '../helpers/fixtures.js';

describe('parseXml', () => {
  it('keeps codes and versions as text and reads names without their prefix', () => {
    const root = parseXml(
      '<m:Structure xmlns:m="m"><m:Code id="004" version="1.10">1.20</m:Code></m:Structure>\r\n',
      'Structure',
    );
    const [code] = childList(root, 'Code');
    expect([attributeOf(code, 'id'), attributeOf(code, 'version'), textOf(code)]).toEqual([
      '004',
      '1.10',
      '1.20',
    ]);
  });

  it('decodes named and numeric references', () => {
    const root = parseXml('<a><b>C&#244;te d&#x2019;Ivoire &amp; Mali</b></a>', 'a');
    expect(textOf(childList(root, 'b')[0])).toBe('Côte d’Ivoire & Mali');
  });

  it('gives a lone child as a list of one, and a missing one as an empty list', () => {
    const root = parseXml('<a><b>1</b><c>2</c><c>3</c></a>', 'a');
    expect(childList(root, 'b').map(textOf)).toEqual(['1']);
    expect(childList(root, 'c').map(textOf)).toEqual(['2', '3']);
    expect(childList(root, 'd')).toEqual([]);
  });

  it.each([
    ['an HTML page', '<!DOCTYPE html><html><body>Error</body></html>'],
    ['plain text', 'Could not find requested structures'],
    ['nothing', ''],
    ['another root', '<Report></Report>'],
  ])('refuses %s', (_name, body) => {
    expect(() => parseXml(body, 'Structure')).toThrow();
  });

  it.each(['coverage-one-place.xml', 'dataflow.xml'])(
    'refuses %s cut off right after any of its closing tags',
    (name) => {
      const xml = readFixture(name);
      const cuts = [...xml.matchAll(/<\/[^>]+>/g)]
        .map((tag) => tag.index + tag[0].length)
        .filter((end) => end < xml.trimEnd().length);
      expect(cuts.length).toBeGreaterThan(20);
      const accepted = cuts.filter((end) => {
        try {
          parseXml(xml.slice(0, end), 'Structure');
          return true;
        } catch {
          return false;
        }
      });
      expect(accepted).toEqual([]);
    },
  );
});
