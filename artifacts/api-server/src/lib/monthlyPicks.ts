import { fetchQuotesBatch, fetchQuoteSummaryLight, type QuoteBatchItem, type QuoteSummary } from "./yahooFinance";

/**
 * Forward-looking quant screen — selects the 10 names with the highest
 * estimated UPSIDE POTENTIAL over the next month, not stocks that have
 * already rallied.
 *
 * Pipeline:
 *   1. Batch v7 quote → price, today's move, 50d/200d MA gap, 52w range.
 *   2. Per-ticker quoteSummary (parallel, capped concurrency) →
 *        analyst targets, recommendation, forward EPS, forward PE.
 *   3. Composite forward score per stock (z-scored across the survivor set):
 *        +40%  Analyst upside       = (targetMean − price) / price
 *        +20%  Forward EPS growth   = (epsForward − epsTrailing) / |epsTrailing|
 *        +15%  Recommendation       = (3 − recommendationMean)   [1=Strong Buy → +2]
 *        +15%  Cheap forward PE     = 1 / forwardPE              [capped]
 *        +10%  Trend confirmation   = 50d MA gap, *penalized* above +30%
 *               (we don't want to buy stocks that already exploded)
 *   4. Hard filter: must have at least 3 analyst opinions AND a target
 *      price; otherwise we cannot estimate forward upside.
 *   5. Rank, take top 10, build deterministic Korean/English rationales
 *      from the actual numbers.
 *
 * This is fundamentally different from a momentum screen — it rewards
 * undervalued names with strong analyst conviction and earnings growth,
 * exactly the profile of "stocks with the most room to run."
 */

export interface MonthlyPick {
  symbol: string;
  name: string;
  market: "KOSPI" | "KOSDAQ" | "US";
  price: number;
  changePct: number | null;
  currency: string;
  score: number;
  // Concrete forward signals shown in the UI rationale.
  signals: {
    analystUpsidePct: number | null;     // (target - price) / price
    targetMean: number | null;
    targetHigh: number | null;
    targetLow: number | null;
    numAnalysts: number | null;
    recommendationMean: number | null;   // 1..5 (lower = better)
    forwardEpsGrowthPct: number | null;  // (epsFwd - epsTtm) / |epsTtm|
    forwardPE: number | null;
    momentum50d: number | null;          // price vs 50d MA, %
  };
  rationaleEn: string;
  rationaleKo: string;
}

interface Enriched {
  q: QuoteBatchItem;
  s: QuoteSummary;
  market: "KOSPI" | "KOSDAQ" | "US";
  raw: {
    analystUpside: number | null;
    forwardGrowth: number | null;
    recommendation: number | null; // (3 - mean), so higher = better
    valueQuality: number | null;
    momentumConfirm: number | null;
  };
  display: MonthlyPick["signals"];
  score: number;
}

function classifyMarket(symbol: string): "KOSPI" | "KOSDAQ" | "US" {
  if (symbol.endsWith(".KS")) return "KOSPI";
  if (symbol.endsWith(".KQ")) return "KOSDAQ";
  return "US";
}

function num(v: number | undefined | null): number | null {
  return v == null || !isFinite(v) ? null : v;
}

function zscore(values: (number | null)[]): number[] {
  const present = values.filter((v): v is number => v != null);
  if (present.length === 0) return values.map(() => 0);
  const mean = present.reduce((a, b) => a + b, 0) / present.length;
  const variance = present.reduce((a, b) => a + (b - mean) ** 2, 0) / present.length;
  const sd = Math.sqrt(variance);
  if (sd === 0) return values.map(() => 0);
  return values.map((v) => (v == null ? 0 : (v - mean) / sd));
}

const WEIGHTS = {
  analystUpside: 0.40,
  forwardGrowth: 0.20,
  recommendation: 0.15,
  valueQuality: 0.15,
  momentumConfirm: 0.10,
};

// Bounded parallel map — keeps concurrent Yahoo requests under a ceiling so
// we don't trigger rate limits on the heavy quoteSummary endpoint.
async function pmap<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) return;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

function buildRationale(e: Enriched, lang: "en" | "ko"): string {
  const d = e.display;
  const parts: string[] = [];

  if (d.analystUpsidePct != null) {
    const upPct = (d.analystUpsidePct * 100).toFixed(1);
    parts.push(lang === "ko"
      ? `애널리스트 목표가 ${upPct}% 상승여력 (n=${d.numAnalysts ?? "?"})`
      : `${upPct}% upside to consensus target (n=${d.numAnalysts ?? "?"} analysts)`);
  }
  if (d.recommendationMean != null && d.recommendationMean <= 2.2) {
    const tag = d.recommendationMean <= 1.7 ? (lang === "ko" ? "강력매수" : "Strong Buy")
                                              : (lang === "ko" ? "매수" : "Buy");
    parts.push(lang === "ko"
      ? `애널리스트 컨센서스 ${tag} (${d.recommendationMean.toFixed(1)}/5)`
      : `Consensus ${tag} (${d.recommendationMean.toFixed(1)}/5)`);
  }
  if (d.forwardEpsGrowthPct != null && d.forwardEpsGrowthPct > 0.10) {
    parts.push(lang === "ko"
      ? `선행 EPS ${(d.forwardEpsGrowthPct * 100).toFixed(0)}% 성장 전망`
      : `Forward EPS growth ${(d.forwardEpsGrowthPct * 100).toFixed(0)}%`);
  }
  if (d.forwardPE != null && d.forwardPE > 0 && d.forwardPE < 12) {
    parts.push(lang === "ko"
      ? `선행 PER ${d.forwardPE.toFixed(1)}배로 저평가`
      : `Cheap on earnings (forward PE ${d.forwardPE.toFixed(1)})`);
  }
  if (parts.length === 0) {
    parts.push(lang === "ko"
      ? "복합 시그널이 평균 이상 (목표가·추천·성장 종합)"
      : "Composite forward signal above peer average");
  }
  return parts.slice(0, 3).join(" · ");
}

