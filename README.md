# mcp-sim

## `mcp-mock-sim` CLI design (Node.js + TypeScript)

`mcp-mock-sim` is a cross-platform CLI for running, recording, and replaying MCP tool-call scenarios.

### 1) Product spec

#### Problems solved
- Run scripted MCP tool-call scenarios against local MCP servers for fast validation.
- Record real MCP traffic as deterministic fixtures for reproducible tests.
- Replay scenarios with mocks only (no network calls) for reliable CI.
- Enforce redaction so sensitive data is never written to disk.

#### Non-goals
- Not a full MCP server implementation.
- Not a generic HTTP recording proxy for arbitrary protocols.
- Not a load/performance benchmarking tool.

#### Target users
- MCP server/tool developers.
- QA and CI maintainers needing deterministic integration tests.
- Security-conscious teams that must redact secrets in artifacts.

### 2) Command design

```bash
mcp-mock-sim run scenario.yaml --server stdio --cmd "node server.js"
mcp-mock-sim record --server http --url http://localhost:PORT --out fixtures/
mcp-mock-sim replay scenario.yaml --fixtures fixtures/ --mode strict
mcp-mock-sim validate scenario.yaml
```

#### Global flags
- `--format text|json` (default: `text`)
- `--verbose`
- `--seed <number>` for deterministic ordering/reporting
- `--cwd <path>`

#### `run`
- Required: `<scenario.yaml>`, `--server stdio|http`
- Stdio flags: `--cmd "<command>"`, optional `--args "..."`
- HTTP flags: `--url <http://host:port/path>`
- Optional: `--timeout-ms <n>`, `--max-concurrency <n>`, `--report <path>`

#### `record`
- Required: `--server stdio|http`, `--out <dir>`
- Stdio: `--cmd`, optional `--args`
- HTTP: `--url`
- Optional: `--scenario <scenario.yaml>` (record just scenario steps), `--append`

#### `replay`
- Required: `<scenario.yaml>`, `--fixtures <dir>`
- Optional: `--mode strict|fallback` (default `strict`), `--deny-network` (default on), `--allow-host <host>`

#### `validate`
- Required: `<scenario.yaml>`
- Optional: `--strict` (unknown fields fail), `--print-normalized`

#### Exit codes
- `0`: success
- `1`: scenario expectation mismatch
- `2`: validation/schema error
- `3`: transport/server startup error
- `4`: fixture missing/hash mismatch (replay strict mode)
- `5`: security/redaction policy violation
- `10`: internal/unhandled error

#### stdout/stderr behavior
- `stdout`: machine-readable results when `--format json`; deterministic summary in text mode.
- `stderr`: warnings, retries/timeouts, policy violations, and stack traces (`--verbose`).
- Determinism: stable step ordering, stable key ordering in JSON output, normalized timestamps in summaries.

### 3) Scenario file format (YAML)

- `steps[]` fields:
  - `name`: human-readable step id
  - `tool`: MCP tool name
  - `input`: JSON payload (supports interpolation)
  - `expect`: matcher object(s)
  - `save_as`: map of variable name -> JSON pointer in response
  - `retries`: `{ max, backoff_ms }`
  - `timeout_ms`: per-step timeout
- Interpolation:
  - `${vars.issue_id}` from prior `save_as`
  - `${env.GITHUB_TOKEN}` from runtime environment only
  - Environment interpolation is resolved only in memory and never persisted to fixtures/logs.
- `redact` rules:
  - `regexes[]`: replace matched sensitive strings
  - `json_pointers[]`: redact exact paths in structured payloads/logs

Complete example: [`examples/scenario.yaml`](examples/scenario.yaml).

### 4) Fixtures format

- One file per tool call: `fixtures/<tool>/<requestHash>.json`
- Request hash key: SHA-256 of canonicalized `{tool,input}` after interpolation + redaction normalization.
- Each fixture stores:
  - `metadata`: timestamp, duration_ms, server identity, tool name, request hash
  - `request`: redacted input
  - `response`: redacted output (or null)
  - `error`: `{ code, message, retriable } | null`
- Manifest index: `fixtures/manifest.json`
  - quick lookup map: `{ "<tool>:<requestHash>": "relative/path.json" }`
  - includes version and creation metadata.

### 5) Matching/expectation system

Supported expectation types:
- Exact match:
  - `expect: { exact: { status: "ok", count: 3 } }`
- Partial JSON match:
  - `expect: { partial: { issue: { id: "123" } } }`
- Regex match:
  - `expect: { regex: { "/message": "^Created issue #[0-9]+$" } }`
- Contains match:
  - `expect: { contains: { "/tags": ["bug"] } }`
- Numeric tolerance:
  - `expect: { approx: { "/score": { value: 0.95, tolerance: 0.01 } } }`
- Unordered arrays (optional):
  - `expect: { partial: { labels: ["a","b"] }, options: { unordered_arrays: true } }`

### 6) Architecture + modules

- `src/cli.ts`: command parsing + dispatch.
- `src/scenario/schema.ts`: scenario types + runtime validation helpers.
- `src/runner/runScenario.ts`: scenario execution with retries/timeouts.
- `src/record/recordSession.ts`: transport wrapping + fixture writer.
- Future modules:
  - `src/replay/`
  - `src/matcher/`
  - `src/redactor/`
  - `src/reporters/`
  - `src/transport/stdio.ts`, `src/transport/http.ts`

Concurrency model:
- Default sequential by scenario order.
- Optional bounded parallel groups via `--max-concurrency` for independent steps (future extension).
- Retries are per-step with deterministic backoff sequence.
- Timeout precedence: step timeout > command default timeout.

### 7) Security considerations

- Default redaction includes common token/password patterns (`token`, `authorization`, `apiKey`, `password`, `secret`).
- Environment values are never persisted to fixtures, manifests, or logs.
- Replay mode defaults to denying all outbound network calls; optional host allowlist.
- `--mode strict` fails fast if fixture is missing or unexpected calls occur.

### 8) Testing plan

- Unit:
  - schema validation/interpolation safety
  - matcher behavior for exact/partial/regex/contains/approx
  - redactor regex and JSON pointer masking
- Integration:
  - fake MCP server over stdio and http
  - record -> replay parity and strict-mode mismatch behavior
- CI:
  - validate scenarios + unit tests on every PR
  - deterministic replay tests with network denied
  - artifact retention for redacted fixtures only

### 9) Initial code stubs

Implemented:
- `src/cli.ts`
- `src/scenario/schema.ts`
- `src/runner/runScenario.ts`
- `src/record/recordSession.ts`

## GitHub workflows and npm publishing

This repository includes three workflows:

- `.github/workflows/ci.yml`
  - Runs `npm run lint`, `npm run build`, and `npm test` on pushes/PRs.
- `.github/workflows/release-tag.yml`
  - Manual workflow to bump/set `package.json` version, commit, and generate/push a git tag (`vX.Y.Z`).
- `.github/workflows/npm-publish.yml`
  - Publishes to npm when a `v*` tag is pushed.
  - Verifies tag version matches `package.json` before publishing.

Required secret:
- `NPM_TOKEN` with publish permissions for the target package.
