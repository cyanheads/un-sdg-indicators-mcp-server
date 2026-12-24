/**
 * @fileoverview Row types of the bundled tables. Kept apart from the tables, because two of those
 * files are rewritten by `scripts/build-reference-data.ts`.
 * @module data/types
 */

/** One of the 17 goals. */
export interface GoalRow {
  readonly goal: number;
  /** Without the leading "Goal N.". */
  readonly title: string;
}

/** One of the 169 targets. */
export interface TargetRow {
  readonly goal: number;
  /** Lower-case number: `6.1`, `6.a`. */
  readonly target: string;
  /** Without the leading "Target N.M:". */
  readonly title: string;
}

/** One of the 251 listed indicators, 234 of them unique. */
export interface IndicatorRow {
  /** Numbers the same measure is listed under elsewhere in the framework. */
  readonly alsoListedAs: readonly string[];
  readonly goal: number;
  /** Lower-case number: `6.1.1`, `3.b.1`. */
  readonly indicator: string;
  /** Absolute links to the official PDFs, one to three. Which one covers which series is not published. */
  readonly metadataUrls: readonly string[];
  readonly target: string;
  /** Without the leading "Indicator N.M.K:" and without footnote marks. */
  readonly title: string;
}

/** One country or area of the M49 table. Codes, those of the regions included, have no leading zeros. */
export interface CountryRow {
  readonly intermediateRegion?: string;
  readonly iso2: string;
  readonly iso3: string;
  readonly ldc: boolean;
  readonly lldc: boolean;
  readonly m49: string;
  readonly names: {
    readonly ar: string;
    readonly en: string;
    readonly es: string;
    readonly fr: string;
    readonly ru: string;
    readonly zh: string;
  };
  /** Absent for Antarctica, which M49 puts in no region. */
  readonly region?: string;
  readonly sids: boolean;
  readonly subRegion?: string;
}

/** One of the 406 areas that hold data, under the source's own label. */
export interface SourceAreaRow {
  readonly m49: string;
  readonly name: string;
}

/** A published list that says which countries belong to a region or group. */
export interface GroupSourceRow {
  /** With its article, to stand inside a sentence. */
  readonly name: string;
  /** The day the rows here were read from it, as YYYY-MM-DD. */
  readonly retrieved: string;
  readonly url: string;
}

/** An area above the country level that the M49 columns do not spell out. */
export type AreaGroupRow = {
  readonly kind: 'group' | 'region';
  readonly m49: string;
} & (
  | {
      /**
       * Members of the areas in `of` taken together, less those in `except`. A country in either list
       * counts as itself.
       */
      readonly members: { readonly except?: readonly string[]; readonly of: readonly string[] };
      /** The list they follow. */
      readonly source: 'eu' | 'm49' | 'sdg';
    }
  /** No member list is published. */
  | { readonly members: null }
);

/** Another name for one area. */
export interface AreaAliasRow {
  readonly alias: string;
  readonly m49: string;
}

/** A name that means several places, even where it equals one label exactly. */
export interface AmbiguousNameRow {
  readonly candidates: readonly string[];
  readonly name: string;
}

/** ISO codes of a country that the M49 table leaves out. */
export interface ExtraCountryRow {
  readonly iso2: string;
  readonly iso3: string;
  readonly m49: string;
}

/** A phrase people use, and the phrases the source uses for it. */
export interface SynonymRow {
  readonly means: readonly string[];
  readonly phrase: string;
}
