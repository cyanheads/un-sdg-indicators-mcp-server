/**
 * @fileoverview Domain types shared by the services, and the dimension names in one table.
 *
 * Conventions that hold for every module here:
 * - An area is its M49 code without leading zeros (`4`, not `004`), as the source writes it.
 * - A series is its code as the source writes it. Only `Catalog.series` is keyed by the upper-cased code.
 * - Upstream strings are keys in a `Map` only.
 *
 * @module services/sdg/types
 */

/** The breakdown dimensions, in the order of the source's data key. */
export const DIMENSION_IDS = [
  'SEX',
  'AGE',
  'URBANISATION',
  'INCOME_WEALTH_QUANTILE',
  'EDUCATION_LEV',
  'OCCUPATION',
  'CUST_BREAKDOWN',
  'COMPOSITE_BREAKDOWN',
  'DISABILITY_STATUS',
  'ACTIVITY',
  'PRODUCT',
] as const;

/** A breakdown dimension, by its name at the source. */
export type DimensionId = (typeof DIMENSION_IDS)[number];

/** The name each dimension has in every input and output of the tools. */
export const DIMENSION_NAMES = {
  SEX: 'sex',
  AGE: 'age',
  URBANISATION: 'location',
  INCOME_WEALTH_QUANTILE: 'wealth',
  EDUCATION_LEV: 'education',
  OCCUPATION: 'occupation',
  CUST_BREAKDOWN: 'place',
  COMPOSITE_BREAKDOWN: 'category',
  DISABILITY_STATUS: 'disability',
  ACTIVITY: 'activity',
  PRODUCT: 'product',
} as const satisfies Record<DimensionId, string>;

/** A breakdown dimension, by its name in the tools. */
export type BreakdownName = (typeof DIMENSION_NAMES)[DimensionId];

/** The tool names in key order, for an enum input. */
export const BREAKDOWN_NAMES: readonly BreakdownName[] = DIMENSION_IDS.map(
  (id) => DIMENSION_NAMES[id],
);

/** The code every dimension uses for "not broken down". */
export const TOTAL = '_T';

/** Unit code of a figure in the country's own currency. Such figures are never ordered or compared across countries. */
export const NATIONAL_CURRENCY = 'CUR_LCU';

/** What the source publishes for one observation. */
export type ObsValue =
  | { readonly kind: 'number'; readonly value: number }
  | {
      readonly kind: 'bound';
      readonly bound: number;
      readonly op: '<' | '<=' | '>' | '>=';
      /** As published: `<2.5`. */
      readonly text: string;
    }
  /** Two ends and no number between them. The ends are `lower` and `upper` of the observation. */
  | {
      readonly kind: 'range';
      /** `1100 to 2100`. */
      readonly text: string;
    }
  /** A row without a figure. Counted when the headline rule decides, never shown as a value. */
  | { readonly kind: 'placeholder' };

/** One row of the source. */
export interface Observation {
  readonly area: string;
  /** Year or years an index is relative to. */
  readonly basePeriod?: string;
  /** `COMMENT_OBS`, whole, the `Obs_Value = <2.5;` prefix of a bound included. */
  readonly comment?: string;
  /** Codes. Rows of one series, place and breakdown share one object. */
  readonly dims: Readonly<Record<DimensionId, string>>;
  readonly lower?: number;
  readonly nature: string;
  /** `TIME_DETAIL`, present only when it differs from the year. */
  readonly periodCovered?: string;
  /**
   * Label of the `CUST_BREAKDOWN` code on this row. The codes are reused between countries and
   * series, so this label, never the code, says which place is meant.
   */
  readonly placeLabel?: string;
  readonly series: string;
  /** `COMMENT_TS`, a comment on the whole line. */
  readonly seriesComment?: string;
  readonly source?: string;
  readonly status: string;
  readonly unitCode: string;
  /** Power of ten. */
  readonly unitMult: number;
  /** `YYYY-MM-DD`. */
  readonly updated: string;
  readonly upper?: number;
  readonly value: ObsValue;
  readonly year: number;
}

/** Whether the source publishes anything for a series it lists. */
export const SERIES_STATES = ['published', 'no_data', 'retired'] as const;

