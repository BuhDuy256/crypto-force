# Phase 3 Execution Design

Read this file for the exact contracts and algorithms that Tasks 4 through 8 implement.

The [implementation plan](../README.md) owns Global Constraints and Task protocol.
Each executor reads both files and its own task file.
The Discovery use case owns product behavior and default values [[1, Miền tìm kiếm và dữ liệu]](#ref-1).
Existing executable definitions remain the contract consumed by backtest [[2]](#ref-2).

## Phase 3 Decisions

| Topic | Decision |
| --- | --- |
| Ownership | Shared owns valid configuration and candidate schemas. Engine owns indexing, identity, and pure generation. Worker lifecycle and persistence wait for later phases. |
| Execution | One new agent executes each task. The orchestrator reviews its report and authorizes the next task. Human approval is not a gate between these tasks. |
| Existing edits | Preserve existing edits in the three Discovery UI files. No Phase 3 task changes them. |
| Methods | The contract uses `random` and `domain_guided`. Generator IDs use the same values. Genetic is absent from the executable enum. |
| Configuration | `SearchConfiguration` contains `method`, concrete `seed`, `space`, `stopConditions`, and `topK`. Every field is required. |
| Space | `SearchSpaceInput` contains `blocks`, `voteMethods`, and `risk`. Blocks contain `{ kind, parameters }`. Risk contains `{ allowShort: boolean, stopLossPercent: number \| null, takeProfitPercent: number \| null }`. |
| Stop conditions | `{ candidates: number \| null, timeMinutes: number \| null, stagnantRounds: number \| null }`. Null disables that condition. At least one is non-null. Use the UC integer ranges. |
| Candidate | `SearchCandidate` contains `{ sequence: number, identity: string, definition: ExecutableStrategyDefinition }`. Sequence is a positive safe integer. Identity is a nonempty string. Check definition with the existing executable schema. |
| Versions | Each generator exposes `version: '1.0.0'` for the initial algorithm. This is a new algorithm version, not a measured app version. Later snapshots must retain it and actual engine/strategy/Score/candle versions. Do not invent those versions here. |
| Defaults | `createDefaultSearchConfiguration(seed: number)` returns a fresh valid object. Copy the approved grids and settings from the UC. Require the caller's concrete seed. Fix risk defaults to `allowShort: true`, null stop loss, and null take profit. |
| SHORT behavior | Singles receive the configured `allowShort`. Composites retain existing engine behavior: both directions are available. Do not change the existing composite definition to add an `allowShort` field. |
| Validation | Reject invalid individual values, unknown fields, duplicate block kinds, and any selected block with no valid tuple. Delete duplicate values before applying the distinct-value count limit. Exclude invalid cross-parameter tuples from a partly valid grid. |
| Normalization | Sort numeric axes ascending. Enum order is `sma, ema`, `trend, crossover`, and `reversion, breakout`. Sort vote methods `majority, weighted`. Normalize engine block order lexicographically by kind. Shared default display order stays MA, RSI, Bollinger, S/R. |
| MA mapping | The UC grid label `mode` maps to the existing definition field `signalMode`. The wire grid uses `signalMode`. |
| Risk | Risk is fixed for the experiment. Singles receive all risk settings. Composites receive stop loss and take profit on the outer definition. Composite blocks use null stop loss and take profit. |
| Resource use | Enumerate only each block's parameter variants. Never materialize the Cartesian product of blocks, subsets, votes, and weights. Keep segment sizes and ranks as bigint. Serialize future API counts as decimal strings. |
| Warm-up | Call existing strategy plugins through `StrategyRegistry`. Return the maximum requirement over valid variants in eligible segments. Candle loading and validation remain outside the pure core. |
| Excluded count | Count the raw eligible domain using distinct scalar values before cross-parameter filtering. Subtract the valid domain size. Weight/vote factors apply to both counts. This counts excluded candidates, not failed evaluations. |
| Identity | Canonical JSON includes executable parameters, risk, strategy kind, voting method, and normalized block-weight pairs. It excludes names and sequence. For Majority, normalize weights to ones. For Weighted, divide each weight by their sum. |
| Mutation | Parse and detach the input at space construction. Every `at` call returns a detached definition. A caller cannot change a space or later candidates by editing source arrays or prior output. |
| Resume boundary | Regenerate the same stream and skip the retained emitted prefix. Storage, accepted-result counters, and worker recovery are later-phase responsibilities. |

These decisions implement finite Search, reproducibility, and extension requirements [[1, Miền tìm kiếm và dữ liệu]](#ref-1) [[3, Modifiability]](#ref-3).
The initial algorithm version and indexing order are technical design decisions under the authorized Phase 3 scope.
The single-strategy SHORT default follows the existing bidirectional composite execution model [[2]](#ref-2).
The explicit flag preserves a caller's single-strategy choice.

## Indexed Domain

For each selected kind, enumerate its scalar axes in schema field order.
Use these field orders:

| Kind | Parameter order |
| --- | --- |
| `ma_crossover` | `fastPeriod`, `slowPeriod`, `maType`, `signalMode` |
| `rsi` | `period`, `oversold`, `overbought` |
| `bollinger_bands` | `period`, `stdDevMultiplier`, `mode` |
| `support_resistance` | `lookback`, `tolerancePercent`, `mode` |

The rightmost axis advances fastest. Delete tuples that fail the existing single-strategy schema.
Use ascending subset masks over lexicographically sorted selected kinds. The first kind owns the lowest bit.
Random admits every nonempty subset. A singleton has one segment and no voting dimension.
Domain-guided admits only subsets with MA, RSI, and Bollinger or S/R.
For each composite subset, create Majority then Weighted segments when selected.
Majority has one vector of ones. Weighted uses positive integer compositions of ten divided by ten.
Sort these vectors lexicographically by their integer entries in canonical block order.
For each segment, block variants form a mixed-radix product. The weight vector is the fastest axis.
Add segment sizes with bigint. Find the segment for a rank, then divide by its radices to obtain the candidate.

Use schema output before identity serialization. Recursively sort object keys.
For a composite, pair each block with its weight before sorting blocks.
Normalize the weight vector and recursively serialize the resulting definition.
Use deterministic code-point ordering for keys and kinds. Do not use locale-dependent comparisons.

## Seeded Sampling

Both generators use the same permutation mechanism over their method's eligible SearchSpace.
The constructor requires a matching space method and a concrete unsigned seed.
Initialize the unsigned 32-bit state with that seed, including seed zero.
For each Mulberry32 word, perform these JavaScript operations in order:

```ts
state = (state + 0x6d2b79f5) >>> 0;
let word = state;
word = Math.imul(word ^ (word >>> 15), word | 1);
word ^= word + Math.imul(word ^ (word >>> 7), word | 61);
const result = (word ^ (word >>> 14)) >>> 0;
```

To draw below positive bigint `bound`, use the bit length of `bound - 1n`.
For bound one, return zero without consuming a word.
Concatenate enough words, with the first word most significant. Mask off bits above the required length.
Reject values greater than or equal to bound and draw again. Do not reduce a word modulo bound.

Use sparse Fisher-Yates with a bigint-to-bigint map and `remaining = space.size`.
Draw `j` below remaining. Emit rank `map.get(j) ?? j`.
Set `last = remaining - 1n`. Store `map.get(last) ?? last` at key j.
Delete key last and decrement remaining. Return null when remaining reaches zero.
This samples all eligible ranks with equal weight at each draw.
Memory grows with emitted ranks, instead of total domain size.
The later worker enforces the evaluation safety cap. The generator does not confuse generation with successful evaluation counts.

## Task Order and Review Focus

| Task | Artifact | Acceptance focus |
| --- | --- | --- |
| [4](task-04-design-pure-search.md) | Architecture and ADRs | Every pure-core driver has a mechanism and a later-phase boundary |
| [5](task-05-define-search-contracts.md) | Shared contracts | Invalid scalar values reject input while partly valid grids remain usable |
| [6](task-06-index-search-space.md) | Indexed SearchSpace | Exact counts, excluded tuples, block-weight ownership, maximum warm-up, and detached outputs |
| [7](task-07-implement-seeded-generators.md) | Generators | Seeded replay, no repetition, finite exhaustion, domain groups, and bigint sampling |
| [8](task-08-verify-search-core.md) | Integration and final gate | Golden order, existing backtest consumption, extension boundary, and accurate architecture state |

## References

1. <a id="ref-1"></a>[Discovery](../../../../../UCs/discovery.md)
2. <a id="ref-2"></a>[Backtesting & Trade Simulation](../../../../../architecture/13-backtesting.md)
3. <a id="ref-3"></a>[Quality Attributes](../../../../../UCs/quality-attributes.md)
