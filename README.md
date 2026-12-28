<div align="center">
  <h1>@cyanheads/un-sdg-indicators-mcp-server</h1>
  <p><b>Look up, compare, and rank countries on the Sustainable Development Goals with official figures from the UN Global SDG Indicators Database via MCP. STDIO or Streamable HTTP.</b>
  <div>8 Tools (+1 opt-in)</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.1.2-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/un-sdg-indicators-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/un-sdg-indicators-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/un-sdg-indicators-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.5.0-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/un-sdg-indicators-mcp-server/releases/latest/download/un-sdg-indicators-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22un-sdg-indicators-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fun-sdg-indicators-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://un-sdg-indicators.caseyjhand.com/mcp](https://un-sdg-indicators.caseyjhand.com/mcp)

</div>

---

## Overview

Official UN figures on the Sustainable Development Goals: over 700 data series on poverty, health, schooling, water, and climate for 250 countries and territories. See how a country is doing, follow a trend by sex, age, or location, or rank countries worldwide. No API key needed.

### Tools

| Tool | Description |
|:---|:---|
| `sdg_get_area_profile` | How one country, region, or group stands on a topic or goal, and the change since a baseline year |
| `sdg_query_data` | Figures for the series, places, and years you choose, split by sex, age, location, and more |
| `sdg_rank_countries` | Countries ranked on one series, by level or by change since a year, worldwide or within a region or group |
| `sdg_search_indicators` | Find official indicators and series by subject, number, or goal |
| `sdg_describe_indicator` | The official definition of an indicator, its limits, and the places and years it covers |
| `sdg_list_reference` | Goals, targets, places, groups, breakdowns, data labels, and terms of use |
| `sdg_dataframe_describe` | The tables staged for SQL and what their columns mean |
| `sdg_dataframe_query` | Read-only SQL over staged tables |
| `sdg_dataframe_drop` | Delete a staged table; off by default |

Ships an agent skill for MCP clients: [`un-sdg-indicators-guide`](./skills/un-sdg-indicators-guide/SKILL.md).

### Example questions

| Ask | Tool |
|:---|:---|
| How is Kenya doing on clean water? | `sdg_get_area_profile` |
| Is child mortality falling faster in Ghana or in Nigeria, and is it worse for boys? | `sdg_query_data` |
| Which African countries have the least access to electricity? | `sdg_rank_countries` |
| What counts as "safely managed" drinking water? | `sdg_describe_indicator` |
| Do the poorest countries in Africa also have the least electricity? | `sdg_query_data`, then `sdg_dataframe_query` |

## Capability reference

An indicator has a number (`6.1.1`) and one or more data series, each with a code (`SH_H2O_SAFE`). A place is a country name, ISO code, or M49 code, or a region or group such as Sub-Saharan Africa.

### `sdg_get_area_profile` <sub>tool</sub>

- `area`, plus at most one of `topic` (plain English words), `goal`, `target`, or `indicators` (up to 300). With none, it covers every goal
- `baseline_year` defaults to 2015 and `limit` to 20 series (up to 200)
- Each series has a `status`. `ok` gives the latest figure and, when available, the baseline figure and change
- `no_total` gives one entry per category instead (6 by default, up to 200 with `rows_per_series`), and `no_headline_row` the combinations of categories that have figures
- For more than 200 categories, start a new `sdg_query_data` call for the series and place with `breakdown: ["all"]` and `latest_only: true`. Follow `next_offset` from the first page
- `without_data` lists matching series with no figure for the place; `unmatched_words` names the words of the topic that the answer does not cover

---

### `sdg_query_data` <sub>tool</sub>

