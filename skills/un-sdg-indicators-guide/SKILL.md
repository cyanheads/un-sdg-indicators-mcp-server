---
name: un-sdg-indicators-guide
description: Turn a question about development or the Sustainable Development Goals into a figure that holds up, with the sdg_* tools. Covers picking the right series, series with no headline figure, bounds and missing values, comparing, ranking and trending countries without mixing breakdowns, and what an empty answer proves. Use before quoting, comparing or ranking sdg_* results.
license: Apache-2.0
metadata:
  author: cyanheads
  version: "1.0"
---

## Scope

Country, region and group figures from the UN Global SDG Indicators Database, current release only. It has no on-track verdicts, forecasts, past releases or national SDG portals. A question about a subject outside the 17 goals, or about a province or a company, is for another source. No key is needed.

## From a question to the right series

One subject usually has several series, and they are not interchangeable. "Clean water" includes safely managed services (6.1.1) and basic services (1.4.1): different definitions, very different levels, and a country can have one and not the other.

1. For one place, ask for its profile with the subject in plain words. Without a place, search.
2. Read the series titles. The words that tell series apart are in them: basic or safely managed, total or per capita, proportion or number, and in brackets the meaning of coded values.
3. Check `unmatched_words`. Words listed there are not what the answer is about.
4. Before stating what a figure means, read the indicator's definition and limitations. If `names_series` is `false`, the text may define another measure.

When the closest series has no figure for the place, say so first. A series under `similar_with_data` has similar wording and measures something else: name it as a substitute if you use it, never under the first measure's name.

## Why a series has no headline figure

| What you see | What it means | What to do |
|:--|:--|:--|
| `no_total_for` names a dimension | Only categories are published, such as age groups that overlap | Choose one category and name it with the figure. Never add or average the categories |
| `breakdown_used` names a category | The series exists only for that group, such as females or children under 5 | State the group as part of the figure |
| `no_headline_row` | Categories exist, but no row combines them into an overall figure | Ask again with one of `available_breakdowns` in `where` |
| Rows by `place` | Single cities, sites or partner countries | Never present one as the country |

## Before comparing two places

- Check the categories on both. Each place gets its own headline row, so two places can come back on different breakdowns. The notice says when they do.
- Check the years. "Latest" can be years apart, and `period_covered` shows a figure that is an average over several years.
- Check `nature`. Country data and modelled or estimated figures are produced differently.
- Read `notes`. They record differences in age range, coverage or method.
- A series in national currency (the unit is local currency) cannot be compared across countries.
- Where the title says the numbers are codes (1 = yes, 0 = no), do not do arithmetic on them. A region or the world can hold a count of countries under the same title.
- A regional or group figure is the source's own. An average you compute over countries is not that figure, and must be labelled as yours.

## Ranking and trends

- A ranking uses one category for every country. When it answers `category_needed`, send the offered category in `where`, and say which one you ranked by. The counts beside the options show how many countries each covers.
- Without a year, a ranking mixes each country's latest figure. For a like-for-like order, send one `year`, and report how many countries that leaves out.
- A published bound ranks at the number it names, so every country at `<2.5` ties. Do not call one of them lowest.
- High is not good for every measure. Choose `order` from the definition.
- Before calling a move in a series real, read `comparability`: a different source, nature or status at the two ends, or a `series_break`, can account for it.
- `change` is absent for a bound, a change of unit or base period, and coded values. Do not compute one yourself in those cases.
- A change in a percentage is in percentage points; `percent` is relative to the first value.
- `years_without_value` are gaps, not zeroes. Do not fill them in.

## Reading values

- `value` is `null` and `value_text` holds something like `<2.5`: a published bound. Quote it as written. It is neither zero nor missing.
- `value_scaled` is present when the unit carries a multiplier. Read `value` with its `unit` ("thousand hectares"), or quote `value_scaled` in the base unit.

## What an empty answer proves

| Answer | It shows | It does not show |
|:--|:--|:--|
| `without_data`, `missing` with `no_data` | The source publishes no figure for this series and place | That the value is zero, or that the country collects nothing |
| `no_value_in_years` | No figure in the years you asked for | That there is none: see `years_available` |
| `no_such_category` | Nothing for that category | That the series has no figure |
| `not_ranked` | Why the country has no rank; `last_year` when it has older figures | That the country is at either end |
| State `no_data` or `retired` | The series is listed with no figure for any place | That the indicator has none: check its other series |
| No search hits | The source does not use those words | That no indicator covers the subject: try the official term |
| `deferred_series` | Not read yet | Anything. Send them again |
| A definition marked `unavailable`, or an upstream error | A request failed | Anything about the data |

## SQL over staged rows

This needs the `stage` input of `sdg_query_data`, which a server without SQL staging does not have. For many rows, stage them, describe the canvas, then query. The `canvas_id` is under `staged`. Keep it, since no tool lists canvases, and send it back to stage a second series beside the first.

- `is_headline` separates overall figures from the extra rows of a split. Where a series has no total, every category is a headline row, so also filter or group by the category columns, which read `Total` for a dimension at its total.
- `value` is NULL for a bound, so aggregates skip it silently. Check `value_text` first.
- Filter `area_kind = 'country'` before counting or aggregating countries: regions and groups sit in the same table.
- Name a category column in every GROUP BY that could mix them.
- `string_agg`, `list` and `histogram` run only as columns of the final SELECT. For one value of each group use `arg_max(value, year)`, or `QUALIFY row_number()` as below.
- For a pivot, list the values: `SELECT * FROM (PIVOT … ON year IN (2015, 2020) USING first(value))`.

Latest figure per country and age group, from a table of an unemployment series (use your own table name):

```sql
SELECT area, age, year, value, value_text
FROM df_XXXXX_XXXXX
WHERE is_headline AND area_kind = 'country'
QUALIFY row_number() OVER (PARTITION BY m49, age ORDER BY year DESC) = 1
ORDER BY area, age
```

## Citing

Use the `citation` of the result, and give the year, the unit, the category and the source organisation with each figure.
