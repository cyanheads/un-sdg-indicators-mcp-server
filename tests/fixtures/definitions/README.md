# Definition fixtures

Excerpts of definition reports, retrieved on 2026-12-23, and on 2026-12-24 where a row says so. Whole elements were left out. Nothing inside what was kept is changed.

United Nations Statistics Division, `https://unstats.un.org`. Paths start at `/SDGMetadataAPI/api/Metadata/SDMXReport`. A report is kept with its indicator, its list of series where it has one, its date, its agencies and its unit, and the sections named here. Those of 2026-12-24 are kept without a unit.

| File | Source | Also kept |
|:--|:--|:--|
| `report-disasters.xml` | `/G.VC_DSR_MTMP.1` | |
| `report-electronic-waste.xml` | `/G.EN_EWT_GENV.1` | |
| `report-gender-budget.xml` | `/G.SG_GEN_EQPWN.1`, 2026-12-24 | Collection and release calendar, validation, quality management, assurance and assessment |
| `report-internet.xml` | `/G.IT_USE_II99.1` | Limitations, data providers |
| `report-judiciary.xml` | `/G.SG_DMK_JDC.1` | Data providers |
| `report-macroeconomy.xml` | `/G.FP_CPI_TOTL_ZG.1` | |
| `report-medicines.xml` | `/G.SH_HLF_EMED.1` | Data providers. It has no unit |
| `report-poverty.xml` | `/G.SI_POV_DAY1.1` | |
| `report-public-service.xml` | `/G.SG_DMK_PSRVC.1` | Data providers |
| `report-slums.xml` | `/G.EN_LND_SLUM.1` | |
| `report-statistical-plans.xml` | `/G.SG_STT_NSDSFDDNR.1`, 2026-12-24 | Data sources, which stand in the attribute of the heading above them, and data providers. The first of two copies of the report |
| `report-tariffs.xml` | `/G.TM_TAX_WMFN.1`, 2026-12-24 | Data compilers. The report has no data providers, mandate or list of series |
| `report-unemployment.xml` | `/G.SL_TLF_UEM.1` | |
| `report-working-poverty.xml` | `/G.SI_POV_EMP1.1` | |

Parts of single sections, in the HTML that the XML carries:

| File | Source | Kept |
|:--|:--|:--|
| `footnote.html.txt` | `REG_AGG` of `/G.VC_PRS_UNSNT.1` | The fourth paragraph and the second of two footnotes |
| `formula-brackets.html.txt` | `DATA_COMP` of `/G.EN_LND_SLUM.1` | One formula |
| `formula-less-than.html.txt` | `OTHER_DOC` of `/G.AG_LND_SUST_PRXTS.1` | One formula |
| `formula-rows.html.txt` | `DATA_COMP` of `/G.FI_FSI_FSANL.1` | One formula |
| `formula-sums.html.txt` | `REG_AGG` of `/G.AG_FLS_PCT.1` | One formula |
| `list-nested.html.txt` | `OTHER_DOC` of `/G.AG_LND_SUST.1` | The first list below "Data items", and the line before it |
| `table-spans.html.txt` | `DATA_COMP` of `/G.AG_FOOD_WST.1` | One table |

They end in `.txt` because the linter would otherwise check them as pages of this repository.
