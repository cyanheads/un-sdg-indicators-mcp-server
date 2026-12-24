/**
 * @fileoverview Tests for the lookups of goals, targets and indicators by number.
 * @module tests/services/sdg/framework.test
 */

import { describe, expect, it } from 'vitest';
import { findGoal, findIndicator, findTarget } from '@/services/sdg/framework.js';

describe('a goal', () => {
  it('is found by its number', () => {
    expect(findGoal(1)).toStrictEqual({
      goal: 1,
      title: 'End poverty in all its forms everywhere',
    });
    expect(findGoal(17)?.goal).toBe(17);
  });

  it.each([0, 18, -1, 1.5, Number.NaN])('numbered %d does not exist', (goal) => {
    expect(findGoal(goal)).toBeUndefined();
  });
});

describe('a target', () => {
  it.each([
    '6.a',
    '6.A',
    ' 6.a ',
    'Target 6.A',
    'target 6.a',
    'Target: 6.a',
    'target-6.a',
    'Target\u{a0}6.a:',
    'SDG 6.a',
    'SDG target 6.a',
    'SDG6.a',
    '6.a.',
    '(6.a)',
    'Target (6.a)',
    '\u{201c}6.a\u{201d}',
    '\u{2022} 6.a \u{2013}',
  ])('is found as %j', (input) => {
    expect(findTarget(input)).toMatchObject({ goal: 6, target: '6.a' });
  });

  it('with a digit is not the one with a letter', () => {
    expect(findTarget('6.1')?.title).toMatch(/safe and affordable drinking water/);
    expect(findTarget('6.a')?.title).toMatch(/international cooperation/);
  });

  it('numbered 1.10 is not 1.1', () => {
    expect(findTarget('1.10')).toBeUndefined();
    expect(findTarget('17.10')?.target).toBe('17.10');
    expect(findTarget('17.1')?.target).toBe('17.1');
  });

  it.each([
    '',
    '6',
    '6.99',
    '18.1',
    '6.1.1',
    '-',
    '()',
    'Target',
    'SDG',
    '6.1 6.2',
    '6,1',
    'targets 6.1',
    'constructor',
    '__proto__',
  ])('numbered %j does not exist', (input) => {
    expect(findTarget(input)).toBeUndefined();
  });
});

describe('an indicator', () => {
  it.each([
    '3.b.1',
    '3.B.1',
    '\t3.b.1\n',
    'Indicator 3.B.1',
    'INDICATOR  3.b.1',
    'SDG indicator 3.b.1:',
    '(3.b.1)',
    '[3.b.1]',
    '3.b.1.',
    '"3.b.1",',
  ])('is found as %j', (input) => {
    expect(findIndicator(input)).toMatchObject({ goal: 3, indicator: '3.b.1', target: '3.b' });
  });

  it('comes with its title and its official PDFs', () => {
    expect(findIndicator('6.1.1')).toStrictEqual({
      goal: 6,
      target: '6.1',
      indicator: '6.1.1',
      title: 'Proportion of population using safely managed drinking water services',
      metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-01-01.pdf'],
      alsoListedAs: [],
    });
  });

  it.each(['', '6.1', '6.1.9', '6.1.1.1', 'SP_ACS_BSRVH2O', 'constructor', '__proto__'])(
    'numbered %j does not exist',
    (input) => {
      expect(findIndicator(input)).toBeUndefined();
    },
  );
});
