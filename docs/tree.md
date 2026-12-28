# un-sdg-indicators-mcp-server - Directory Structure

Generated on: 2026-12-28 13:47:04

```text
un-sdg-indicators-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   └── template.md
├── docs/
│   └── design.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build-reference-data.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── release-github.ts
│   └── tree.ts
├── skills/
│   └── un-sdg-indicators-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── data/
│   │   ├── area-aliases.ts
│   │   ├── area-groups.ts
│   │   ├── framework.generated.ts
│   │   ├── m49.generated.ts
│   │   ├── search-synonyms.ts
│   │   └── types.ts
│   ├── mcp-server/
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── dataframe-describe.tool.ts
│   │       │   ├── dataframe-drop.tool.ts
│   │       │   ├── dataframe-query.tool.ts
│   │       │   ├── describe-indicator.tool.ts
│   │       │   ├── get-area-profile.tool.ts
│   │       │   ├── list-reference.tool.ts
│   │       │   ├── query-data.tool.ts
│   │       │   ├── rank-countries.tool.ts
│   │       │   └── search-indicators.tool.ts
│   │       ├── area-inputs.ts
│   │       ├── area-profile-notices.ts
│   │       ├── area-profile-selection.ts
│   │       ├── area-profile-series.ts
│   │       ├── catalog-notices.ts
│   │       ├── category-list.ts
│   │       ├── describe-indicator-notices.ts
│   │       ├── describe-indicator-reads.ts
│   │       ├── group-membership.ts
│   │       ├── limit-clamp.ts
│   │       ├── query-data-notices.ts
│   │       ├── query-data-selection.ts
│   │       ├── query-data-staging.ts
│   │       ├── rank-countries-entries.ts
│   │       ├── rank-countries-notices.ts
│   │       ├── rank-countries-selection.ts
│   │       ├── render.ts
│   │       ├── search-input.ts
│   │       └── staging-gate.ts
│   ├── services/
│   │   ├── canvas/
│   │   │   ├── canvas-store.ts
│   │   │   ├── m49-regions.ts
│   │   │   ├── sql-functions.ts
│   │   │   ├── sql-guard.ts
│   │   │   └── sql-size.ts
│   │   ├── metadata/
│   │   │   ├── html-to-markdown.ts
│   │   │   └── metadata-client.ts
│   │   ├── sdg/
│   │   │   ├── areas.ts
│   │   │   ├── catalog.ts
│   │   │   ├── closest.ts
│   │   │   ├── daily-amount.ts
│   │   │   ├── english.ts
│   │   │   ├── figures.ts
│   │   │   ├── fold.ts
│   │   │   ├── framework.ts
│   │   │   ├── headline.ts
│   │   │   ├── observations.ts
│   │   │   ├── sdmx-client.ts
│   │   │   ├── sdmx-parse.ts
│   │   │   ├── search-index.ts
│   │   │   ├── shapes.ts
│   │   │   ├── types.ts
│   │   │   └── where.ts
│   │   ├── call-budget.ts
│   │   ├── shared-load.ts
│   │   ├── upstream-error.ts
│   │   ├── upstream.ts
│   │   └── xml.ts
│   └── index.ts
├── tests/
│   ├── config/
│   │   └── server-config.test.ts
│   ├── data/
│   │   ├── area-tables.test.ts
│   │   ├── framework.generated.test.ts
│   │   ├── m49.generated.test.ts
│   │   └── search-synonyms.test.ts
│   ├── fixtures/
│   │   ├── catalogue/
│   │   │   ├── cells.csv
│   │   │   ├── coverage.xml
│   │   │   ├── README.md
│   │   │   ├── report-internet.xml
│   │   │   ├── report-marine.xml
│   │   │   ├── report-unclos.xml
│   │   │   ├── report-unknown.xml
│   │   │   └── series-codes.xml
│   │   ├── definitions/
│   │   │   ├── footnote.html.txt
│   │   │   ├── formula-brackets.html.txt
│   │   │   ├── formula-less-than.html.txt
│   │   │   ├── formula-rows.html.txt
│   │   │   ├── formula-sums.html.txt
│   │   │   ├── list-nested.html.txt
│   │   │   ├── README.md
│   │   │   ├── report-disasters.xml
│   │   │   ├── report-electronic-waste.xml
│   │   │   ├── report-gender-budget.xml
│   │   │   ├── report-internet.xml
│   │   │   ├── report-judiciary.xml
│   │   │   ├── report-macroeconomy.xml
│   │   │   ├── report-medicines.xml
│   │   │   ├── report-poverty.xml
│   │   │   ├── report-public-service.xml
│   │   │   ├── report-slums.xml
│   │   │   ├── report-statistical-plans.xml
│   │   │   ├── report-tariffs.xml
│   │   │   ├── report-unemployment.xml
│   │   │   ├── report-working-poverty.xml
│   │   │   └── table-spans.html.txt
│   │   ├── describe/
│   │   │   ├── coverage-series.xml
│   │   │   ├── README.md
│   │   │   ├── report-agricultural-area.xml
│   │   │   ├── report-medicines-coverage.xml
│   │   │   ├── report-safe-water.xml
│   │   │   └── series-codes.xml
│   │   ├── figures/
│   │   │   ├── category-codes.xml
│   │   │   ├── coverage-series.xml
│   │   │   ├── figures.csv
│   │   │   ├── README.md
│   │   │   └── series-codes.xml
│   │   ├── ranking/
│   │   │   ├── change.csv
│   │   │   ├── place-codes.xml
│   │   │   └── README.md
│   │   ├── search/
│   │   │   ├── coverage-series.xml
│   │   │   ├── README.md
│   │   │   └── series-codes.xml
│   │   ├── tools/
│   │   │   ├── code-lists.xml
│   │   │   ├── coverage-series.xml
│   │   │   ├── figures.csv
│   │   │   ├── ranking.csv
│   │   │   └── README.md
│   │   ├── .gitattributes
│   │   ├── coverage-one-place.xml
│   │   ├── dataflow.xml
│   │   ├── education-completion-coverage.xml
│   │   ├── education-completion-decided.csv
│   │   ├── education-completion.csv
│   │   ├── eleven-series.csv
│   │   ├── fifty-places.csv
│   │   ├── framework-page.html.txt
│   │   ├── kenya.csv
│   │   ├── m49-page.html.txt
│   │   ├── mexico.csv
│   │   ├── README.md
│   │   ├── structure.xml
│   │   └── world.csv
│   ├── helpers/
│   │   ├── canvas.ts
│   │   ├── count-work.ts
│   │   ├── fake-host.ts
│   │   ├── fake-sources.ts
│   │   ├── fixtures.ts
│   │   ├── listed-series.ts
│   │   ├── named-categories.ts
│   │   ├── offline-fetch.preload.ts
│   │   ├── query-answers.ts
│   │   ├── rank-answers.ts
│   │   ├── reference-sources.ts
│   │   ├── search-catalog.ts
│   │   ├── staged-rows.ts
│   │   ├── staging.ts
│   │   ├── stdio-server.ts
│   │   ├── surfaces.ts
│   │   └── tool-services.ts
│   ├── integration/
│   │   ├── build-reference-data.int.test.ts
│   │   └── server.int.test.ts
│   ├── mcp-server/
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── catalog-notices.test.ts
│   │       │   ├── dataframe-describe.tool.test.ts
│   │       │   ├── dataframe-drop.tool.test.ts
│   │       │   ├── dataframe-query.tool.test.ts
│   │       │   ├── describe-indicator.tool.test.ts
│   │       │   ├── get-area-profile.tool.test.ts
│   │       │   ├── list-reference.tool.test.ts
│   │       │   ├── query-data-calls.tool.test.ts
│   │       │   ├── query-data-selection.tool.test.ts
│   │       │   ├── query-data-staging.tool.test.ts
│   │       │   ├── query-data.tool.test.ts
│   │       │   ├── rank-countries-change.tool.test.ts
│   │       │   ├── rank-countries.tool.test.ts
│   │       │   └── search-indicators.tool.test.ts
│   │       ├── area-inputs.test.ts
│   │       ├── area-profile-notices.test.ts
│   │       ├── area-profile-selection.test.ts
│   │       ├── category-list.test.ts
│   │       ├── group-membership.test.ts
│   │       ├── limit-clamp.test.ts
│   │       ├── render.test.ts
│   │       └── staging-gate.test.ts
│   ├── scripts/
│   │   └── build-reference-data.test.ts
│   └── services/
│       ├── canvas/
│       │   ├── canvas-store-limits.test.ts
│       │   ├── canvas-store-query.test.ts
│       │   ├── canvas-store.test.ts
│       │   └── sql-guard.test.ts
│       ├── metadata/
│       │   ├── html-to-markdown.test.ts
│       │   └── metadata-client.test.ts
│       ├── sdg/
│       │   ├── areas.test.ts
│       │   ├── catalog.test.ts
│       │   ├── closest.test.ts
│       │   ├── daily-amount.test.ts
│       │   ├── figures.test.ts
│       │   ├── fold.test.ts
│       │   ├── framework.test.ts
│       │   ├── headline.test.ts
│       │   ├── observations-decided.test.ts
│       │   ├── observations.test.ts
│       │   ├── sdmx-client.test.ts
│       │   ├── sdmx-parse.test.ts
│       │   ├── search-index.test.ts
│       │   └── where.test.ts
│       ├── call-budget.test.ts
│       ├── shared-load.test.ts
│       ├── upstream.test.ts
│       └── xml.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._
