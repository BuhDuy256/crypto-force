# Proposed Feature Build Order

> **Document date:** 2026-11-25 (updated 2026-12-06 for Discovery, Leaderboard, Continuous Strategy Loop, and Realtime Strategy Signals Flow Functional completion).  
> **Document status:** Proposed (not an approved implementation roadmap).  
> **Implementation status snapshot:** 2026-11-25, branch `feat/market-data/websocket`, inspected commit `098d2b54f05ced81324fef2d8a0a0591f068deca`. The Strategy-Backtest, Composite Builder, and Landing idea handoff rows reflect completed work on 2026-12-02; the Discovery, Leaderboard, Continuous Strategy Loop, and Realtime Strategy Signals rows reflect completed Flow Functional work on 2026-12-06. Other rows are not rechecked.

## 1. Purpose & Scope

Recommend a dependency-aware order for building the feature flows after Market Data. This is a prioritization proposal, not a detailed implementation plan or permission to implement. A build increment is one **flow at a defined completeness level**, not an entire page. Follow the existing [roadmap](draft/implementation-plan/roadmap.md) definitions of UI Integrated, Flow Functional, and Release Ready. Independent flows may proceed in parallel.

## 2. Current Implementation Status

**As of 2026-12-06** (baseline 2026-11-25; Strategy-Backtest, Composite Builder, and Landing idea handoff updated 2026-12-02; Discovery, Leaderboard, Continuous Strategy Loop, and Realtime Strategy Signals updated 2026-12-06):

| Area | Documented implementation status | Source |
| --- | --- | --- |
| Foundation, Landing, Auth, workspace shell | Implemented; authenticated workspace routing and UI shell exist. | [System architecture](../../architecture/00-system.md) |
| Market Data | [Tracker](market-data/implementation/tracker.md) records steps 01–12 completed: REST history, REST polling, WebSocket updates, shared subscriptions, and recovery. | [Market Data tracker](market-data/implementation/tracker.md) |
| Market Data verification | Step 12 records passing scoped automated tests and reduced benchmarks. Full isolated-machine `180s × 3` benchmark remains **Inconclusive**. | [Market Data tracker](market-data/implementation/tracker.md) |
| Strategy, Library, Backtest, Composite Builder | Completed through Phase 6 as of 2026-12-02: pure `packages/engine` (MA, RSI, Bollinger Bands, Support/Resistance, MACD, `rule_set`, Composite combiner), River AI extraction, versioned persistence, `pg-boss` + `worker_threads` execution, WebSocket progress, and verified benchmarks. | [Strategy-Backtest plan](strategy-backtest/implementation/README.md) |
| Landing idea handoff | Implemented on 2026-12-02: Landing stores non-empty strategy ideas in browser storage, routes signed-out users through Auth with an idea-specific continuation notice and signed-in users directly to `/strategy`, overrides unsaved drafts, clears the stored idea on first preview or sign-out, and preserves edit mode. | `apps/web/app/utils/landing-idea.ts`, `IdeaForm.tsx`, `NextNote.tsx`, `StrategyEnginePage.tsx`, `LandingIdeaHandoff.test.tsx` |
| Discovery, Leaderboard, Continuous Strategy Loop | Completed through Phase 5 (Tasks 1–40) as of 2026-12-06 (Flow Functional): `SearchSpace`, `RandomGenerator`, `DomainGuidedGenerator`, pinned ESM engine artifact, durable `pg-boss` + `worker_threads` loop with independent stop conditions, Pause/Resume/Stop/Retry, crash recovery, Top-K Leaderboard, WebSocket hints with REST fallback, embedded Composite Builder, Re-test handoff, and `QA-08` observability reads. Phase 5 convergence Run 4 passed `16/16` checks (`QA-23`, `QA-24`, `QA-25`). Phase 6 (Tasks 41–45: extensibility proof, throughput/scaling benchmarks, `pg-boss` vs. Redis decision, CV evidence) is deferred. | [Discovery plan](discovery/implementation/README.md), [Task 40 report](discovery/implementation/reports/task-40-phase-5-gate-corrections.md) |
| Realtime Strategy Signals | Implemented on 2026-12-06 (Flow Functional): backend `RealtimeSignalService` evaluates built-in MA Crossover, Library strategies, and Composites via `@crypto-force/engine` over REST (`GET /api/market-data/signals`) and live WebSocket `signal` push on `/api/market-data/ws`; Realtime UI adds `Signals from` selector (with `DELETE /api/strategies/signal-source` reset and deleted-source fallback), `Backtest this strategy` handoff, per-chart BUY/SELL/HOLD badges (with provisional and paused states), closed-candle BUY/SELL chart markers, and strategy-driven overlays. | `apps/api/src/services/realtime-signal.service.ts`, `apps/web/app/pages/Realtime/RealtimePage.tsx`, [Market Data architecture](../../architecture/10-market-data.md) |
| News | Workspace feature page is a placeholder; its functional flows are not implemented yet. | [System architecture](../../architecture/00-system.md) |
| Domain execution | `packages/engine` exports pure indicators, 6 single strategies (MA, RSI, Bollinger Bands, Support/Resistance, MACD, `rule_set`), composite combiner, backtester, and evaluator; `apps/worker` runs `pg-boss` backtest jobs in `worker_threads`. | [Strategy-Backtest plan](strategy-backtest/implementation/README.md) |
| News sentiment | LLM integration is described as a future design, not an implemented integration. | [System architecture](../../architecture/00-system.md) |

