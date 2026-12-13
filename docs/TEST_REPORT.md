# Test Execution Report

Date: 2026-12-13

## SaaS verification

- TypeScript, ESLint, 15 Vitest checks and both the mock and real-mode builds passed using Node 24.24.0. A separate clean installation from both lockfiles built successfully.
- Eight existing browser tests passed against the isolated Vite fixture.
- The Edge SaaS test runs against NestJS and PostgreSQL. It covers activation after manual payment, company setup and quota enforcement, actual Excel import, worker sign-in, offline JPEG intake, delivery, collection, restart and reconnection with the expected balance.
- The PostgreSQL API integration test covers readiness, request size checks, password rotation for all roles, revocation of multiple sessions, transaction retries, receipt replay, company isolation for branches, batches and photos, branch revocation, renewal terms and subscription expiry.

## Automated Checks
| Command | Scope | Result | Notes |
|---|---|---|---|
| `npm run typecheck` | Strict TypeScript (`tsc --noEmit`) | Passed | 0 errors |
| `npm run lint` | ESLint (`eslint src`) | Passed | 0 errors |
| `npm run test` | Vitest | 15/15 | 4 files including OpenAPI parity |
| `npm run build` | Default local build | Passed | PWA shell, Excel worker loaded on demand |
| `npm run build:release` | Real frontend and NestJS | Passed | 26 precached files. Rollup stripped misplaced dependency comments. |
| `npm --prefix backend test` | API integration | 1/1 | Isolated PostgreSQL 18 with both migrations |
| `npm run test:e2e -- --workers=1` | Edge | 9/9 | 8 fixture cases plus 1 full SaaS case via local Caddy. No skips. |
| `npm audit` and `npm --prefix backend audit` | Registry advisories | 0 reported | Includes development dependencies. Some upstream deprecation notices remain. |
| `caddy validate` | Deployment template | Passed | Local smoke test used HTTP loopback with adjusted ports. |
| `pg_dump` and `pg_restore` | Isolated restore | Passed | Matching counts for 5 companies, 16 receipts and 5 photos. Matched digests of stored photos and distribution JSON. |

## Limitations
- These checks used isolated local services and synthetic data. Public TLS, a production restore and high-volume concurrent traffic were not tested.
- Simulated viewports and synthetic JPEG uploads do not replace physical low-end Android device testing and real-world multi-device field acceptance.
