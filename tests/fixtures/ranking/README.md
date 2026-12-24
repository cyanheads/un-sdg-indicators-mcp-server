# Fixtures for rankings

Excerpts of published responses, `place-codes.xml` retrieved on 2026-12-23 and `change.csv` on 2026-12-24. Whole elements or rows were left out, and the lines of `change.csv` end in LF instead of CRLF. Nothing inside what was kept is changed.

UNdata, `https://data.un.org`, cited as its terms ask: UNdata, Global SDG Indicators Database, United Nations Statistics Division. Paths below start at `/WS/rest`, which redirects to `/legacy/ws/rest`.

| File | Source | Kept |
|:--|:--|:--|
| `place-codes.xml` | `/datastructure/IAEG-SDGs/SDG/1.26?references=children` | The code list of places, with the codes of the public transport rows in the other fixtures |
| `change.csv` | `/data/DF_SDG_GLH/..SH_DYN_MORT............?format=csv` and the same for `EG_ACS_ELEC` | Under-5 mortality of both sexes in 2015, 2018 and 2024 in Kenya, Mexico, North Macedonia, South Sudan, Sub-Saharan Africa and the World. Access to electricity in 2015 and 2024 in Kenya, Naoero, South Sudan, Tanzania, Uganda and the World |
