export const BENCHMARK_SEED = 20261202;
export const DEFAULT_START_TIME_MS = Date.UTC(2025, 0, 1);

function createMulberry32(initialSeed) {
  let state = initialSeed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateSeededCandles({
  count,
  timeframeMs = 60_000,
  startTimeMs = DEFAULT_START_TIME_MS,
  basePrice = 50_000,
  seed = BENCHMARK_SEED,
}) {
  const random = createMulberry32(seed);
  const candles = new Array(count);
  let previousClose = basePrice;

  for (let i = 0; i < count; i++) {
    const wave =
      0.018 * Math.sin((2 * Math.PI * i) / 4320) +
      0.009 * Math.sin((2 * Math.PI * i) / 720) +
      0.004 * Math.cos((2 * Math.PI * i) / 97);
    const targetPrice = basePrice * (1 + wave);
    const meanReversion = ((targetPrice - previousClose) / previousClose) * 0.02;
    const shock = (random() - 0.5) * 0.006;

    const open = previousClose;
    const close = Math.max(1, open * (1 + meanReversion + shock));
    const upperWickRatio = 0.0003 + random() * 0.0025;
    const lowerWickRatio = 0.0003 + random() * 0.0025;
    const high = Math.max(open, close) * (1 + upperWickRatio);
    const low = Math.max(0.01, Math.min(open, close) * (1 - lowerWickRatio));
    const volume = 10 + random() * 250 + Math.abs(close - open) * 0.2;

    candles[i] = {
      openTime: startTimeMs + i * timeframeMs,
      open,
      high,
      low,
      close,
      volume,
    };
    previousClose = close;
  }

  return candles;
}