export async function computeMonthlyPicks(
  universe: { symbol: string }[],
  topN: number = 10
): Promise<MonthlyPick[]> {
  const symbols = universe.map((u) => u.symbol);
  if (symbols.length === 0) return [];

  // Stage 1: batch quotes (one Yahoo call) for price + name + recent move.
  const quotes = await fetchQuotesBatch(symbols);
  const byTicker = new Map(quotes.map((q) => [q.symbol, q]));

  // Stage 2: parallel quoteSummary for each symbol — analyst data lives here,
  // not in the v7 batch endpoint. Concurrency 8 keeps wall-time ~5–8s for ~55
  // tickers without triggering Yahoo rate limits.
  const summaries = await pmap(symbols, 8, async (sym) => {
    const s = await fetchQuoteSummaryLight(sym);
    return { symbol: sym, summary: s };
  });

  // Stage 3: assemble survivors that have the minimum data we need.
  const enriched: Enriched[] = [];
  for (const { symbol, summary } of summaries) {
    const q = byTicker.get(symbol);
    if (!q || q.regularMarketPrice == null || !summary) continue;
    const fd = summary.financialData;
    const ks = summary.defaultKeyStatistics;
    const sd = summary.summaryDetail;

    const price = q.regularMarketPrice;
    const targetMean = num(fd?.targetMeanPrice);
    const targetHigh = num(fd?.targetHighPrice);
    const targetLow = num(fd?.targetLowPrice);
    const numAnalysts = num(fd?.numberOfAnalystOpinions);
    const recMean = num(fd?.recommendationMean);
    const epsTtm = num(ks?.trailingEps);
    const epsFwd = num(ks?.forwardEps);
    const fwdPE = num(sd?.forwardPE);

    // Hard filter: need analyst coverage to estimate forward upside.
    if (targetMean == null || numAnalysts == null || numAnalysts < 3) continue;

    const analystUpside = (targetMean - price) / price;
    // Reject obviously stale targets that are below current price by >30% —
    // those tend to be data errors or M&A-frozen stocks.
    if (analystUpside < -0.30) continue;

    const forwardGrowth = (epsFwd != null && epsTtm != null && epsTtm !== 0)
      ? (epsFwd - epsTtm) / Math.abs(epsTtm)
      : null;
    // Recommendation: convert so higher = more bullish (3 - mean).
    const recommendation = recMean != null ? (3 - recMean) : null;
    // Value-quality: 1 / forwardPE, capped at 0.20 (PE=5) to avoid outliers.
    const valueQuality = (fwdPE != null && fwdPE > 0 && fwdPE < 200)
      ? Math.min(1 / fwdPE, 0.20)
      : null;
    // Momentum confirmation: a *small* positive trend boost, but PENALIZE
    // names that already ran +30% above their 50d MA (catching up is harder).
    const m50 = q.fiftyDayAverageChangePercent != null ? q.fiftyDayAverageChangePercent * 100 : null;
    const momentumConfirm = m50 == null
      ? null
      : (m50 > 30 ? 30 - (m50 - 30) : m50); // penalize over-extended names

    enriched.push({
      q,
      s: summary,
      market: classifyMarket(symbol),
      raw: { analystUpside, forwardGrowth, recommendation, valueQuality, momentumConfirm },
      display: {
        analystUpsidePct: analystUpside,
        targetMean,
        targetHigh,
        targetLow,
        numAnalysts,
        recommendationMean: recMean,
        forwardEpsGrowthPct: forwardGrowth,
        forwardPE: fwdPE,
        momentum50d: m50,
      },
      score: 0,
    });
  }

  if (enriched.length === 0) return [];

  // Stage 4: z-score each factor across survivors, weighted composite.
  const zUp = zscore(enriched.map((e) => e.raw.analystUpside));
  const zGr = zscore(enriched.map((e) => e.raw.forwardGrowth));
  const zRec = zscore(enriched.map((e) => e.raw.recommendation));
  const zVQ = zscore(enriched.map((e) => e.raw.valueQuality));
  const zMo = zscore(enriched.map((e) => e.raw.momentumConfirm));

  enriched.forEach((e, i) => {
    e.score =
      zUp[i] * WEIGHTS.analystUpside +
      zGr[i] * WEIGHTS.forwardGrowth +
      zRec[i] * WEIGHTS.recommendation +
      zVQ[i] * WEIGHTS.valueQuality +
      zMo[i] * WEIGHTS.momentumConfirm;
  });

  enriched.sort((a, b) => b.score - a.score);

  return enriched.slice(0, topN).map((e) => ({
    symbol: e.q.symbol,
    name: e.q.longName ?? e.q.shortName ?? e.q.symbol,
    market: e.market,
    price: e.q.regularMarketPrice!,
    changePct: num(e.q.regularMarketChangePercent),
    currency: e.q.currency ?? "USD",
    score: Number(e.score.toFixed(3)),
    signals: e.display,
    rationaleEn: buildRationale(e, "en"),
    rationaleKo: buildRationale(e, "ko"),
  }));
}
