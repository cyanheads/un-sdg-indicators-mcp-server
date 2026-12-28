---
name: un-sdg-indicators-guide
description: Turn a question about development or the Sustainable Development Goals into a figure that holds up, with the sdg_* tools. Covers picking the right series, series with no headline figure, bounds and missing values, comparing, ranking and trending countries without mixing breakdowns, and what an empty answer proves. Use before quoting, comparing or ranking sdg_* results.
license: Apache-2.0
metadata:
  author: cyanheads
  version: "1.2"
---

## Scope

Country, region and group figures from the UN Global SDG Indicators Database, current release only. It has no on-track verdicts, forecasts, past releases or national SDG portals. A question about a subject outside the 17 goals, or about a province or a company, is for another source. No key is needed.

## Identifiers

| ID | Form | Comes from |
|:--|:--|:--|
| Indicator | `6.1.1`, `6.a.1` | `sdg_search_indicators`, `sdg_get_area_profile` |
| Series | `SH_H2O_SAFE` | The same two, `sdg_describe_indicator`, and the `options` of an answer that asks you to choose |
| Place | M49 code, such as `404` | `sdg_list_reference`, and the candidates named for a place that could not be settled |
| Category for `where` | Label, code or a common name: `Female`, `women`, `both` for the sex total, `0-4`, `rural areas`, `poorest`. For `place`, use the returned label to distinguish cities with the same name | `sdg_describe_indicator`, `available_breakdowns`, and the `options` of `category_needed` |
| `canvas_id` | Opaque | `staged` in an `sdg_query_data` answer |

## Gates

### From a question to the right series

One subject usually has several series, and they are not interchangeable. "Clean water" includes safely managed services (6.1.1) and basic services (1.4.1): different definitions, very different levels, and a country can have one and not the other.

1. For one place, ask for its profile with the subject in plain words. Without a place, search.
2. Read the series titles. The words that tell series apart are in them: basic or safely managed, total or per capita, proportion or number, and in brackets the meaning of coded values.
3. Check `unmatched_words` and the notice. Search never evaluated words it left out at a limit. Search those separately if they change the question.
4. Before stating what a figure means, read the indicator's definition and limitations. If `names_series` is `false`, the text may define another measure.

When the closest series has no figure for the place, say so first. A series under `similar_with_data` has similar wording and measures something else: name it as a substitute if you use it, never under the first measure's name.

### Why a series has no headline figure

| What you see | What it means | What to do |
|:--|:--|:--|
| `no_total_for` names a dimension | Only categories are published, such as age groups that overlap | Choose one category and name it with the figure. Never add or average the categories |
| `breakdown_used`, or the `breakdown` of a row, names a category you did not ask for | The series exists only for that group, such as females or children under 5 | State the group as part of the figure |
| `no_headline_row` | Categories exist, but no row combines them into an overall figure | Ask again with one of `available_breakdowns` in `where` |
| Rows by `place` | Single cities, sites or partner countries | Never present one as the country |

When a profile or a missing entry shows only some categories, query that series and place with `breakdown: ["all"]` and `latest_only: true`. Omit `where` and year filters. Start at offset zero because profiles order categories by date. Follow `next_offset` and use the label on the row. A full combination may include dimensions the preview left out.

### Before comparing two places

- Check the categories on both. Each place gets its own headline row, so two places can come back on different breakdowns. The notice says when they do.
- Check the years. “Latest” can be years apart. Read `period_covered` for a specific date, a different reference year or a period spanning several years.
- Check `nature`. Country data and modelled or estimated figures are produced differently.
- Read `notes`. They record differences in age range, coverage or method.
- A series in national currency (the unit is local currency) cannot be compared across countries.
- Where the title or a note says the numbers are codes (1 = yes, 0 = no), do not do arithmetic on them. A region or the world can hold a count of countries under the same title.
- To find the region or group to set a country beside, call `sdg_list_reference` with topic `area_groups` and the country in `filter`. Not every series has a figure for each of them.
- A regional or group figure is the source's own. An average you compute over countries is not that figure, and must be labelled as yours.
- The `area_groups` notice identifies the membership list and the date it was read. Check the latest list before claiming that a country belongs to a group today.

### Ranking and trends

- A ranking uses one category for every country. For `category_needed`, send an offered category in `where` and report which one you chose. A count beside an option gives the number of countries it would rank. If `options_total` is zero, use the all-category query above with the same `areas` and `members_of` (or `members_of: "World"` for the default). A city label goes in `where.place`.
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
- A span checks gaps only inside catalogue coverage. Read the notice for excluded years. Check `missing` too, since a breakdown with only placeholders in the requested years can appear there beside other breakdowns with figures. Never fill a gap with zero.

### Reading values

- `value` is `null` and `value_text` holds something like `<2.5`, a published bound, or `1100 to 2100`, a published range with its ends in `lower` and `upper`. Quote it as written. It is neither zero nor missing.
- `value_scaled` is present when the unit carries a multiplier. Read `value` with its `unit` ("thousand hectares"), or quote `value_scaled` in the base unit.
- With each figure give its year, unit, category and source organisation. The `citation` of the result covers the page as a whole.

### What an empty answer proves

| Answer | It shows | It does not show |
|:--|:--|:--|
| `without_data`, `missing` with `no_data` | The source publishes no figure for this series, place and any breakdown shown | That the value is zero, or that the country collects nothing |
| `no_value_in_years` | No figure in the years you asked for | That there is none: see `years_available` |
| `no_such_category` | Nothing for that category | That the series has no figure |
| `not_ranked` | `no_data` means no figure. `only_other_categories` means the selected combination is unavailable. `outside_window` points to a different year in `last_year`. `range_only` excludes a range. For change, check `no_baseline`, `bound`, `unit_differs` and `baseline_not_positive` | That the country is at either end, or that nothing is published for it |
| State `no_data` or `retired` | The series is listed with no figure for any place | That the indicator has none: check its other series |
| No search hits | None of the terms searched matched | That no indicator covers the subject. Try the official term |
| `deferred_series` | The call did not finish reading those series | Whether they have figures. Retry them together as `series` |
| `deferred_areas` | Coverage for those places was deferred | Whether the series covers them. Repeat the same series page with those codes in `areas` |
| A definition marked `unavailable`, or an upstream error | A request failed | Anything about the data |

If the notice names unread reports, an indicator can appear empty while its series still return figures. Ask `sdg_query_data` for the listed codes directly and check the link to the indicator before attributing the figures. An expired catalogue dates the list and coverage. Check each figure's own date separately.

## Workflows

### SQL over staged rows

This needs the `stage` input of `sdg_query_data`, which a server without SQL staging does not have. For many rows, stage them, read the tables and columns with `sdg_dataframe_describe`, then query with `sdg_dataframe_query`. Keep the `canvas_id`, since no tool lists canvases, and send it back to `sdg_query_data` to stage a second series beside the first. Check the latest `expires_at` because using the canvas can extend it up to its lifetime limit. A busy unauthenticated HTTP server can reclaim an idle canvas earlier. If the canvas is gone, stage the rows again.

- Use `is_headline` to keep the headline rows. Where one dimension lacks a total, several of its categories can contribute headline rows. Check the other dimensions too. A total appears as `Total` in its category column.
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
