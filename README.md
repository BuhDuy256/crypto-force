# Crypto Force

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Drizzle ORM](https://img.shields.io/badge/Drizzle_ORM-C5F74F?style=flat-square&logo=drizzle&logoColor=black)
![pg-boss](https://img.shields.io/badge/pg--boss-336791?style=flat-square&logo=postgresql&logoColor=white)
![WebSocket](https://img.shields.io/badge/WebSocket-010101?style=flat-square&logo=socketdotio&logoColor=white)
![TanStack Query](https://img.shields.io/badge/TanStack_Query-FF4154?style=flat-square&logo=reactquery&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3E67B1?style=flat-square&logo=zod&logoColor=white)
![Lightweight Charts](https://img.shields.io/badge/Lightweight_Charts-131722?style=flat-square&logo=tradingview&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=flat-square&logo=playwright&logoColor=white)

Crypto Force is an algorithmic trading analysis and backtesting platform for crypto markets. Traders stream live multi-timeframe charts, convert trading ideas into deterministic rules, evaluate composable strategies over historical candles, and rank top combinations on a live leaderboard. Research and simulation only: the platform executes no live exchange orders.

![Crypto Force Realtime Multi-Chart Workspace](docs/assets/realtime-charts.png)

## Key Capabilities

- **Multi-Chart Realtime Market Data:** Streams live Binance candlestick updates over one backend WebSocket connection. It distributes updates to concurrent charts and fills gaps with REST backfill.
- **Schema-Constrained AI Strategy Extractor:** Converts text ideas or public article URLs into deterministic backtest rules (`MA`, `RSI`, `Bollinger Bands`, `Support / Resistance`). It enforces SSRF-safe URL fetching, Zod validation with repair retries, and prompt-injection guards.
- **Deterministic Backtest Engine:** Simulates single and composite strategies (Majority Vote and Weighted Vote) across historical candles. It applies explicit fee and slippage accounting with zero look-ahead bias.
- **Isolated Worker Execution:** Runs CPU-heavy backtesting and strategy search inside a dedicated worker with `pg-boss` and Node.js worker threads. This keeps API latency responsive under concurrent load.
- **Strategy Discovery & Leaderboard:** Explores parameter spaces through uniform random or domain-guided search and ranks candidate combinations by risk-adjusted return metrics.

## Workspace Previews

| Strategy Engine & Library | Discovery Search |
| --- | --- |
| ![Strategy Engine](docs/assets/strategy-engine.png) | ![Discovery Leaderboard](docs/assets/discovery-leaderboard.png) |

| Backtest Results | News & Sentiment |
| --- | --- |
| ![Backtest Results](docs/assets/backtest-results.png) | ![News and Sentiment](docs/assets/news.png) |

## Architecture Overview

Crypto Force uses a TypeScript monorepo that separates pure domain logic from I/O, HTTP APIs, and background workers:

```text
apps/web (React Router + TanStack Query + Lightweight Charts)
   │  REST + WebSocket (/api/*, /ws/*)
   ▼
apps/api (Express + Better Auth + Drizzle ORM + WS Gateway)
   │  Enqueue jobs (pg-boss on PostgreSQL / BullMQ on Redis)
   ▼
apps/worker (Background job handlers + Node.js worker_threads)
   │  Pure deterministic execution (zero I/O)
   ▼
packages/engine ◄──► packages/shared (Zod contracts & schemas)
```

| Workspace | Role |
| --- | --- |
| [`apps/web`](apps/web) | React Router SPA (with prerendered landing), Tailwind CSS, shadcn/ui, TanStack Query, Lightweight Charts |
| [`apps/api`](apps/api) | Express REST API, Better Auth session/OAuth, Drizzle ORM, WebSocket fan-out gateway, pino logging |
| [`apps/worker`](apps/worker) | Background worker running backtests, strategy discovery search, news crawling, and sentiment jobs |
| [`packages/engine`](packages/engine) | Pure TypeScript strategy, combination, backtest simulator, and evaluation engine with zero I/O |
| [`packages/shared`](packages/shared) | Shared Zod schemas, API contracts, search bounds, and environment validation |

## Tech Stack

- **Frontend:** TypeScript, React, React Router, Vite, Tailwind CSS, shadcn/ui, TanStack Query, TanStack Table, React Hook Form, Lightweight Charts
- **Backend & Workers:** Node.js, Express, WebSocket (`ws`), PostgreSQL, Drizzle ORM, `pg-boss`, BullMQ, Redis, Better Auth, pino, Resend
- **Validation & Testing:** Zod, Vitest, Playwright, ESLint, Prettier

## Local Development

### Prerequisites

- Node.js `>=22.22` (see [`.nvmrc`](.nvmrc))
- pnpm 9+ (`corepack enable` activates the pinned version in [`package.json`](package.json))
- Docker Desktop (for local PostgreSQL and optional Redis)

### Start Locally

1. Install workspace dependencies:

   ```bash
   pnpm install
   ```

2. Create the local environment file from the template:

   ```bash
   cp .env.example .env      # PowerShell: Copy-Item .env.example .env
   ```

3. Start PostgreSQL and run database migrations:

   ```bash
   pnpm db:up
   pnpm db:migrate
   ```

4. Start the web app, API server, and worker together:

   ```bash
   pnpm dev
   ```

- Web app: <http://localhost:5173>
- API health check: <http://localhost:3000/api/health>

### Common Commands

| Command | Purpose |
| --- | --- |
| `pnpm test` | Run unit and integration tests across workspaces |
| `pnpm test:e2e` | Run Playwright end-to-end tests (stop `pnpm dev` first) |
| `pnpm build` | Build all apps and packages |
| `pnpm typecheck` | Run TypeScript type checks across all workspaces |
| `pnpm lint` | Run ESLint boundary and code quality rules |
| `pnpm check` | Run typecheck, lint, rule checks, export checks, doc checks, and formatting |

## Documentation

Full product specifications, architecture decisions, and testing artifacts live under [`docs/`](docs/README.md):

- [Project Brief](docs/UCs/sources/project-brief.md)
- [Use Cases](docs/UCs/README.md)
- [Architecture Overview & ADRs](docs/architecture/README.md)
- [Test Strategy](docs/testing/test-strategy.md)
- [Project Conventions](docs/conventions/README.md)
