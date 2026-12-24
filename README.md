<div align="center">
  <h1>@cyanheads/un-sdg-indicators-mcp-server</h1>
  <p><b>Look up, compare, and rank countries on the UN Sustainable Development Goal indicators via MCP. STDIO or Streamable HTTP.</b>
  <div>8 Tools (+1 opt-in)</div>
  </p>
</div>

<div align="center">

[![npm](https://img.shields.io/npm/v/@cyanheads/un-sdg-indicators-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/un-sdg-indicators-mcp-server) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/un-sdg-indicators-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.5.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.4.4-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/un-sdg-indicators-mcp-server/releases/latest/download/un-sdg-indicators-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22un-sdg-indicators-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fun-sdg-indicators-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

---

## Overview

Official figures for the 17 Sustainable Development Goals, from the UN Global SDG Indicators Database. See how a country or region stands on a topic, follow a measure over time by sex, age, location, and other breakdowns, rank countries, and read how each indicator is defined. No API key required.

### Data and terms

The database is compiled by the UN Statistics Division from the custodian agencies responsible for each indicator. The server reads figures from [UNdata](https://data.un.org) and definitions from the UN Statistics Division's (UNSD) metadata API. Neither needs a key.

UNdata's [terms of use](https://data.un.org/Host.aspx?Content=UNdataUse) let data and metadata be "copied freely, duplicated and further distributed provided that UNdata is cited as the reference". Every result with figures carries a `citation` naming UNdata, the series, and its source organisation. Definitions are attributed to UNSD and the custodian agency. This server is independent of the United Nations and not endorsed by it. The Apache-2.0 license covers the server's code, not the data.

### Tools

| Tool | Description |
|:---|:---|
| `sdg_get_area_profile` | How one country, region, or group stands on a topic, goal, target, or indicator |
| `sdg_query_data` | Figures for chosen series, places, and years, with breakdowns |
| `sdg_rank_countries` | Countries in order of one series |
| `sdg_search_indicators` | Find official indicators and series by subject, number, or goal |
| `sdg_describe_indicator` | What an indicator means, its limits, its series, and what they cover |
| `sdg_list_reference` | Goals, targets, places, groups, breakdowns, data labels, and terms of use |
| `sdg_dataframe_describe` | The tables staged on one canvas and what their columns mean |
| `sdg_dataframe_query` | Read-only SQL over staged tables |
| `sdg_dataframe_drop` | Delete a staged table; off by default |

### Skills

| Skill | Description |
|:---|:---|
| `un-sdg-indicators-guide` | How to get from a question to the right series, why a series can have no headline figure, when two countries don't compare, and what an empty answer proves |

The skill ships in [`skills/un-sdg-indicators-guide/SKILL.md`](./skills/un-sdg-indicators-guide/SKILL.md). Plugin hosts load it from the package, and MCP clients that support the Skills extension read it from the server as `skill://un-sdg-indicators-guide/SKILL.md`.

## Capability reference

An indicator is a number such as `6.1.1`; each has one or more series with codes such as `SP_ACS_BSRVH2O`. Places are names, ISO codes, or M49 codes. A count above its cap is served at the cap, and the answer says so.

### `sdg_get_area_profile` <sub>tool</sub>

Answers "how is this place doing on this subject?"

- `area` plus at most one of `topic` (plain words), `goal`, `target`, or `indicators`; with none, every goal. `baseline_year` defaults to 2015, `limit` to 20 series (up to 200)
- Each series has its latest figure, the baseline figure, the change between them, and the source. Matching series with no figure for the place are listed in `without_data`
- `unmatched_words` names the words of the topic that nothing in the answer is about, and they are shown first. A topic that names some series of an indicator returns those series, and the notice says which indicators were narrowed

On 2026-12-24, `{"area": "Kenya", "topic": "clean water"}` returned 65.6% of the population using basic drinking water services in 2024 (estimated, WHO/UNICEF Joint Monitoring Programme), up 7.4 percentage points from 2015, and listed safely managed drinking water services (6.1.1) under `without_data`.

---

### `sdg_query_data` <sub>tool</sub>

Answers "what are the figures for these measures, places, and years?"

- Up to 20 `series` (codes or indicator numbers) for `areas` (up to 50), `members_of` a region or group, or both; `start_year`, `end_year`, `latest_only`, `breakdown`, `where`; `limit` 100 rows (up to 5,000)
- An indicator with more than 8 published series returns the list to choose from (`outcome: "choose_series"`). One call reads at most 1,000 series and place combinations; series not read in full come back in `deferred_series`
- Each entry of `lines` has `years_covered` (the first and last year with a value), `years_without_value`, and what differs between the two ends. It has a `change` only between comparable numbers: none for a published bound, a different unit or base period, or values whose title says the numbers are codes
- `stage: true` also puts every selected row in a SQL table

---

### `sdg_rank_countries` <sub>tool</sub>

Answers "which countries are highest or lowest?"

- One `series`, for every country, `members_of` a region or group, or named `areas`; `order`, `year` or `since_year`, `where`; `limit` 20 countries (up to 250)
- Without a year, each country's latest figure counts, going back at most 5 years from the newest one among the countries asked for
- World and regional figures are shown beside the ranking, and countries left out are listed with the reason. A series split with no overall figure returns `category_needed`; one in national currencies returns `not_comparable`

On 2026-12-24, `{"series": "SH_DYN_MORT", "members_of": "Sub-Saharan Africa", "limit": 3}` returned Nigeria (115.6), Niger (110.7), and Somalia (101.1) deaths under age five per 1,000 live births, all for 2024, beside 71.6 for the region.

---

### `sdg_search_indicators` <sub>tool</sub>

Answers "which indicator covers this subject?"

- `query` takes plain English words, an indicator, target, or goal number, or a series code; `goal` and `target` filter; `limit` 10 indicators (up to 251)
- Each indicator lists its series with `state`: `published`, `no_data`, or `retired`. A misspelt word is answered with the closest words in a notice, and the search is not rewritten

---

### `sdg_describe_indicator` <sub>tool</sub>

Answers "what does this measure, and is there data for my place?"

- `id` is an indicator number or a series code; `sections` picks parts of the official definition (`definition` and `limitations` by default); `areas` adds coverage per place; `limit` 8 series (up to 24)
- `names_series: false` marks a definition whose own list of series leaves out the one asked about

---

### `sdg_list_reference` <sub>tool</sub>

Answers "what is the name or code for this?"

- `topic` is `goals`, `targets`, `areas`, `area_groups`, `breakdowns`, `codes`, or `about` (coverage, terms of use, how to cite)
- `filter` narrows the rows; `group` lists the countries of one region or group

---

### `sdg_dataframe_describe` <sub>tool</sub>

Answers "what did I stage, and what are its columns?"

- Takes the `canvas_id` that `sdg_query_data` returned under `staged`. No tool lists canvases, so keep the id

---

### `sdg_dataframe_query` <sub>tool</sub>

Answers questions that need SQL over many rows: averages, joins between two measures, filters.

- One read-only DuckDB `SELECT` over the staged tables; `limit` 100 rows (up to 5,000)
- Joins, common table expressions, aggregates, window functions, arithmetic, dates and common text functions run; a refused function comes with what to use instead
- A canvas holds at most 20 tables and 1,000,000 rows, and expires after two hours without use (`expires_at`)

---

### `sdg_dataframe_drop` <sub>tool</sub>

Deletes one staged table before it expires.

- Registered only with `SDG_DATAFRAME_DROP_ENABLED=true`

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

SDG-specific:

- One rule picks the headline row of a series: the total where one is published, or the only category there is. Otherwise every category is returned, and the answer says there is no total
- Countries by name, ISO code, or M49 code, and regions and groups such as Sub-Saharan Africa or the least developed countries. A target number such as `3.1` sent where an indicator or series goes is answered with the indicators under it
- Requests are limited to two at a time per source, and results are cached in memory. The first call loads the catalogue and can take about 15 seconds

Agent-friendly output:

- Provenance: each row points at its source, and carries the source's notes, the nature of the figure (country data, estimated, modelled), and the period it covers
- Gaps stated as gaps: `without_data`, `missing`, `not_ranked`, and `years_without_value` mean nothing is published, not zero. A bound such as `<2.5` is kept as `value_text`
- No guessing: a misspelt place or search word is answered with the closest names or words and never swapped for one. Regional figures are the published ones, not averages of countries

## Getting started

Add it to Claude Code:

```sh
claude mcp add un-sdg-indicators-mcp-server -- npx -y @cyanheads/un-sdg-indicators-mcp-server@latest
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "un-sdg-indicators-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/un-sdg-indicators-mcp-server@latest"]
    }
  }
}
```

`bunx @cyanheads/un-sdg-indicators-mcp-server@latest` works in place of the `npx -y` command. For Docker or a source build, see [Running the server](#running-the-server).

The Claude Desktop bundle (`.mcpb`) has no SQL staging: it offers no dataframe tools and no `stage` input.

## Configuration

Every variable is optional.

| Variable | Description | Default |
|:---|:---|:---|
| `SDG_SDMX_BASE_URL` | Observation service. `https`, or `http` on loopback. | `https://data.un.org/WS/rest` |
| `SDG_METADATA_BASE_URL` | Definitions service. `https`, or `http` on loopback. | `https://unstats.un.org/SDGMetadataAPI/api/Metadata/SDMXReport` |
| `SDG_CLAMP_LIMITS` | Serve a count above its cap at the cap. `false` rejects it. | `true` |
| `SDG_DATAFRAME_DROP_ENABLED` | Register `sdg_dataframe_drop`. | `false` |
| `CANVAS_PROVIDER_TYPE` | SQL staging engine: `duckdb`, or `none` to turn off staging and the dataframe tools. | `duckdb` |
| `CANVAS_MAX_CANVASES_PER_TENANT` | Canvases held at once for each tenant. | `100` |
| `CANVAS_TTL_MS` | How long a canvas lasts without use, in milliseconds. | `7200000` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_HOST` | HTTP host. | `127.0.0.1` |
| `MCP_HTTP_PORT` | HTTP port. | `3010` |
| `MCP_HTTP_ENDPOINT_PATH` | HTTP endpoint path. | `/mcp` |
| `MCP_AUTH_MODE` | `none`, `jwt`, or `oauth`. With HTTP and `none`, anyone who holds a `canvas_id` can read that canvas. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `notice`, `warning`, `error`). | `info` |
| `LOGS_DIR` | Directory for log files. | `<app-root>/logs` |
| `OTEL_ENABLED` | Enable [OpenTelemetry instrumentation](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for the full list of optional overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.4.4](https://bun.sh/) or higher (or Node.js v24+).

- **Clone and install:**

  ```sh
  git clone https://github.com/cyanheads/un-sdg-indicators-mcp-server.git
  cd un-sdg-indicators-mcp-server && bun install
  ```

- **Build and run:**

  ```sh
  bun run rebuild
  bun run start:stdio   # or start:http; HTTP listens at http://localhost:3010/mcp
  ```

- **Run checks and tests:**

  ```sh
  bun run devcheck     # Lint, format, typecheck, security
  bun run test         # Vitest test suite
  bun run lint:mcp     # Validate MCP definitions against spec
  ```

### Docker

```sh
docker run --rm -p 3010:3010 ghcr.io/cyanheads/un-sdg-indicators-mcp-server:latest
```

The image defaults to HTTP transport on port 3010, stateless session mode, and logs to `/var/log/un-sdg-indicators-mcp-server`. To run it over stdio from an MCP client, use `"command": "docker"` with `"args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "ghcr.io/cyanheads/un-sdg-indicators-mcp-server:latest"]`. To build locally, `docker build -t un-sdg-indicators-mcp-server .`; OpenTelemetry peer dependencies are installed by default, and `--build-arg OTEL_ENABLED=false` omits them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` entry point: registers the tools and starts the services. |
| `src/config` | Server environment variables, parsed with Zod. |
| `src/data` | Bundled tables: goals, targets and indicators, M49 places, area aliases and groups, search synonyms. |
| `src/mcp-server/tools` | Tool definitions (`definitions/*.tool.ts`) and what they share: inputs, selection, notices, rendering. |
| `src/services` | Upstream requests, the SDMX and definitions clients, the headline rule, search, and SQL staging. |
| `skills` | The published skill. |
| `scripts` | Build and check tooling, and the refresh of the bundled reference data. |
| `tests` | Unit and integration tests, mirroring `src/`. |

## Development guide

See [`CLAUDE.md`/`AGENTS.md`](./CLAUDE.md) for development guidelines and architectural rules, and [`docs/design.md`](./docs/design.md) for the design. The short version:

- Handlers throw, the framework catches: no `try/catch` in tool logic
- Use `ctx.log` for logging
- Register new tools in the `tools` array in `src/index.ts`
- Wrap upstream calls: validate the raw response, normalize to a domain type, return the output schema; never fill in a missing value

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

Apache-2.0. See [LICENSE](./LICENSE) for details.
