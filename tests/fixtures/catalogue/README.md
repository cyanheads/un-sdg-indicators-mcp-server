# Catalogue fixtures

Excerpts of published responses, all retrieved on 2026-12-23. Whole rows or elements were left out. Nothing inside what was kept is changed.

UNdata, `https://data.un.org`, cited as its terms ask: UNdata, Global SDG Indicators Database, United Nations Statistics Division. Paths below start at `/WS/rest`, which redirects to `/legacy/ws/rest`.

| File | Source | Kept |
|:--|:--|:--|
| `cells.csv` | `/data/DF_SDG_GLH/..SN_ITK_DEFC+SL_TLF_UEM+EN_MAT_DOMCMPT+AG_FPA_COMM+SH_DYN_MORT+SP_TRN_PUBL+SG_DMK_JDC+SL_EMP_FTLINJUR+SP_ACS_BSRVH2O+PD_AGR_LSFP+SI_RMT_COST_BC............?format=csv` | Every row of eight series for one to five places each |
| `coverage.xml` | `/availableconstraint/DF_SDG_GLH/..............` | 29 of 713 series, 67 of 406 places, the first code of every other position |
| `series-codes.xml` | `/datastructure/IAEG-SDGs/SDG/1.26?references=children` | 35 of 860 codes of the list `CL_SERIES`, without their `IndicatorCode`, `IndicatorTitle` and `ORDER` annotations |

United Nations Statistics Division, `https://unstats.un.org`. Paths start at `/SDGMetadataAPI/api/Metadata/SDMXReport`:

| File | Source | Kept |
|:--|:--|:--|
| `report-internet.xml` | `/G.IT_USE_II99.1` | The indicator, the list of series and the unit |
| `report-marine.xml` | `/G.ER_MRN_MARIN.1` | The same |
| `report-unclos.xml` | `/G.ER_UNCLOS_IMPLE26.1` | The same |
| `report-unknown.xml` | `/G.ZZ_NOT_REAL.1` | Whole |
