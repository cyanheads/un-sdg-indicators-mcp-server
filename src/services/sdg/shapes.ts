/**
 * @fileoverview Zod shapes that more than one tool uses, and the types inferred from them.
 *
 * Spread a shape to flatten it into a larger object, `z.object({ rank: …, ...figureShape })`, or wrap
 * it in `z.object(…)` where it stands alone.
 *
 * @module services/sdg/shapes
 */

import { z } from '@cyanheads/mcp-ts-core';
import { AREA_KINDS, type BreakdownName, SERIES_STATES } from './types.js';

type TypeOf<Shape extends z.ZodRawShape> = z.infer<z.ZodObject<Shape>>;

/** A place. An `Area` can be returned as it is. */
export const areaRefShape = {
  name: z.string().describe('Name of the place as the source writes it.'),
  m49: z.string().describe('M49 code without leading zeros.'),
  iso2: z.string().optional().describe('ISO 3166-1 alpha-2 code, for countries.'),
  iso3: z.string().optional().describe('ISO 3166-1 alpha-3 code, for countries.'),
  kind: z
    .enum(AREA_KINDS)
    .describe(
      'country, region, group (such as the least developed countries), or other (parts of countries, former states, sea areas, unallocated aid).',
    ),
};
export type AreaRef = TypeOf<typeof areaRefShape>;

/** One published figure. */
export const figureShape = {
  year: z.number().int().describe('Year the source files the figure under.'),
  period_covered: z
    .string()
    .optional()
    .describe('Period the figure covers, as the source writes it, when it is not simply the year.'),
  value: z
    .number()
    .nullable()
    .describe(
      'The figure as published, in the unit of its series, which can be thousands or millions. Null when the source publishes only a bound or a range.',
    ),
  value_text: z
    .string()
    .optional()
    .describe(
      'What the source publishes in place of one number: a bound such as "<2.5", or a range such as "1100 to 2100", whose ends are lower and upper.',
    ),
  value_scaled: z
    .number()
    .optional()
    .describe(
      'The figure in the base unit, when it is published in thousands, millions and so on.',
    ),
  lower: z
    .number()
    .optional()
    .describe('Lower bound of the uncertainty interval, or of a published range.'),
  upper: z
    .number()
    .optional()
    .describe('Upper bound of the uncertainty interval, or of a published range.'),
  nature: z
    .string()
    .optional()
    .describe(
      'How the figure came about: country data, country adjusted, estimated, modelled, or global monitoring. "not applicable (aggregate)" on regions and groups.',
    ),
  status: z
    .string()
    .optional()
    .describe('A qualification by the source that changes how the figure reads.'),
};
export type Figure = TypeOf<typeof figureShape>;

/** Category labels by dimension. A dimension at its total is absent. */
export const breakdownShape = {
  sex: z.string().optional().describe('Sex.'),
  age: z.string().optional().describe('Age group.'),
  location: z.string().optional().describe('Urban, rural, or another degree of urbanisation.'),
  wealth: z.string().optional().describe('Income or wealth group.'),
  education: z.string().optional().describe('Level of education.'),
  occupation: z.string().optional().describe('Occupation.'),
  place: z.string().optional().describe('City, site or partner country.'),
  category: z.string().optional().describe('Category specific to the series.'),
  disability: z.string().optional().describe('Disability status.'),
  activity: z.string().optional().describe('Economic activity.'),
  product: z.string().optional().describe('Product or material.'),
} satisfies Record<BreakdownName, z.ZodOptional<z.ZodString>>;
export type Breakdown = TypeOf<typeof breakdownShape>;

/** The difference between two figures of one line. */
export const changeShape = {
  absolute: z
    .number()
    .describe('Last value minus first value. In percentage points when the unit is percent.'),
  percent: z
    .number()
    .nullable()
    .describe('Relative change in percent. Null when the first value is 0.'),
  first_year: z.number().int().describe('Year of the first value.'),
  last_year: z.number().int().describe('Year of the last value.'),
  unit: z.string().describe('Unit of the absolute change.'),
};
export type Change = TypeOf<typeof changeShape>;