- Send up to 1,000 `series` entries (codes or indicator numbers) and up to 500 `areas`, a group in `members_of`, or both kinds of places. `limit` defaults to 100 rows and accepts up to 5,000
- `years` takes exact years such as `[2000, 2023]` (up to 200), in place of `start_year`, `end_year`, and `latest_only`
- Narrow the time window with `start_year`, `end_year` or `latest_only`. Choose categories with `where`. For example, `{"sex":"both"}` selects the published total for sex
- Use `breakdown` to split by `sex`, `age`, `location`, `wealth`, `education` or six other dimensions
- `lines` gives each trend's first and last year, gaps, change and `comparability`. Gap checks for a span stop at the catalogue boundaries. The notice identifies excluded years. Exact years are checked individually
- `missing` can refer to a whole place or to one `breakdown` with only unpublished observations in the window. Each list of alternatives shows up to `limit` entries out of `available_breakdowns_total`
- An indicator with more than 8 published series returns the list to choose from (`outcome: "choose_series"`)
- One call reads up to 20 distinct published series and 1,000 series-place pairs. Send `deferred_series` as the next `series` list
- `stage: true` also puts every selected row in a SQL table

---

### `sdg_rank_countries` <sub>tool</sub>

- Rank one `series` worldwide, within `members_of`, or for up to 500 `areas`. `order` is `highest` (default) or `lowest`. `limit` defaults to 20 countries and accepts up to 250
- `year` ranks a single year; `since_year` takes each country's latest figure from that year on. With neither, that window starts 5 years before the newest figure that can be ranked
- `baseline_year` orders by change instead: from each country's first figure in or after that year, as an amount or, with `change_in: "percent"`, as a percentage. Each row has both figures and what differs between them (`comparability`)
- A country in `areas` beside `members_of` is in `named` on every page, with its rank in the group
- `reference` has the published World and regional figures, and `not_ranked` the countries left out, with the reason
- For `choose_series`, pick a code from `options`. For `category_needed` with no options anywhere (`options_total: 0`), query the same geography with `breakdown: ["all"]` and `latest_only: true` to find the labels to use in `where`
- Figures in national currencies are `not_comparable`, as are changes between numbers that are codes

---

### `sdg_search_indicators` <sub>tool</sub>

- `query` takes plain English words, an indicator, target, or goal number, or a series code; `goal` and `target` filter; `limit` 10 indicators (up to 251)
- Word searches and profile topics read up to 500 characters and 40 distinct terms. Check `notice` for cuts and `unmatched_words` for terms that found nothing
- Each indicator lists its series codes with a `state`: `published`, `no_data` (listed by the source, with no figure for any place), or `retired`

---

### `sdg_describe_indicator` <sub>tool</sub>

- `id` is an indicator number or a series code; `limit` 8 series (up to 24)
- `sections` picks parts of the official definition: `definition` and `limitations` by default, with `method`, `data_sources`, `release_calendar`, `quality`, and the rest of the report on request
- Coverage includes each series’ unit, years, breakdowns and number of countries with figures
- Send up to 500 `areas` for coverage by place. Each series page checks the first 50 distinct resolved places. Repeat that page with `deferred_areas` as `areas` for the rest
- `names_series: false` means the definition does not list the series you asked about, so its text may define another measure

---

### `sdg_list_reference` <sub>tool</sub>

- `topic` is `goals`, `targets`, `areas`, `area_groups`, `breakdowns`, `codes`, or `about` (coverage, terms of use, how to cite); `limit` 100 rows (up to 1,000)
- `filter` narrows the rows; `group` lists the countries of one region or group
- With `area_groups`, a country in `filter` lists the regions and groups it belongs to. The notice names the list that membership follows and the day it was read

---

### `sdg_dataframe_describe` <sub>tool</sub>

- Takes the `canvas_id` that `sdg_query_data` returned under `staged`. No tool lists canvases, so keep the id
- Returns each table with its series, years, and row count, and the meaning of every column

---

### `sdg_dataframe_query` <sub>tool</sub>

- One read-only DuckDB `SELECT` over the tables of a `canvas_id`; `limit` 100 rows (up to 5,000)
- Joins, common table expressions, aggregates, window functions, dates, and common text functions run. Lambdas, JSON, and struct functions don't, and neither does anything that reads files or settings
- Each row has its country's `region` and `sub_region`, so one query averages a measure by region and year
- A canvas holds at most 20 tables and 1,000,000 rows. The default idle timeout is two hours. An unauthenticated HTTP server at capacity can reclaim an idle canvas earlier

---

### `sdg_dataframe_drop` <sub>tool</sub>

