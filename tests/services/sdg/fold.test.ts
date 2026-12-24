/**
 * @fileoverview Tests for the normalising of names, labels and words, on text as people type and paste it.
 * @module tests/services/sdg/fold.test
 */

import { describe, expect, it } from 'vitest';
import { foldText, withoutEdgeMarks } from '@/services/sdg/fold.js';

describe('withoutEdgeMarks', () => {
  it.each([
    ['(6.1)', '6.1'],
    ['6.1:', '6.1'],
    ['\u{201C}6.1\u{201D}', '6.1'],
    ['  SP_ACS_BSRVH2O.\r\n', 'SP_ACS_BSRVH2O'],
    ['_a_', '_a_'],
    ['\u{1D7E6}.\u{1D7E3}!', '\u{1D7E6}.\u{1D7E3}'],
    ['6.1', '6.1'],
    ['?!', ''],
    ['', ''],
  ])('reads %j as %j', (text, inside) => {
    expect(withoutEdgeMarks(text)).toBe(inside);
  });

  it('reads a text with a long run of marks inside it', () => {
    const text = `a${'!'.repeat(300_000)}b`;
    expect(withoutEdgeMarks(`${text}!`)).toBe(text);
  });
});

describe('foldText', () => {
  it.each([
    ['a straight apostrophe', "Côte d'Ivoire"],
    ['a right quotation mark', 'Côte d\u{2019}Ivoire'],
    ['a left quotation mark', 'Côte d\u{2018}Ivoire'],
    ['a reversed quotation mark', 'Côte d\u{201B}Ivoire'],
    ['an acute accent', 'Côte d\u{B4}Ivoire'],
    ['a grave accent', 'Côte d`Ivoire'],
    ['a modifier apostrophe', 'Côte d\u{2BC}Ivoire'],
    ['an okina', 'Côte d\u{2BB}Ivoire'],
    ['a prime', 'Côte d\u{2032}Ivoire'],
    ['a modifier prime', 'Côte d\u{2B9}Ivoire'],
    ['a full-width apostrophe', 'Côte d\u{FF07}Ivoire'],
    ['no apostrophe', 'Côte dIvoire'],
    ['no accent', "Cote d'Ivoire"],
    ['decomposed accents', "Co\u{302}te d'Ivoire"],
    ['capitals', "CÔTE D'IVOIRE"],
  ])('reads a name with %s as the same name', (_, text) => {
    expect(foldText(text)).toBe('cote divoire');
  });

  it.each([
    ['a hyphen', 'Guinea-Bissau'],
    ['a non-breaking hyphen', 'Guinea\u{2011}Bissau'],
    ['an en dash', 'Guinea\u{2013}Bissau'],
    ['an em dash', 'Guinea\u{2014}Bissau'],
    ['a minus sign', 'Guinea\u{2212}Bissau'],
    ['a slash', 'Guinea/Bissau'],
    ['a non-breaking space', 'Guinea\u{A0}Bissau'],
    ['a line break', 'Guinea\r\nBissau'],
    ['spaces around it', '  Guinea   Bissau\t'],
    ['quotation marks around it', '\u{201C}Guinea-Bissau\u{201D}'],
  ])('reads %s as one space', (_, text) => {
    expect(foldText(text)).toBe('guinea bissau');
  });

  it.each([
    ['Bosnia & Herzegovina', 'bosnia and herzegovina'],
    ['R&D', 'r and d'],
    ['St. Lucia', 'saint lucia'],
    ['St Lucia', 'saint lucia'],
    ['ST. KITTS & NEVIS', 'saint kitts and nevis'],
    ['Stockholm', 'stockholm'],
    ['The Gambia', 'gambia'],
    ['the United States', 'united states'],
    ['Democratic Republic of the Congo', 'democratic republic of the congo'],
    ['Theology', 'theology'],
    ['the', 'the'],
  ])('reads %s as %s', (text, folded) => {
    expect(foldText(text)).toBe(folded);
  });

  it.each([
    ['Türkiye', 'turkiye'],
    ['TÜRKİYE', 'turkiye'],
    ['São Tomé and Príncipe', 'sao tome and principe'],
    ['Åland Islands', 'aland islands'],
    ['Curaçao', 'curacao'],
  ])('drops the accents of %s in either Unicode form', (text, folded) => {
    expect(foldText(text.normalize('NFC'))).toBe(folded);
    expect(foldText(text.normalize('NFD'))).toBe(folded);
  });

  it('reads full-width letters and digits as plain ones', () => {
    expect(foldText('\u{FF2B}\u{FF45}\u{FF4E}\u{FF59}\u{FF41} \u{FF12}\u{FF10}')).toBe('kenya 20');
  });

  it('keeps letters of other scripts, and a letter that has no plain form', () => {
    expect(foldText('Кот-д\u{2019}Ивуар')).toBe('кот дивуар');
    expect(foldText('刚果')).toBe('刚果');
    expect(foldText('Straße')).toBe('straße');
  });

  it('keeps the digits of a category', () => {
    expect(foldText('15 to 24 years old')).toBe('15 to 24 years old');
    expect(foldText('Quintile 1 (poorest)')).toBe('quintile 1 poorest');
  });

  it.each(['', '   ', '---', "'", '\u{B4}', '()'])('has no words for %j', (text) => {
    expect(foldText(text)).toBe('');
  });
});