**Evidence boundary:** These statements describe the repository's documented status at the date and commit above. “Completed” does not imply all release gates or full benchmarks passed. Revalidate status when planning a later flow.

## 3. Prioritization Criteria

1. **Dependencies:** establish executable foundations before downstream features.
2. **Core value:** market observation → strategy → backtest → evaluation → comparison → search.
3. **Vertical-slice verification:** prefer bounded user journeys with demonstrable tests.
4. **Architecture leverage:** reuse Market Data, deterministic engine contracts and background jobs.
5. **Decision readiness:** do not invent requirements or treat prototype behavior as approved.

**Proposed priorities:** P0 = first critical dependency; P1 = next product outcome; P2 = extension; P3 = supporting functionality. These are recommendations, not confirmed product decisions.

## 4. Proposed Build Order

| Order | Flow / increment | Level and priority | Rationale | Dependencies |
| --- | --- | --- | --- | --- |
| Complete | Market Data | Documented completed | REST and WebSocket market foundation is available. | Auth, shell, provider |
| Complete | Strategy → Backtest (4a) | UI Integrated, **P0** (Done) | Validated create → save → configure → run → inspect UX with stubs. | App shell, prototype flow |
| Complete | Strategy → Backtest (4b) | Flow Functional, **P0** (Done) | Real strategy contracts, library, engine, Composite Builder, River AI extraction, backtesting, evaluation, run results, and Phase 6 benchmarks. | 4a; Market Data history; API, DB, worker and engine |
| Complete | Landing idea handoff (existing increment 5) | Flow Functional, **P1** (Done) | Landing → Auth → prefilled Strategy Engine journey with draft precedence and sign-out cleanup. | Landing, Auth, strategy creation |
| Complete | Discovery & Leaderboard (4) | Flow Functional, **P1** (Done) | Merged with Order 5 in [Discovery plan](discovery/implementation/README.md) Phases 1–5: bounded candidate generation, pinned artifact execution, Top-K Leaderboard, Re-test handoff, and embedded Composite Builder. Phase 6 benchmarks/CV evidence deferred. | Functional backtest/evaluation; jobs |
| Complete | Continuous Strategy Loop (5) | Flow Functional, **P2** (Done) | Delivered in [Discovery plan](discovery/implementation/README.md) Phases 1–5: independent stop conditions, Pause/Resume/Stop/Retry, crash recovery (`QA-24`), multi-tab convergence (`QA-25`), and `QA-08` observability reads. Multi-account load verification (`QA-03`, `QA-08`, `QA-21`, `QA-22`) remains in deferred Phase 6. | Functional Discovery and reliable job lifecycle |
| Complete | Realtime Strategy Signals (6) | Flow Functional, **P2** (Done) | Backend `RealtimeSignalService` (`@crypto-force/engine`) computes BUY/SELL/HOLD signals, closed-candle markers, and strategy overlays over REST + WebSocket push; Realtime UI adds signal source selection, Backtest handoff, badges, markers, and dynamic overlays. | Strategy Engine, Market Data, signal decisions |
| 7 | News & Sentiment | UI Integrated then Flow Functional, **P2** | Build feed/crawl/sentiment; add sentiment strategies only after semantics are approved. Can run in parallel with Discovery. | News provider, worker, LLM adapter; Strategy Engine for integration |
| 8 | Settings & Profile completion | Incremental Flow Functional, **P3** | Complete secondary account flows; independent slices can move earlier. | Auth, persistence and per-setting decisions |
| Cross-cutting | Release Ready gates | Per increment | Verify accessibility, security, correctness, reliability and performance rather than deferring all checks. | Selected flow's requirements and testing |

