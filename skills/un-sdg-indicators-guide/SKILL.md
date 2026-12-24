---
name: un-sdg-indicators-guide
description: Turn a question about development or the Sustainable Development Goals into a figure that holds up, with the sdg_* tools. Covers picking the right series, series with no headline figure, bounds and missing values, comparing, ranking and trending countries without mixing breakdowns, and what an empty answer proves. Use before quoting, comparing or ranking sdg_* results.
license: Apache-2.0
metadata:
  author: cyanheads
  version: "1.1"
---

## Scope

Country, region and group figures from the UN Global SDG Indicators Database, current release only. It has no on-track verdicts, forecasts, past releases or national SDG portals. A question about a subject outside the 17 goals, or about a province or a company, is for another source. No key is needed.

## Identifiers

| ID | Form | Comes from |
|:--|:--|:--|
| Indicator | `6.1.1`, `6.a.1` | `sdg_search_indicators`, `sdg_get_area_profile` |
| Series | `SH_H2O_SAFE` | The same two, `sdg_describe_indicator`, and the `options` of an answer that asks you to choose |
| Place | M49 code, such as `404` | `sdg_list_reference`, and the candidates named for a place that could not be settled |
| Category for `where` | Label, code or a common name: `Female`, `women`, `0-4`, `rural areas`, `poorest`. For `place`, the city alone | `sdg_describe_indicator`, `available_breakdowns`, and the `options` of `category_needed` |
| `canvas_id` | Opaque | `staged` in an `sdg_query_data` answer |

## Gates

### From a question to the right series

One subject usually has several series, and they are not interchangeable. "Clean water" includes safely managed services (6.1.1) and basic services (1.4.1): different definitions, very different levels, and a country can have one and not the other.

1. For one place, ask for its profile with the subject in plain words. Without a place, search.
2. Read the series titles. The words that tell series apart are in them: basic or safely managed, total or per capita, proportion or number, and in brackets the meaning of coded values.
3. Check `unmatched_words`. Words listed there are not what the answer is about.
4. Before stating what a figure means, read the indicator's definition and limitations. If `names_series` is `false`, the text may define another measure.

When the closest series has no figure for the place, say so first. A series under `similar_with_data` has similar wording and measures something else: name it as a substitute if you use it, never under the first measure's name.

### Why a series has no headline figure

| What you see | What it means | What to do |
|:--|:--|:--|
| `no_total_for` names a dimension | Only categories are published, such as age groups that overlap | Choose one category and name it with the figure. Never add or average the categories |
| `breakdown_used`, or the `breakdown` of a row, names a category you did not ask for | The series exists only for that group, such as females or children under 5 | State the group as part of the figure |
| `no_headline_row` | Categories exist, but no row combines them into an overall figure | Ask again with one of `available_breakdowns` in `where` |
| Rows by `place` | Single cities, sites or partner countries | Never present one as the country |

### Before comparing two places

- Check the categories on both. Each place gets its own headline row, so two places can come back on different breakdowns. The notice says when they do.
- Check the years. "Latest" can be years apart, and `period_covered` shows a figure that is an average over several years.
- Check `nature`. Country data and modelled or estimated figures are produced differently.
- Read `notes`. They record differences in age range, coverage or method.
- A series in national currency (the unit is local currency) cannot be compared across countries.
- Where the title or a note says the numbers are codes (1 = yes, 0 = no), do not do arithmetic on them. A region or the world can hold a count of countries under the same title.
- To find the region or group to set a country beside, call `sdg_list_reference` with topic `area_groups` and the country in `filter`. Not every series has a figure for each of them.
- A regional or group figure is the source's own. An average you compute over countries is not that figure, and must be labelled as yours.
- The notice names the list that a group's members follow and the day it was read. Countries join and leave, so do not state from it alone that a country is, or is not, a member today.

### Ranking and trends

