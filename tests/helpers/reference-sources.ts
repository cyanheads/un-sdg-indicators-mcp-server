/**
 * @fileoverview Complete pages for the reference-data script, small enough to damage one line at a
 * time. They hold the rows of the bundled tables in the markup of the saved excerpts, which test the
 * reading of that markup itself.
 * @module tests/helpers/reference-sources
 */

import { GOALS, INDICATORS, TARGETS } from '@/data/framework.generated.js';
import { COUNTRIES, SOURCE_AREAS } from '@/data/m49.generated.js';
import type { CountryRow } from '@/data/types.js';
import type { Sources } from '../../scripts/build-reference-data.js';

const ENTITIES: Readonly<Record<string, string>> = {
  '"': '&quot;',
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
};

const escapeHtml = (text: string): string =>
  text.replace(/["&<>]/g, (character) => ENTITIES[character] ?? character);

/** Three digits, as the M49 page prints a code. Blank for none. */
const padded = (code = ''): string => (code === '' ? '' : code.padStart(3, '0'));

function writeFrameworkPage(): string {
  const goals = GOALS.map(({ goal, title }) => {
    const targets = TARGETS.filter((target) => target.goal === goal).map((target) => {
      const indicators = INDICATORS.filter((row) => row.target === target.target).map(
        (row) => `<li><small>
<strong>Indicator ${row.indicator}:</strong> ${escapeHtml(row.title)}
</small><ul>
${row.metadataUrls.map((url) => `<a href="${new URL(url).pathname}">PDF</a>`).join('\n')}
</ul></li>`,
      );
      return `<h5>Target ${target.target}: ${escapeHtml(target.title)}</h5>\n${indicators.join('\n')}`;
    });
    return `<h4>Goal ${goal}. ${escapeHtml(title)}</h4>\n${targets.join('\n')}`;
  });
  return `<html><body>
<h4>Goal 0. A menu outside the list</h4>
<div class="col-md-9" id="DivIdToPrint">
${goals.join('\n')}
</div>
<footer></footer></body></html>
`;
}

const M49_HEADER = [
  'Global Code',
  'Global Name',
  'Region Code',
  'Region Name',
  'Sub-region Code',
  'Sub-region Name',
  'Intermediate Region Code',
  'Intermediate Region Name',
  'Country or Area',
  'M49 Code',
  'ISO-alpha2 Code',
  'ISO-alpha3 Code',
  'Least Developed Countries (LDC)',
  'Land Locked Developing Countries (LLDC)',
  'Small Island Developing States (SIDS)',
];

const CHECK_MARK = '<i class="fa fa-check-circle"></i><span>x</span>';

const writeCells = (cells: readonly string[]): string =>
  `<tr>\n${cells.map((cell) => `<td>${cell}</td>`).join('\n')}\n<!--<td>Developing</td>-->\n</tr>`;

function writeM49Page(): string {
  const tables = (['en', 'zh', 'ru', 'fr', 'es', 'ar'] as const).map((language) => {
    const rows = COUNTRIES.map((row: CountryRow) =>
      writeCells([
        '001',
        'World',
        padded(row.region),
        '',
        padded(row.subRegion),
        '',
        padded(row.intermediateRegion),
        '',
        escapeHtml(row.names[language]),
        padded(row.m49),
        row.iso2,
        row.iso3,
        ...[row.ldc, row.lldc, row.sids].map((flag) => (flag ? CHECK_MARK : ' ')),
      ]),
    );
    return `<table id = "downloadTable${language.toUpperCase()}">
<thead>${writeCells(M49_HEADER)}</thead>
<tbody>
${rows.join('\n')}
</tbody></table>`;
  });
  return `<html><body>\n${tables.join('\n')}\n</body></html>\n`;
}

const writeStructure = (content: string): string => `<?xml version="1.0" encoding="utf-8"?>
<message:Structure xmlns:message="m" xmlns:structure="s" xmlns:common="c">
<message:Structures>
${content}
</message:Structures>
</message:Structure>
`;

const writeAreaCode = ({ m49, name }: { readonly m49: string; readonly name: string }): string =>
  `<structure:Code id="${m49}"><common:Name xml:lang="en">${escapeHtml(name)}</common:Name></structure:Code>`;

const writeSeriesCode = ({ indicator }: { readonly indicator: string }): string =>
  `<structure:Code id="XX_${indicator}"><common:Annotations><common:Annotation><common:AnnotationType>Indicator</common:AnnotationType><common:AnnotationText xml:lang="en">${indicator}</common:AnnotationText></common:Annotation></common:Annotations><common:Name xml:lang="en">Series</common:Name></structure:Code>`;

/** The bodies that the script builds the bundled tables from. */
export function writeSources(): Sources {
  return {
    coverage: writeStructure(`<structure:Constraints><structure:ContentConstraint id="CC">
<structure:CubeRegion include="true">
<common:KeyValue id="FREQ"><common:Value>A</common:Value></common:KeyValue>
<common:KeyValue id="REF_AREA">
${SOURCE_AREAS.map(({ m49 }) => `<common:Value>${m49}</common:Value>`).join('\n')}
</common:KeyValue>
</structure:CubeRegion>
</structure:ContentConstraint></structure:Constraints>`),
    framework: writeFrameworkPage(),
    m49: writeM49Page(),
    structure: writeStructure(`<structure:Codelists>
<structure:Codelist id="CL_AREA">
${SOURCE_AREAS.map(writeAreaCode).join('\n')}
</structure:Codelist>
<structure:Codelist id="CL_SERIES">
${INDICATORS.map(writeSeriesCode).join('\n')}
</structure:Codelist>
</structure:Codelists>`),
  };
}

/** Replaces the one occurrence of `from`, a pattern without groups. Fails when there is none or more than one. */
export function replaceOnce(text: string, from: string | RegExp, to: string): string {
  const [before, after, ...others] = text.split(from);
  if (before === undefined || after === undefined || others.length > 0) {
    throw new Error(`The text does not hold ${from} exactly once.`);
  }
  return before + to + after;
}