The [existing roadmap](draft/implementation-plan/roadmap.md) orders 4a, 4b and increment 5, but leaves Discovery, Realtime, News and Settings unordered. The table preserves the previously defined increment dependencies; its new P0–P3 priorities and positions beyond increment 5 remain **Proposed**.

## 5. Feature Dependencies

```mermaid
flowchart TD
    AS[Auth and App Shell] --> UI[Strategy to Backtest: UI Integrated]
    UI --> FB[Strategy to Backtest: Functional]
    UI --> LH[Landing Idea Handoff]
    MD[Market Data] --> FB
    FB --> DI[Discovery and Leaderboard]
    FB -. Composite Builder embedded later .-> DI
    DI --> CL[Continuous Strategy Loop]
    FB --> RS[Realtime Strategy Signals]
    MD --> RS
    AS --> SP[Settings and Profile]
    NS[News and Sentiment] -. optional sentiment-strategy integration .-> FB
```

The News integration edge is **optional for the initial Strategy → Backtest flow**. Orders 5–8 are not a strict serial dependency chain.

## 6. Recommended Next Flow

Start with **News & Sentiment (Order 7, UI Integrated then Flow Functional)** or **Settings & Profile completion (Order 8, Incremental Flow Functional)**. Discovery & Leaderboard (Order 4), Continuous Strategy Loop (Order 5), and Realtime Strategy Signals (Order 6) are complete at Flow Functional; Discovery Phase 6 (Tasks 41–45: generator extensibility proof, throughput/scaling benchmarks, `pg-boss` vs. Redis decision, and CV evidence) is deferred and does not block downstream feature flows. Apply the [increment workflow](draft/implementation-plan/roadmap.md): Define Goal → Explore → Review → Resolve → Plan → Build & Test.

## 7. Open Decisions & Revisit Triggers

| Decision | Source | Affected flows |
| --- | --- | --- |
| Sentiment thresholds and 24-hour aggregation | [OQ-036, OQ-037](../../open-questions.md) | News and Sentiment |
| Time zone and research defaults | [OQ-049, OQ-055](../../open-questions.md) | Settings and Backtest |

Review this proposal when a dependency is completed, requirements are approved or changed, or new test evidence changes feasibility. Verify the live open-question statuses before planning implementation.

## 8. References

- [Existing Prototype to Implementation Roadmap](draft/implementation-plan/roadmap.md)
- [Market Data tracker](market-data/implementation/tracker.md)
- [System architecture](../../architecture/00-system.md)
- [Use Cases](../../UCs/README.md)
- [Project brief](../../UCs/sources/project-brief.md)
- [System description](../../UCs/sources/system-description.md)
- [Prototype behavior index](../../design/prototype/docs/requirements/README.md)
- [Open questions](../../open-questions.md)