/** See `SERIES_STATES`. */
export type SeriesState = (typeof SERIES_STATES)[number];

/** One series of the source. */
export interface SeriesInfo {
  readonly code: string;
  /** Official numbers, none to three. A published series has none only when the code list leaves it out and its report could not be read. */
  readonly indicators: readonly string[];
  /** The source's own words on why a series is retired. */
  readonly sourceNote?: string;
  readonly state: SeriesState;
  /** Null when the source publishes none. */
  readonly title: string | null;
}

/** What the source says it holds for a key. An empty one means it holds nothing. */
export interface Coverage {
  readonly areas: ReadonlySet<string>;
  /** Codes in use per dimension, `_T` included. */
  readonly codes: ReadonlyMap<DimensionId, readonly string[]>;
  /** Rows, unpublished placeholders included. */
  readonly observations: number;
  readonly series: ReadonlySet<string>;
  /** First and last year of the rows, placeholders included. Absent when there are none. */
  readonly years?: { readonly first: number; readonly last: number };
}

/** A column whose codes have labels in the structure. */
export type LabelledColumn =
  DimensionId | 'NATURE' | 'OBS_STATUS' | 'REF_AREA' | 'UNIT_MEASURE' | 'UNIT_MULT';

/** Code to text, per column. */
export type Labels = ReadonlyMap<LabelledColumn, ReadonlyMap<string, string>>;

/** The source's structure at one version. Never changed once built, so it can key a derived index. */
export interface Catalog {
  readonly areasWithData: ReadonlySet<string>;
  /** Longer explanations, only where the source gives one that says more than the label. */
  readonly descriptions: Labels;
  readonly labels: Labels;
  /** Epoch milliseconds. */
  readonly loadedAt: number;
  /** Rows in the whole database, unpublished placeholders included. */
  readonly observations: number;
  /** Every listed series in the source's order, by upper-cased code. */
  readonly series: ReadonlyMap<string, SeriesInfo>;
  /** Published codes without an indicator whose metadata could not yet be read. */
  readonly unreadReports: readonly string[];
  /** Version of the structure, which changes with a release. */
  readonly version: string;
  readonly years: { readonly first: number; readonly last: number };
}

/**
 * The value that tells categories of one dimension apart: the code, except for `CUST_BREAKDOWN`,
 * where it is the row's own label. `_T` is the total in every dimension.
 */
export type CategoryKey = string;

/** Categories per dimension. */
export type CategoriesInUse = ReadonlyMap<DimensionId, ReadonlySet<CategoryKey>>;

/**
 * Dimensions fixed by the caller's `where`, applied before the headline rule. A label can stand for
 * several codes ("Primary education" has one in each of two classifications), hence a set.
 */
export type Pins = ReadonlyMap<DimensionId, ReadonlySet<CategoryKey>>;

/** What the headline rule settles, before any row is picked. */
export interface Decision {
  /** Dimensions with several categories and no total. Every category of them is returned. */
  readonly noTotalFor: readonly DimensionId[];
  /** The category used per settled dimension, `_T` included. */
  readonly used: ReadonlyMap<DimensionId, CategoryKey>;
}

/** A decision and the rows it picks. No rows from a non-empty input means that no combination has a headline. */
export interface Selection extends Decision {
  readonly rows: readonly Observation[];
}

/** What an area is. Only a `country` is ranked. */
export const AREA_KINDS = ['country', 'region', 'group', 'other'] as const;

/** See `AREA_KINDS`. */
export type AreaKind = (typeof AREA_KINDS)[number];

/** One of the areas that hold data. */
export interface Area {
  readonly iso2?: string;
  readonly iso3?: string;
  readonly kind: AreaKind;
  readonly m49: string;
  /** The source's own label. */
  readonly name: string;
}

/** What a place name comes to. */
export type AreaResolution =
  | {
      readonly kind: 'resolved';
      readonly area: Area;
      /** The input, when it differs from the label. */
      readonly from?: string;
    }
  | { readonly kind: 'ambiguous'; readonly candidates: readonly Area[] }
  /** The candidates share every word of the input. None is ever chosen, not even a single one. */
  | { readonly kind: 'unknown'; readonly candidates: readonly Area[] };
