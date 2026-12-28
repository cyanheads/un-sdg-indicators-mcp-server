/**
 * @fileoverview What an `sdg_describe_indicator` answer says about itself: one function per thing worth
 * telling, each a sentence or two or `undefined`. Pure.
 *
 * Module contract: every text is raw. The caller escapes it.
 *
 * @module mcp-server/tools/describe-indicator-notices
 */

import type { Definition, SectionName } from '@/services/metadata/metadata-client.js';
import { listOf } from '@/services/sdg/english.js';
import type { DeferredSeries } from '@/services/sdg/observations.js';
import type { EmptySeries } from '@/services/sdg/shapes.js';
import type { UpstreamReason } from '@/services/upstream-error.js';
import type { PageReads } from './describe-indicator-reads.js';

type ReadDefinition = Extract<Definition, { status: 'ok' }>;

const readOnes = (definitions: readonly Definition[]): readonly ReadDefinition[] =>
  definitions.filter((definition) => definition.status === 'ok');

/** For a series named by its code that nobody has figures for. */
export function emptySeriesNotice(
  series: readonly EmptySeries[],
  uncertain: boolean,
): string | undefined {
  const [first] = series;
  if (!first) return;
  const { indicator, same_indicator: siblings } = first;
  const elsewhere =
    indicator === null
      ? 'No indicator is tied to it.'
      : siblings.length === 0
        ? uncertain
          ? `No published series could be linked to ${indicator}.`
          : `Indicator ${indicator} has no published series.`
        : `Published for indicator ${indicator}: ${listOf(siblings.map(({ code }) => code))}.`;
  return `The source lists ${listOf(series.map(({ code }) => code))} and publishes no observation for any place. ${elsewhere}`;
}

/** Series without a report. The service answers for one it does not know as it does for one without text, so the cause stays open. */
export function unreadDefinitionNotice(
  definitions: readonly Definition[],
  hasPdf: boolean,
): string | undefined {
  const codes = definitions
    .filter(({ status }) => status === 'unavailable')
    .flatMap(({ appliesTo }) => appliesTo);
  if (codes.length === 0) return;
  return `No definition report came back for ${listOf(codes)}: the source has none, or did not answer. ${hasPdf ? 'Read the official PDF in metadata_urls, or send' : 'Send'} the same call again.`;
}

/** Reports that do not vouch for the series they were served for. */
export function reportScopeNotice(definitions: readonly Definition[]): string | undefined {
  const sentences = readOnes(definitions)
    .filter(({ namesSeries }) => !namesSeries)
    .map(({ appliesTo, report }) => {
      const codes = listOf(appliesTo);
      return report.series.length === 0
        ? `The report the source gives for ${codes} does not say which series it covers.`
        : `The source answers for ${codes} with a report on other series, named in report_series. Its text may define a different measure, so check that it describes ${codes} before you use it as the definition.`;
    });
  return sentences.join(' ') || undefined;
}

/** For a page whose series are not all defined alike. */
export function severalReportsNotice(definitions: readonly Definition[]): string | undefined {
  const { length } = readOnes(definitions);
  if (length < 2) return;
  return `These series have ${length} different reports. applies_to names the series each one is about.`;
}

/** Sections asked for that a report leaves blank. */
export function missingSectionNotice(
  definitions: readonly Definition[],
  wanted: ReadonlySet<SectionName>,
): string | undefined {
  const sentences = readOnes(definitions).flatMap(({ appliesTo, report }) => {
    const absent = [...wanted].filter((name) => !report.sections.has(name));
    if (absent.length === 0) return [];
    return [`The report for ${listOf(appliesTo)} has no text for ${listOf(absent)}.`];
  });
  return sentences.join(' ') || undefined;
}

/** Pictures left out of the sections that are returned. */
export function omittedImagesNotice(
  definitions: readonly Definition[],
  wanted: ReadonlySet<SectionName>,
  hasPdf: boolean,
): string | undefined {
  const count = readOnes(definitions)
    .flatMap(({ report }) => [...report.sections])
    .reduce((sum, [name, section]) => sum + (wanted.has(name) ? section.imagesOmitted : 0), 0);
  if (count === 0) return;
  const what = count === 1 ? '1 picture is' : `${count} pictures are`;
  return `${what} left out of the definition text${hasPdf ? '; the official PDF in metadata_urls shows them' : ''}.`;
}

const FAILURES = {
  upstream_rate_limited: 'UNdata asked for a pause before it had sent',
  upstream_timeout: 'The time limit came before UNdata had sent',
  upstream_unavailable: 'UNdata did not answer for',
} as const satisfies Record<UpstreamReason, string>;

/** Series without their coverage, or with it and without the places asked for, by reason. */
export function unreadFiguresNotice({ figures, places }: PageReads['unread']): string | undefined {
  const uncovered = new Set(figures.map(({ series }) => series));
  const sentences = [
    ...failuresOf(figures, 'the coverage of'),
    ...failuresOf(
      places.filter(({ series }) => !uncovered.has(series)),
      'the figures of the places asked for in',
    ),
  ];
  if (sentences.length === 0) return;
  return `${sentences.join(' ')} That does not mean there is no data. Send the same call again; what did arrive is kept.`;
}

const failuresOf = (unread: readonly DeferredSeries[], what: string): string[] =>
  Array.from(
    Map.groupBy(unread, ({ reason }) => reason),
    ([reason, group]) =>
      `${FAILURES[reason]} ${what} ${listOf(group.map(({ series }) => series))}.`,
  );
