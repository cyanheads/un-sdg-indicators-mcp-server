/**
 * @fileoverview The functions and types a query may use, by what they give back, and what to use in
 * place of some that it may not.
 *
 * Module contract: every function in the engine that is not named here is refused, so a new one is
 * refused until someone has looked at what it gives back. Names are as the engine's parse has them.
 *
 * @module services/canvas/sql-functions
 */

const words = (text: string): readonly string[] => text.trim().split(/\s+/);

/** These give a number, a date, a truth value or one word or character, whatever they are given. */
const NUMBERS = words(`
  + - * / // % ** ^ @ & | << >> ~ !__postfix ^@ ~~ !~~ ~~* !~~* ~~~
  like_escape not_like_escape ilike_escape not_ilike_escape
  abs acos acosh add asin asinh atan atan2 atanh bit_count cbrt ceil ceiling cos cosh cot degrees
  divide even exp factorial fdiv floor fmod gamma gcd greatest_common_divisor isfinite isinf isnan lcm
  least_common_multiple lgamma ln log log10 log2 mod multiply nextafter pi pow power radians random
  round round_even roundbankers sign signbit sin sinh sqrt subtract tan tanh trunc xor
  approx_count_distinct approx_quantile avg bit_and bit_or bit_xor bool_and bool_or corr count count_if
  count_star countif covar_pop covar_samp cume_dist dense_rank entropy favg fsum geomean geometric_mean
  kahan_sum kurtosis kurtosis_pop mad mean ntile percent_rank product rank rank_dense regr_avgx
  regr_avgy regr_count regr_intercept regr_r2 regr_slope regr_sxx regr_sxy regr_syy row_number sem
  skewness stddev stddev_pop stddev_samp sum sum_no_overflow sumkahan var_pop var_samp variance wavg
  weighted_avg
  ascii char_length character_length chr contains ends_with instr len length ord position prefix
  regexp_full_match regexp_matches starts_with strlen strpos suffix typeof unicode
  array_contains list_contains list_has
  age century current_date date_add date_diff date_part date_sub date_trunc datediff datepart datesub
  datetrunc day dayname dayofmonth dayofweek dayofyear days_in_month decade epoch isodow isoyear
  last_day make_date month monthname now quarter strptime time_bucket to_days to_months to_years today
  try_strptime week weekday weekofyear year yearweek
`);

/** These give back one of the values they are given. */
const VALUES = words(`
  any_value arbitrary arg_max arg_max_null arg_max_nulls_last arg_min arg_min_null arg_min_nulls_last
  argmax argmin constant_or_null first first_value greatest if lag last last_value lead least max
  max_by median min min_by mode nth_value nullif quantile quantile_cont quantile_disc unnest
`);

/**
 * These write a new text, no longer than those they are given together. `TEXT_GROWTH` and
 * `SET_BY_CONSTANT` have the exceptions, and `replace` is measured by what it puts in.
 */
const TEXTS = words(`
  concat concat_ws format || lcase left lower lpad ltrim printf regexp_extract regexp_replace repeat replace
  reverse right rpad rtrim split_part strftime strip_accents substr substring translate trim ucase upper
`);

/** These give back everything a column holds, as one value. */
export const COLLECTED: ReadonlySet<unknown> = new Set(
  words('array_agg group_concat histogram list listagg string_agg'),
);

/** These give rows in FROM, a batch at a time. */
export const ROW_SOURCES: ReadonlySet<unknown> = new Set(['generate_series', 'range', 'unnest']);

/** A list written out, as in `quantile_cont(value, [0.25, 0.75])`. */
export const LIST = 'list_value';

/** With a list of them, these give a list back. */
export const QUANTILES: ReadonlySet<unknown> = new Set(
  words('approx_quantile quantile quantile_cont quantile_disc'),
);

/** What a list is written out for. */
export const LIST_TAKERS: ReadonlySet<unknown> = new Set([
  ...QUANTILES,
  ...words('array_contains contains histogram list_contains list_has unnest'),
]);

export const TEXT_BUILDERS: ReadonlySet<unknown> = new Set(TEXTS);

/** How many times as long as its arguments the text of one of these can be. */
export const TEXT_GROWTH: ReadonlyMap<unknown, number> = new Map([
  ['regexp_replace', 2],
  // `%c` and `%A` write up to 19 characters for two.
  ['strftime', 16],
  // A letter can have four bytes, and the one it takes the place of a single one.
  ['translate', 4],
]);

/** How long the text of these gets is up to one argument, which has to be a constant. Each with a call that shows it. */
export const SET_BY_CONSTANT: ReadonlyMap<
  unknown,
  { readonly as: string; readonly what: 'length' | 'pattern' }
> = new Map([
  ['format', { as: "format('{:.1f}', value)", what: 'pattern' }],
  ['lpad', { as: "lpad(m49, 3, '0')", what: 'length' }],
  ['printf', { as: "printf('%.1f', value)", what: 'pattern' }],
  ['repeat', { as: "repeat('*', 10)", what: 'length' }],
  ['rpad', { as: "rpad(area, 40, '.')", what: 'length' }],
]);

