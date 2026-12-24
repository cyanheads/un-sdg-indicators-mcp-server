# Fixtures

Excerpts of published responses, all retrieved on 2026-12-23. Whole rows, elements or table rows were left out. Nothing inside what was kept is changed.

UNdata, `https://data.un.org`, cited as its terms ask: UNdata, Global SDG Indicators Database, United Nations Statistics Division. Paths below start at `/WS/rest`, which redirects to `/legacy/ws/rest`.

| File | Source | Kept |
|:--|:--|:--|
| `kenya.csv` | `/data/DF_SDG_GLH/...404...........?format=csv` | One or more years of 27 series |
| `mexico.csv` | `/data/DF_SDG_GLH/...484...........?format=csv` | Four series |
| `world.csv` | `/data/DF_SDG_GLH/...1...........?format=csv` | Conflict deaths for 2015, resistant infections for 2016 |
| `eleven-series.csv` | `/data/DF_SDG_GLH/..SN_ITK_DEFC+SL_TLF_UEM+EN_MAT_DOMCMPT+AG_FPA_COMM+SH_DYN_MORT+SP_TRN_PUBL+SG_DMK_JDC+SL_EMP_FTLINJUR+SP_ACS_BSRVH2O+PD_AGR_LSFP+SI_RMT_COST_BC............?format=csv` | Rows of six series for a few places |
| `fifty-places.csv` | `/data/DF_SDG_GLH/{key}?format=csv`, where the key names 20 series and 50 places, `SI_POV_NAHC`, `SL_EMP_EARN`, `SH_HIV_INCD`, `IT_USE_II99` and `EG_ACS_ELEC` among them | Rows of those five series for Afghanistan, Argentina and Nauru |
| `education-completion.csv` | `/data/DF_SDG_GLH/..SE_TOT_CPLR............?format=csv` | Every row of area 226 |
| `education-completion-decided.csv` | `/data/DF_SDG_GLH/..SE_TOT_CPLR.._T._T._T._T.._T._T._T._T._T._T?format=csv` | Every row of area 226 |
| `education-completion-coverage.xml` | `/availableconstraint/DF_SDG_GLH/..SE_TOT_CPLR............` | All but most of the 190 places |
| `coverage-one-place.xml` | `/availableconstraint/DF_SDG_GLH/..SH_STA_MORT.492...........` | Whole |
| `dataflow.xml` | `/dataflow/all/all/latest` | Whole |
| `structure.xml` | `/datastructure/IAEG-SDGs/SDG/1.26?references=children` | A few codes of each code list, the data structure whole |

United Nations Statistics Division, `https://unstats.un.org`:

| File | Source | Kept |
|:--|:--|:--|
| `framework-page.html.txt` | `/sdgs/metadata/` | Eight targets of five goals |
| `m49-page.html.txt` | `/unsd/methodology/m49/overview/` | Seven countries in each of the six language tables |

The two pages end in `.txt` because the linter would otherwise check them as pages of this repository.