/** Something that differs between two figures, or breaks between them. */
export const comparabilityShape = {
  kind: z
    .enum(['source', 'nature', 'status', 'note', 'series_break'])
    .describe(
      'What differs. note: the comments, apart from the period an average is over. series_break: the source states a break between the two years.',
    ),
  detail: z.string().describe('The two sides, or what the source says about the break.'),
};
export type Comparability = TypeOf<typeof comparabilityShape>;

/** A span of years. */
export const reachShape = {
  first_year: z.number().int().describe('First year with a published value.'),
  last_year: z.number().int().describe('Last year with a published value.'),
};
export type Reach = TypeOf<typeof reachShape>;

/** A source or a note, listed once per page. */
export const textShape = {
  id: z.number().int().describe('Number the rows point at.'),
  text: z.string().describe('The text as the source publishes it.'),
};
export type Text = TypeOf<typeof textShape>;

/** A series named by the caller that the source lists and publishes nothing for. */
export const emptySeriesShape = {
  code: z.string().describe('Series code.'),
  title: z.string().nullable().describe('Series title. Null when the source publishes none.'),
  indicator: z
    .string()
    .nullable()
    .describe('Official indicator number. Null when the source ties the series to none.'),
  state: z
    .enum(SERIES_STATES)
    .exclude(['published'])
    .describe('no_data: listed, with no figure for any place. retired: withdrawn by the source.'),
  source_note: z.string().optional().describe('The reason the source gives, when it gives one.'),
  same_indicator: z
    .array(
      z
        .object({
          code: z.string().describe('Series code.'),
          title: z
            .string()
            .nullable()
            .describe('Series title. Null when the source publishes none.'),
        })
        .describe('One series.'),
    )
    .describe('Published series of the same indicator.'),
};
export type EmptySeries = TypeOf<typeof emptySeriesShape>;

/** An input that is a code or not the name the source uses. */
export const resolvedAreaShape = {
  input: z.string().describe('The place as sent.'),
  name: z.string().describe('Name of the place as the source writes it.'),
  m49: z.string().describe('M49 code without leading zeros.'),
};
export type ResolvedArea = TypeOf<typeof resolvedAreaShape>;

/** An input that led to no single place. */
export const unresolvedAreaShape = {
  input: z.string().describe('The place as sent.'),
  reason: z
    .enum(['ambiguous', 'unknown'])
    .describe('ambiguous: it fits several places. unknown: it fits none.'),
  candidates: z
    .array(z.object(areaRefShape).describe('One place.'))
    .describe('Places it could mean. Send the M49 code of the right one.'),
};
export type UnresolvedArea = TypeOf<typeof unresolvedAreaShape>;

const whereShape = {
  sex: z.string().optional().describe('Such as "Female".'),
  age: z.string().optional().describe('Such as "15 to 24 years old".'),
  location: z.string().optional().describe('Such as "Rural".'),
  wealth: z.string().optional().describe('Such as "Quintile 1 (poorest)".'),
  education: z.string().optional().describe('Such as "Primary education".'),
  occupation: z.string().optional().describe('Such as "Professionals".'),
  place: z.string().optional().describe('A city, site or partner country, by name.'),
  category: z.string().optional().describe('A category specific to the series.'),
  disability: z.string().optional().describe('Such as "Persons with disability".'),
  activity: z.string().optional().describe('Such as "Manufacturing".'),
  product: z.string().optional().describe('A product or material.'),
} satisfies Record<BreakdownName, z.ZodOptional<z.ZodString>>;

/**
 * The `where` input. Strict, because a misspelt dimension that was dropped would answer another
 * question. A blank entry is unset; `resolvePins` treats it so.
 */
export const whereInput = z
  .strictObject(whereShape)
  .optional()
  .describe(
    'Keep only these categories, one per dimension, by label or code: {"sex": "female"}. Case and accents are ignored, and common names work: women, 15-24, 15+, rural areas, poorest, primary, or the city alone of a label such as Antioquia_Medellín. Dimensions left out use the overall figure when there is one. sdg_describe_indicator lists the categories of a series.',
  );
export type Where = NonNullable<z.infer<typeof whereInput>>;