/** What the text of one of these weighs, as a multiple of its length. */
export const TEXT_WORK: ReadonlyMap<unknown, number> = new Map([['split_part', 32]]);

/** How many times the engine writes out the arguments of these. */
export const COPIES: ReadonlyMap<unknown, number> = new Map([
  ['nullif', 2],
  ['split_part', 2],
]);

/** Which argument of these says how many characters of the first they keep. */
export const TEXT_CUTS: ReadonlyMap<unknown, number> = new Map([
  ['left', 1],
  ['right', 1],
  ['substr', 2],
  ['substring', 2],
]);

/** The size of what these give back is that of their arguments. */
export const KEEPS_WIDTH: ReadonlySet<unknown> = new Set([...VALUES, ...COLLECTED, LIST]);

/** Aggregates of one value that turn into lists when they are also given a number, and how many arguments they have without it. */
export const WITHOUT_COUNT: ReadonlyMap<unknown, number> = new Map([
  ['max', 1],
  ['min', 1],
  ...words(
    'arg_max arg_max_null arg_max_nulls_last arg_min arg_min_null arg_min_nulls_last argmax argmin max_by min_by',
  ).map((name): [string, number] => [name, 2]),
]);

/** What a SELECT list, a condition or an order may call. */
export const FUNCTIONS: ReadonlySet<unknown> = new Set([
  ...NUMBERS,
  ...VALUES,
  ...TEXTS,
  ...COLLECTED,
  LIST,
]);

/** The words among them, for a name that was misspelt. */
export const FUNCTION_NAMES: readonly string[] = [
  ...NUMBERS,
  ...VALUES,
  ...TEXTS,
  ...COLLECTED,
].filter((name): name is string => typeof name === 'string' && /^[a-z][a-z0-9_]+$/.test(name));

/** The types a value may be cast to, in lower case. Each holds one number, text, truth value or date. */
export const CAST_TYPES: ReadonlySet<string> = new Set([
  ...words(
    'bigint bool boolean dec decimal double float float4 float8 hugeint int int1 int2 int4 int8',
  ),
  ...words('int16 int32 int64 int128 integer integral long logical numeric real short signed'),
  ...words('smallint tinyint ubigint uhugeint uinteger usmallint utinyint'),
  ...words('uint8 uint16 uint32 uint64 uint128 date datetime interval time timestamp timestamptz'),
  'timestamp with time zone',
  ...words('bpchar char nvarchar string text varchar'),
]);

/** Those of them that make a text. */
export const TEXT_TYPES: ReadonlySet<string> = new Set(
  words('bpchar char nvarchar string text varchar'),
);

const SPLIT = "split_part(x, ';', 1) gives one part of a text.";
const FORMATTED = "format('{:.1f}', x) makes the same text.";
const COMPARED = 'Compare with lower(a) = lower(b), or with contains(a, b).';
const STEPS =
  'floor(value / 10) * 10 puts values into steps of ten, and year - year % 5 puts years into fives.';
const EITHER = "CASE WHEN value > 10 THEN 'high' ELSE 'low' END chooses between two values.";
const FILLED = 'coalesce(value, 0) gives the first value that is not NULL.';
const OBJECTS =
  'Select the columns on their own, since every row of the result comes back as an object.';

/** What does the job of a function that is refused. */
export const INSTEAD: ReadonlyMap<unknown, string> = new Map([
  ['approx_top_k', 'Count with GROUP BY, and take the first with ORDER BY and LIMIT.'],
  ['damerau_levenshtein', COMPARED],
  ['decode', EITHER],
  ['editdist3', COMPARED],
  ['equi_width_bins', STEPS],
  ['generate_series', 'It works in FROM, as in SELECT * FROM generate_series(2015, 2026).'],
  ['histogram', 'In the SELECT list, histogram counts each value.'],
  ['histogram_values', 'In the SELECT list, histogram counts each value.'],
  ['iif', EITHER],
  ['isnull', FILLED],
  ['jaro_similarity', COMPARED],
  ['jaro_winkler_similarity', COMPARED],
  ['json_object', OBJECTS],
  ['levenshtein', COMPARED],
  ['map', OBJECTS],
  ['nvl', FILLED],
  ['range', 'It works in FROM, as in SELECT * FROM range(2015, 2026).'],
  ['regexp_split_to_array', SPLIT],
  ['row', OBJECTS],
  ['row_to_json', OBJECTS],
  ['split', SPLIT],
  ['str_split', SPLIT],
  ['string_split', SPLIT],
  ['string_split_regex', SPLIT],
  ['string_to_array', SPLIT],
  ['struct_pack', OBJECTS],
  ['to_char', FORMATTED],
  ['to_json', OBJECTS],
  ['width_bucket', STEPS],
]);
