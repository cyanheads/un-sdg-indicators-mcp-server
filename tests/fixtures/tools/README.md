# Tool fixtures

Excerpts of published responses, all retrieved on 2026-12-23. Whole rows or elements were left out. Nothing inside what was kept is changed.

UNdata, `https://data.un.org`, cited as its terms ask: UNdata, Global SDG Indicators Database, United Nations Statistics Division. Paths below start at `/WS/rest`, which redirects to `/legacy/ws/rest`.

| File | Source | Kept |
|:--|:--|:--|
| `code-lists.xml` | `/datastructure/IAEG-SDGs/SDG/1.26?references=children` | 60 of 860 series, without their `IndicatorCode`, `IndicatorTitle` and `ORDER` annotations, and a few codes of the ages, composite breakdowns, units and occupations |
| `coverage-series.xml` | `/availableconstraint/DF_SDG_GLH/..............` | 54 of 713 series, and no other position |
| `figures.csv` | `/data/DF_SDG_GLH/...{area}...........?format=csv` for areas 404, 484, 520, 1 and 4, and `/data/DF_SDG_GLH/..SP_TRN_PUBL............?format=csv` for area 800 | Some years of 20 series |
| `ranking.csv` | The request for eleven series of `eleven-series.csv` in `../README.md` | Undernourishment since 2022 in 17 places, unemployment for four years in 9, public transport in 3 |