- Deletes one `table` of a `canvas_id`; `dropped` is `false` when the canvas had no such table
- Registered only with `SDG_DATAFRAME_DROP_ENABLED=true`

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

SDG-specific:

- Figures come from [UNdata](https://data.un.org), definitions from the UN Statistics Division. Only the current release is available: no past releases, forecasts, or on-track verdicts
- Coverage differs by series. `sdg_describe_indicator` gives the years and the number of countries for each
- A notice identifies expired catalogue data or unread reports that could change an empty result. When indicator links are uncertain, query the named series codes directly
- The headline figure is the published total, or the only category a series has. Where there is neither, every category is returned and the answer says there is no total
- Regional and group figures are the published ones, never averages of countries
- At most two requests run at a time per source. Figures are cached in memory for 6 hours, the catalogue and definitions for 24

Agent-friendly output:

- Provenance: every result with figures has a `citation`. Where the source gives them, each figure has its source, its `nature` (such as country data, estimated, or modelled), and the `period_covered` if that is not simply the year
- Gaps stated as gaps: `without_data`, `missing`, and `years_without_value` mean that nothing is published, not zero, and `not_ranked` gives the reason for each country. A published bound such as `<2.5`, or a range such as `1100 to 2100`, is kept as `value_text`
- No guessing: a misspelt place or search word is answered with the closest matches, never swapped for one
- Counts above a cap are served at the cap, and `notice` says so; `next_offset` is present while more remains

## Getting started

Connect to the hosted instance, no install:

```sh
claude mcp add --transport http un-sdg-indicators-mcp-server https://un-sdg-indicators.caseyjhand.com/mcp
```

Or run it locally. Add it to Claude Code:

```sh
claude mcp add un-sdg-indicators-mcp-server -- npx -y @cyanheads/un-sdg-indicators-mcp-server
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "un-sdg-indicators-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/un-sdg-indicators-mcp-server"]
    }
  }
}
```

The server needs Node.js 24 or later. The first call loads the catalogue and can take about 15 seconds.

The Claude Desktop bundle (`.mcpb`) leaves out SQL: it has no dataframe tools and no `stage` input. For Docker or a source build, see [Running the server](#running-the-server).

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
| `MCP_SESSION_MODE` | HTTP session mode: `stateless`, `stateful`, or `auto`. | `stateless` |
| `MCP_AUTH_MODE` | Authentication: `none`, `jwt`, or `oauth`. With HTTP and `none`, anyone who holds a `canvas_id` can read that canvas. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `notice`, `warning`, `error`). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). A relative path resolves against the application root, the server package's own directory. | `<app-root>/logs` |
| `OTEL_ENABLED` | Enable [OpenTelemetry instrumentation](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for the full list of optional overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.5.0](https://bun.sh/) or higher (or Node.js v24+).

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

The image serves HTTP at `http://localhost:3010/mcp` and logs to `/var/log/un-sdg-indicators-mcp-server`. To run it over stdio from an MCP client:

```json
{
  "mcpServers": {
    "un-sdg-indicators-mcp-server": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "ghcr.io/cyanheads/un-sdg-indicators-mcp-server:latest"]
    }
  }
}
```

To build it locally, run `docker build -t un-sdg-indicators-mcp-server .`. OpenTelemetry packages are included unless you add `--build-arg OTEL_ENABLED=false`.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` entry point: registers the tools and starts the services. |
| `src/config` | Server environment variables, parsed with Zod. |
| `src/data` | Bundled tables: goals, targets and indicators, M49 places, area aliases and groups, search synonyms. |
| `src/mcp-server/tools` | Tool definitions (`definitions/*.tool.ts`) and what they share: inputs, selection, notices, rendering. |
| `src/services` | Upstream requests, the SDMX and definitions clients, the headline rule, search, and SQL staging. |
| `skills` | The `un-sdg-indicators-guide` agent skill, served over MCP. |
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

The server's code is licensed under Apache-2.0. See [LICENSE](./LICENSE) for details.

The license does not cover the data. UNdata's [terms of use](https://data.un.org/Host.aspx?Content=UNdataUse) let you copy and redistribute it as long as you cite UNdata. This server is independent of the United Nations and not endorsed by it.