- A ranking uses one category for every country. When it answers `category_needed`, send the offered category in `where`, and say which one you ranked by. A count beside an option is the number of countries it would rank.
- Without a year, a ranking mixes each country's latest figure. For a like-for-like order, send one `year`, and report how many countries that leaves out.
- A published bound ranks at the number it names, so every country at `<2.5` ties. Do not call one of them lowest.
- A country whose latest figure is a range has no rank: `not_ranked` gives `range_only` and the range. Name it beside the ranking, and do not place it by a midpoint.
- High is not good for every measure. Choose `order` from the definition.
- For where one country stands in a group, send the group in `members_of` and the country in `areas`: `named` has its rank whatever the page. Alone in `areas`, it is first of one.
- For who changed most, send `baseline_year` to `sdg_rank_countries`. `lowest` puts the largest fall first. Give both figures with their years, since a country without a figure in that year starts later, and say when `comparability` is not empty.
- `change_in: "percent"` favours countries with a small baseline, and leaves out those at 0 or below. Say which measure you ordered by.
- To compare points in time, send exact `years` to `sdg_query_data`, without `start_year`, `end_year` or `latest_only`. A year without a figure is listed in `years_without_value`, and no near year stands in for it.
- Before calling a move in a series real, read `comparability`: a different source, nature or status at the two ends, or a `series_break`, can account for it.
- `change` is absent for a bound, a range, a change of unit or base period, and coded values. Do not compute one yourself in those cases.
- A change in a percentage is in percentage points; `percent` is relative to the first value.
- `years_without_value` are gaps, not zeroes. Do not fill them in.

### Reading values

- `value` is `null` and `value_text` holds something like `<2.5`, a published bound, or `1100 to 2100`, a published range with its ends in `lower` and `upper`. Quote it as written. It is neither zero nor missing.
- `value_scaled` is present when the unit carries a multiplier. Read `value` with its `unit` ("thousand hectares"), or quote `value_scaled` in the base unit.
- With each figure give its year, unit, category and source organisation. The `citation` of the result covers the page as a whole.

### What an empty answer proves

| Answer | It shows | It does not show |
|:--|:--|:--|
| `without_data`, `missing` with `no_data` | The source publishes no figure for this series and place | That the value is zero, or that the country collects nothing |
| `no_value_in_years` | No figure in the years you asked for | That there is none: see `years_available` |
| `no_such_category` | Nothing for that category | That the series has no figure |
| `not_ranked` | Why the country has no rank. `no_data` has no figure; `range_only`, and by change `no_baseline`, `bound`, `unit_differs` or `baseline_not_positive`, have one, from `last_year` | That the country is at either end, or that nothing is published for it |
| State `no_data` or `retired` | The series is listed with no figure for any place | That the indicator has none: check its other series |
| No search hits | The source does not use those words | That no indicator covers the subject: try the official term |
| `deferred_series` | Not read yet | Anything. Send them again |
| A definition marked `unavailable`, or an upstream error | A request failed | Anything about the data |

## Workflows

### SQL over staged rows

This needs the `stage` input of `sdg_query_data`, which a server without SQL staging does not have. For many rows, stage them, read the tables and columns with `sdg_dataframe_describe`, then query with `sdg_dataframe_query`. Keep the `canvas_id`, since no tool lists canvases, and send it back to `sdg_query_data` to stage a second series beside the first. The tables go when the canvas expires, at the `expires_at` of the last answer that used it.

- `is_headline` separates overall figures from the extra rows of a split. Where a series has no total, every category is a headline row, so also filter or group by the category columns, which read `Total` for a dimension at its total.
- `value` is NULL for a bound or a range, so aggregates skip it silently. Check `value_text` first.
- Filter `area_kind = 'country'` before counting or aggregating countries: regions and groups sit in the same table.
- Name a category column in every GROUP BY that could mix them.
- For one value of each group use `arg_max(value, year)`, or `QUALIFY row_number()` as below.
- For an average by region, group by `region` or `sub_region`, and raise `limit`: five regions over 24 years are 120 rows, and the default is 100. It is an average of countries, not the published regional figure.
- For a pivot, list the values: `SELECT * FROM (PIVOT … ON year IN (2015, 2020) USING first(value))`.

Latest figure per country and age group, from a table of an unemployment series (use your own table name):

```sql
SELECT area, age, year, value, value_text
FROM df_XXXXX_XXXXX
WHERE is_headline AND area_kind = 'country'
QUALIFY row_number() OVER (PARTITION BY m49, age ORDER BY year DESC) = 1
ORDER BY area, age
```
