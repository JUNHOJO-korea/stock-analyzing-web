import { Router, type IRouter } from "express";
import { anthropic } from "@workspace/integrations-anthropic-ai";
import {
  GetStockDataParams,
  GetStockDataResponse,
  GetStockNewsParams,
  GetStockNewsResponse,
  GetStockChartParams,
  GetStockChartResponse,
  AnalyzeStockParams,
} from "@workspace/api-zod";
import {
  fetchChart,
  fetchQuoteSummary,
  fetchNews,
  fetchCompetitors,
  fetchPriceHistory,
  fetchChartSeries,
  type ChartRange,
} from "../../lib/yahooFinance";
import { computeWACC, buildScenarios, type ScenarioBundle } from "../../lib/dcf";
import { lookupKoreanStock } from "../movers";

/**
 * Normalize a ticker for Yahoo Finance.
 * - Uppercases letters
 * - 6-digit pure-numeric tickers default to KOSPI (.KS), e.g. 005930 -> 005930.KS
 * - Preserves any user-supplied suffix (.KS, .KQ, .T, .HK, .L, etc.)
 */
function normalizeTicker(raw: string): string {
  const t = raw.trim().toUpperCase();
  // If user already provided a suffix, keep as-is
  if (t.includes(".")) return t;
  // 6-digit numeric → assume Korean KOSPI listing
  if (/^[0-9]{6}$/.test(t)) return `${t}.KS`;
  return t;
}

async function resolveKoreanTicker(raw: string): Promise<string> {
  const t = raw.trim().toUpperCase();
  if (t.includes(".") || !/^[0-9]{6}$/.test(t)) return normalizeTicker(raw);
  // Try KOSPI first, then KOSDAQ
  const ks = `${t}.KS`;
  const kq = `${t}.KQ`;
  const ksMeta = await fetchChart(ks);
  if (ksMeta?.regularMarketPrice != null) return ks;
  const kqMeta = await fetchChart(kq);
  if (kqMeta?.regularMarketPrice != null) return kq;
  return ks;
}

const router: IRouter = Router();

function n(val: unknown): number | null {
  if (val == null || typeof val !== "number" || isNaN(val) || !isFinite(val))
    return null;
  return val;
}
function s(val: unknown): string | null {
  if (val == null || typeof val !== "string" || val.trim() === "") return null;
  return val;
}

const RISK_FREE_RATE = 0.045;
const EQUITY_RISK_PREMIUM = 0.055;
const COST_OF_DEBT_PRETAX = 0.06;
const TAX_RATE = 0.21;
const FORECAST_YEARS = 10;
const TERMINAL_GROWTH = 0.025;

function buildValuation(args: {
  price: number | null;
  marketCap: number | null;
  freeCashFlow: number | null;
  beta: number | null;
  revenueGrowthYoY: number | null;
  earningsGrowthYoY: number | null;
  debtToEquity: number | null;
  sharesOutstanding: number | null;
  totalDebt?: number | null;
  cash?: number | null;
}): {
  valuation: {
    scenarios: Array<Omit<ScenarioBundle["scenarios"][number], "fairValuePerShare" | "upsidePct"> & {
      fairValuePerShare: number | null;
      upsidePct: number | null;
    }>;
    impliedGrowthRate: number | null;
    baseFairValue: number | null;
    baseUpsidePct: number | null;
    assumptions: {
      baseFCF: number | null;
      baseGrowthRate: number;
      forecastYears: number;
      terminalGrowth: number;
      wacc: number;
      riskFreeRate: number;
      equityRiskPremium: number;
      beta: number;
      costOfDebtPretax: number;
      taxRate: number;
      netDebt: number | null;
      sharesOutstanding: number | null;
    };
    riskScore: number;
    dataQuality: Array<{ field: string; ok: boolean; note: string | null }>;
  };
} {
  const { price, marketCap, freeCashFlow, beta, revenueGrowthYoY, earningsGrowthYoY, debtToEquity, sharesOutstanding } = args;

  const dataQuality: Array<{ field: string; ok: boolean; note: string | null }> = [
    { field: "price", ok: price != null, note: price == null ? "missing" : null },
    { field: "marketCap", ok: marketCap != null, note: marketCap == null ? "missing" : null },
    { field: "freeCashFlow", ok: freeCashFlow != null && freeCashFlow > 0, note: freeCashFlow == null ? "missing" : freeCashFlow <= 0 ? "negative or zero — DCF unreliable" : null },
    { field: "beta", ok: beta != null, note: beta == null ? "defaulted to 1.1" : null },
    { field: "sharesOutstanding", ok: sharesOutstanding != null && sharesOutstanding > 0, note: sharesOutstanding == null ? "missing" : null },
    { field: "revenueGrowth", ok: revenueGrowthYoY != null, note: revenueGrowthYoY == null ? "defaulted to 6%" : null },
    { field: "debtToEquity", ok: debtToEquity != null, note: debtToEquity == null ? "defaulted to 0.4" : null },
  ];

  const effBeta = beta ?? 1.1;
  const totalDebtEst = args.totalDebt ?? (marketCap != null && debtToEquity != null ? marketCap * (debtToEquity / 100) : 0);
  const cashEst = args.cash ?? 0;
  const netDebt = totalDebtEst - cashEst;
  const wacc = computeWACC({
    riskFreeRate: RISK_FREE_RATE,
    equityRiskPremium: EQUITY_RISK_PREMIUM,
    beta: effBeta,
    costOfDebtPretax: COST_OF_DEBT_PRETAX,
    taxRate: TAX_RATE,
    marketCap: marketCap ?? 0,
    totalDebt: totalDebtEst,
  });

  // Choose the more conservative (lower) of revenue/earnings growth, capped between 2% and 25%
  const growthSignals = [revenueGrowthYoY, earningsGrowthYoY].filter((g): g is number => g != null);
  const rawGrowth = growthSignals.length > 0 ? Math.min(...growthSignals) : 0.06;
  const baseGrowthRate = Math.max(0.02, Math.min(0.25, rawGrowth));

  const baseFCF = freeCashFlow;
  const sh = sharesOutstanding;

  const assumptions = {
    baseFCF,
    baseGrowthRate,
    forecastYears: FORECAST_YEARS,
    terminalGrowth: TERMINAL_GROWTH,
    wacc,
    riskFreeRate: RISK_FREE_RATE,
    equityRiskPremium: EQUITY_RISK_PREMIUM,
    beta: effBeta,
    costOfDebtPretax: COST_OF_DEBT_PRETAX,
    taxRate: TAX_RATE,
    netDebt,
    sharesOutstanding: sh,
  };

  // Risk score: higher beta, weaker margins/FCF, high debt → higher score
  let risk = 30;
  if (effBeta > 1.3) risk += 15;
  else if (effBeta > 1.0) risk += 5;
  if (debtToEquity != null && debtToEquity > 100) risk += 15;
  if (freeCashFlow == null || freeCashFlow <= 0) risk += 25;
  if (revenueGrowthYoY != null && revenueGrowthYoY < 0) risk += 15;
  risk = Math.max(0, Math.min(100, risk));

  if (baseFCF == null || baseFCF <= 0 || sh == null || sh <= 0 || price == null || price <= 0) {
    return {
      valuation: {
        scenarios: [],
        impliedGrowthRate: null,
        baseFairValue: null,
        baseUpsidePct: null,
        assumptions,
        riskScore: risk,
        dataQuality,
      },
    };
  }

  const bundle = buildScenarios({
    baseFCF,
    baseGrowthRate,
    forecastYears: FORECAST_YEARS,
    terminalGrowth: TERMINAL_GROWTH,
    wacc,
    netDebt,
    sharesOutstanding: sh,
    currentPrice: price,
  });

  // Normalize NaN / Infinity to null on every scenario field
  const safeNum = (v: number) => (typeof v === "number" && isFinite(v) ? v : null);
  const safeScenarios = bundle.scenarios.map((s) => ({
    name: s.name,
    growthRate: s.growthRate,
    terminalGrowth: s.terminalGrowth,
    wacc: s.wacc,
    fairValuePerShare: safeNum(s.fairValuePerShare),
    upsidePct: safeNum(s.upsidePct),
  }));

  return {
    valuation: {
      scenarios: safeScenarios,
      impliedGrowthRate: safeNum(bundle.impliedGrowthRate),
      baseFairValue: safeNum(bundle.baseFairValue),
      baseUpsidePct: safeNum(bundle.baseUpsidePct),
      assumptions,
      riskScore: risk,
      dataQuality,
    },
  };
}

router.get("/stock/:ticker", async (req, res): Promise<void> => {
  const params = GetStockDataParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid ticker" });
    return;
  }

  const ticker = await resolveKoreanTicker(params.data.ticker);

  const [chart, summary, competitorSymbols, priceHistory] = await Promise.all([
    fetchChart(ticker),
    fetchQuoteSummary(ticker),
    fetchCompetitors(ticker),
    fetchPriceHistory(ticker),
  ]);

  if (!chart) {
    res.status(404).json({ error: `Ticker "${ticker}" not found` });
    return;
  }

  const competitorCharts = await Promise.all(
    competitorSymbols.map((c) => fetchChart(c.symbol))
  );

  const fd = summary?.financialData;
  const sd = summary?.summaryDetail;
  const ks = summary?.defaultKeyStatistics;
  const ap = summary?.assetProfile;
  const earningsData = summary?.earnings;

  const recentEarnings: Array<{
    date: string;
    actual: number | null;
    estimate: number | null;
    surprise: number | null;
  }> = [];

  if (earningsData?.earningsChart?.quarterly) {
    for (const q of earningsData.earningsChart.quarterly.slice(-4)) {
      const actual = n(q.actual);
      const estimate = n(q.estimate);
      recentEarnings.push({
        date: q.date ?? "Unknown",
        actual,
        estimate,
        surprise:
          actual != null && estimate != null && estimate !== 0
            ? n(((actual - estimate) / Math.abs(estimate)) * 100)
            : null,
      });
    }
  }

  const price = n(chart.regularMarketPrice);
  const marketCap = n(sd?.marketCap);
  const freeCashFlow = n(fd?.freeCashflow);
  const beta = n(sd?.beta);
  const revenueGrowthYoY = n(fd?.revenueGrowth);
  const earningsGrowthYoY = n(fd?.earningsGrowth);
  const debtToEquity = n(fd?.debtToEquity);
  const sharesOutstanding = n(ks?.sharesOutstanding);
  const totalDebt = n(fd?.totalDebt);
  const cash = n(fd?.totalCash);

  const { valuation } = buildValuation({
    price, marketCap, freeCashFlow, beta, revenueGrowthYoY, earningsGrowthYoY,
    debtToEquity, sharesOutstanding, totalDebt, cash,
  });

  // When DCF can't run (missing FCF / shares — common for many KOSPI names),
  // fall back to analyst consensus so the summary cards aren't all em-dashes.
  // We populate baseFairValue from targetMeanPrice and derive baseUpsidePct.
  // impliedFcfGrowth stays null because it's a DCF-specific concept.
  if (valuation.baseFairValue == null && price != null && price > 0) {
    const tMean = n(fd?.targetMeanPrice);
    const tHigh = n(fd?.targetHighPrice);
    const tLow = n(fd?.targetLowPrice);
    const fallbackFair = tMean ?? (tHigh != null && tLow != null ? (tHigh + tLow) / 2 : tHigh ?? tLow);
    if (fallbackFair != null && fallbackFair > 0) {
      valuation.baseFairValue = fallbackFair;
      valuation.baseUpsidePct = (fallbackFair - price) / price;
      valuation.dataQuality.push({ field: "baseFairValue", ok: true, note: "DCF unavailable — sourced from analyst consensus target." });
    }
  }

  // Build a 6-month forward forecast: linear interpolation from current price
  // toward each scenario's fair value (full DCF horizon ~10y), scaled to 6 months.
  // forecast_t = price + (fair - price) * (6/12) / forecastYears
  // Approx: assume convergence toward fair value at constant annualized rate
  // pulled forward proportionally to 6mo of the full forecastYears horizon.
  const horizonMonths = 6;
  const horizonYears = horizonMonths / 12;
  const fyears = valuation.assumptions.forecastYears || 10;
  const projectAt6m = (fair: number | null): number | null => {
    if (fair == null || !isFinite(fair) || fair <= 0) return null;
    if (price == null || !isFinite(price) || price <= 0) return null;
    const annualReturn = Math.pow(fair / price, 1 / fyears) - 1;
    const projected = price * Math.pow(1 + annualReturn, horizonYears);
    return isFinite(projected) ? projected : null;
  };
  const findScenario = (name: "bull" | "base" | "bear") =>
    valuation.scenarios.find((s) => s.name === name)?.fairValuePerShare ?? null;

  // Primary source: DCF scenarios. Fallback: analyst targets (covers Korean
  // names where Yahoo doesn't expose free cash flow). Final fallback when no
  // analyst data: ±15% / 0% gentle envelope so the chart still renders bands.
  const analystHigh = n(fd?.targetHighPrice);
  const analystMean = n(fd?.targetMeanPrice);
  const analystLow = n(fd?.targetLowPrice);
  const dcfBull = findScenario("bull");
  const dcfBase = findScenario("base");
  const dcfBear = findScenario("bear");
  const dcfHas = dcfBull != null || dcfBase != null || dcfBear != null;
  const analystHas = analystHigh != null || analystMean != null || analystLow != null;

  let forecast: { horizonMonths: number; bull: number | null; base: number | null; bear: number | null };
  if (dcfHas) {
    forecast = {
      horizonMonths,
      bull: projectAt6m(dcfBull),
      base: projectAt6m(dcfBase),
      bear: projectAt6m(dcfBear),
    };
  } else if (analystHas && price != null && price > 0) {
    // Analyst targets are typically 12-month — scale to 6-month at constant rate.
    const scale12to6 = (target: number | null): number | null => {
      if (target == null || !isFinite(target) || target <= 0) return null;
      const r = Math.sqrt(target / price); // (target/price)^(6/12)
      const projected = price * r;
      return isFinite(projected) ? projected : null;
    };
    let bull = scale12to6(analystHigh);
    let base = scale12to6(analystMean);
    let bear = scale12to6(analystLow);
    // Fill any missing band from the available ones so all three lines render.
    const anchor = base ?? (bull != null && bear != null ? (bull + bear) / 2 : bull ?? bear ?? price);
    if (base == null) base = anchor;
    if (bull == null) bull = Math.max(anchor, anchor * 1.10);
    if (bear == null) bear = Math.min(anchor, anchor * 0.90);
    // Enforce ordering bull ≥ base ≥ bear (analyst data can be inconsistent).
    const sorted = [bull, base, bear].sort((a, b) => b - a);
    forecast = {
      horizonMonths,
      bull: sorted[0],
      base: sorted[1],
      bear: sorted[2],
    };
  } else if (price != null && price > 0) {
    forecast = {
      horizonMonths,
      bull: price * 1.15,
      base: price,
      bear: price * 0.85,
    };
  } else {
    forecast = { horizonMonths, bull: null, base: null, bear: null };
  }

  const stockData = {
    ticker,
    name: s(chart.longName ?? chart.shortName) ?? ticker,
    sector: s(ap?.sector),
    industry: s(ap?.industry),
    price,
    currency: s(chart.currency),
    marketCap,
    peRatio: n(sd?.trailingPE),
    forwardPE: n(sd?.forwardPE),
    pegRatio: n(ks?.pegRatio),
    eps: n(ks?.trailingEps),
    epsForward: n(ks?.forwardEps),
    revenueGrowthYoY,
    earningsGrowthYoY,
    grossMargin: n(fd?.grossMargins),
    operatingMargin: n(fd?.operatingMargins),
    netMargin: n(fd?.profitMargins),
    returnOnEquity: n(fd?.returnOnEquity),
    returnOnAssets: n(fd?.returnOnAssets),
    debtToEquity,
    currentRatio: n(fd?.currentRatio),
    freeCashFlow,
    dividendYield: n(sd?.dividendYield),
    week52High: n(chart.fiftyTwoWeekHigh ?? sd?.fiftyTwoWeekHigh),
    week52Low: n(chart.fiftyTwoWeekLow ?? sd?.fiftyTwoWeekLow),
    priceToBook: n(ks?.priceToBook),
    enterpriseValueToEbitda: n(ks?.enterpriseToEbitda),
    analystTargetLow: n(fd?.targetLowPrice),
    analystTargetHigh: n(fd?.targetHighPrice),
    analystTargetMean: n(fd?.targetMeanPrice),
    analystRecommendation: s(fd?.recommendationKey),
    analystCount: n(fd?.numberOfAnalystOpinions),
    beta,
    sharesOutstanding,
    shortRatio: n(ks?.shortRatio),
    recentEarnings,
    competitors: competitorSymbols
      .map((c, i) => {
        const cc = competitorCharts[i];
        return {
          ticker: c.symbol,
          name: s(cc?.longName ?? cc?.shortName) ?? c.symbol,
          marketCap: null,
          peRatio: null,
        };
      })
      .filter((c) => c.name !== c.ticker || c.ticker.length > 0),
    description: s(ap?.longBusinessSummary),
    valuation,
    priceHistory,
    forecast,
  };

  const validated = GetStockDataResponse.parse(stockData);
  res.json(validated);
});

router.get("/stock/:ticker/news", async (req, res): Promise<void> => {
  const params = GetStockNewsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid ticker" });
    return;
  }

  const ticker = await resolveKoreanTicker(params.data.ticker);
  // Pull the chart for the company's English name (Yahoo's news index keys on
  // names, not Korean tickers). Korean alias dictionary supplies the Korean
  // name when available for an additional relevance signal.
  const chart = await fetchChart(ticker);
  const alias = lookupKoreanStock(ticker);
  const newsItems = await fetchNews(ticker, {
    englishName: chart?.longName ?? chart?.shortName ?? alias?.name,
    koreanName: alias?.korean,
    aliases: alias?.aliases,
  });
  const thirtyDaysAgo = Date.now() / 1000 - 30 * 24 * 60 * 60;

  const articles = newsItems
    .filter((a) => !a.providerPublishTime || a.providerPublishTime >= thirtyDaysAgo)
    .slice(0, 15)
    .map((a) => ({
      title: a.title ?? "Untitled",
      publisher: s(a.publisher),
      link: s(a.link),
      publishedAt: a.providerPublishTime
        ? new Date(a.providerPublishTime * 1000).toISOString()
        : null,
      summary: null,
    }));

  const validated = GetStockNewsResponse.parse(articles);
  res.json(articles.length === validated.length ? validated : articles);
});

router.get("/stock/:ticker/chart/:range", async (req, res): Promise<void> => {
  const params = GetStockChartParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid ticker or range" });
    return;
  }

  const ticker = await resolveKoreanTicker(params.data.ticker);
  const series = await fetchChartSeries(ticker, params.data.range as ChartRange);

  const payload = {
    range: series.range,
    currency: series.currency ?? null,
    timezone: series.timezone ?? null,
    intraday: series.intraday,
    points: series.points,
  };
  const validated = GetStockChartResponse.safeParse(payload);
  res.json(validated.success ? validated.data : payload);
});

// Per-IP rate limit for the costly streaming LLM analysis: 10 / 60s.
const analyzeBuckets = new Map<string, { count: number; resetAt: number }>();
function analyzeRateLimit(req: { ip?: string; socket?: { remoteAddress?: string } }): boolean {
  const key = req.ip ?? req.socket?.remoteAddress ?? "anon";
  const now = Date.now();
  const b = analyzeBuckets.get(key);
  if (!b || b.resetAt < now) {
    analyzeBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (b.count >= 10) return false;
  b.count++;
  return true;
}

router.post("/stock/:ticker/analyze", async (req, res): Promise<void> => {
  if (!analyzeRateLimit(req)) {
    res.status(429).json({ error: "Rate limit exceeded. Try again in a minute." });
    return;
  }
  const params = AnalyzeStockParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid ticker" });
    return;
  }

  const ticker = await resolveKoreanTicker(params.data.ticker);
  const lang = req.query.lang === "ko" ? "ko" : "en";

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const alias = lookupKoreanStock(ticker);
  const [chart, summary] = await Promise.all([
    fetchChart(ticker),
    fetchQuoteSummary(ticker),
  ]);
  const newsItems = await fetchNews(ticker, {
    englishName: chart?.longName ?? chart?.shortName ?? alias?.name,
    koreanName: alias?.korean,
    aliases: alias?.aliases,
  });

  if (!chart) {
    res.write(`data: ${JSON.stringify({ error: `Ticker "${ticker}" not found or invalid` })}\n\n`);
    res.end();
    return;
  }

  const fd = summary?.financialData;
  const sd = summary?.summaryDetail;
  const ks = summary?.defaultKeyStatistics;
  const ap = summary?.assetProfile;

  const price = n(chart.regularMarketPrice);
  const marketCap = n(sd?.marketCap);
  const freeCashFlow = n(fd?.freeCashflow);
  const beta = n(sd?.beta);
  const revenueGrowthYoY = n(fd?.revenueGrowth);
  const earningsGrowthYoY = n(fd?.earningsGrowth);
  const debtToEquity = n(fd?.debtToEquity);
  const sharesOutstanding = n(ks?.sharesOutstanding);

  const { valuation } = buildValuation({
    price, marketCap, freeCashFlow, beta, revenueGrowthYoY, earningsGrowthYoY,
    debtToEquity, sharesOutstanding,
    totalDebt: n(fd?.totalDebt), cash: n(fd?.totalCash),
  });

  const ccy = chart.currency ?? "USD";
  const ccySym: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", CNY: "¥", KRW: "₩", HKD: "HK$", INR: "₹" };
  const sym = ccySym[ccy] ?? `${ccy} `;
  const pct = (v: number | null | undefined, dp = 1) => v != null ? `${(v * 100).toFixed(dp)}%` : "N/A";
  const fmt = (v: number | null | undefined, dp = 2) => v != null ? v.toFixed(dp) : "N/A";
  const money = (v: number | null | undefined) => v != null ? `${sym}${v.toFixed(2)}` : "N/A";
  const moneyLarge = (v: number | null | undefined) => {
    if (v == null) return "N/A";
    const abs = Math.abs(v);
    if (abs >= 1e12) return `${sym}${(v / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${sym}${(v / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sym}${(v / 1e6).toFixed(2)}M`;
    return `${sym}${v.toFixed(0)}`;
  };

  const newsHeadlines = newsItems
    .slice(0, 10)
    .map((a, i) => `${i + 1}. ${a.title ?? "Untitled"} (${a.publisher ?? "Unknown"})`)
    .join("\n");

  const companyName = chart.longName ?? chart.shortName ?? ticker;

  const base = valuation.scenarios.find((sc) => sc.name === "base");
  const bull = valuation.scenarios.find((sc) => sc.name === "bull");
  const bear = valuation.scenarios.find((sc) => sc.name === "bear");

  const dcfBlock = base
    ? `**DCF Valuation (computed by quantitative engine):**
- Base case fair value: ${money(valuation.baseFairValue)} per share (${pct(valuation.baseUpsidePct)} ${valuation.baseUpsidePct != null && valuation.baseUpsidePct >= 0 ? "upside" : "downside"} vs current price)
- Bull case: ${money(bull?.fairValuePerShare)} (${pct(bull?.upsidePct)} upside) — assumes ${pct(bull?.growthRate)} FCF growth, ${pct(bull?.terminalGrowth, 2)} terminal
- Base case: ${money(base.fairValuePerShare)} — assumes ${pct(base.growthRate)} FCF growth, ${pct(base.terminalGrowth, 2)} terminal
- Bear case: ${money(bear?.fairValuePerShare)} (${pct(bear?.upsidePct)}) — assumes ${pct(bear?.growthRate)} FCF growth, ${pct(bear?.terminalGrowth, 2)} terminal
- WACC: ${pct(valuation.assumptions.wacc, 2)} (β ${fmt(valuation.assumptions.beta)}, Rf ${pct(valuation.assumptions.riskFreeRate, 2)}, ERP ${pct(valuation.assumptions.equityRiskPremium, 2)})
- Forecast horizon: ${valuation.assumptions.forecastYears} years
- Implied growth (Reverse DCF): ${pct(valuation.impliedGrowthRate)} — this is the FCF growth the current price requires
- Risk score: ${valuation.riskScore.toFixed(0)}/100`
    : `**DCF Valuation:** Cannot be computed (missing or non-positive free cash flow, or missing shares outstanding). Use multiples-based valuation instead and call this out clearly in the Data Quality Checklist section.`;

  const prompt = `You are a senior equity research analyst at a top-tier institutional fund (Capital, T. Rowe Price, Baillie Gifford, or similar). Your output is read by portfolio managers who allocate billions. You write with the precision and intellectual honesty of a published research note — direct, evidence-based, and willing to take a clear position. You never hedge to "have it both ways."

You are analyzing **${ticker} — ${companyName}**.

---

**MARKET DATA** (all monetary values in ${ccy})
- Price: ${money(price)}
- Market cap: ${moneyLarge(marketCap)}
- 52-wk range: ${money(chart.fiftyTwoWeekLow)} – ${money(chart.fiftyTwoWeekHigh)}
- Beta: ${fmt(beta)}

**COMPANY**
- Sector / Industry: ${ap?.sector ?? "N/A"} / ${ap?.industry ?? "N/A"}
${ap?.longBusinessSummary ? `- Description: ${ap.longBusinessSummary.slice(0, 500)}` : ""}

**MULTIPLES**
- Trailing P/E: ${fmt(sd?.trailingPE)} | Forward P/E: ${fmt(sd?.forwardPE)} | PEG: ${fmt(ks?.pegRatio)}
- P/B: ${fmt(ks?.priceToBook)} | EV/EBITDA: ${fmt(ks?.enterpriseToEbitda)}

**FUNDAMENTALS**
- Revenue growth YoY: ${pct(revenueGrowthYoY)} | Earnings growth YoY: ${pct(earningsGrowthYoY)}
- Gross / Op / Net margin: ${pct(fd?.grossMargins)} / ${pct(fd?.operatingMargins)} / ${pct(fd?.profitMargins)}
- ROE: ${pct(fd?.returnOnEquity)} | ROA: ${pct(fd?.returnOnAssets)}
- FCF: ${moneyLarge(freeCashFlow)} | D/E: ${fmt(debtToEquity)} | Current ratio: ${fmt(fd?.currentRatio)}

**SELL-SIDE CONSENSUS**
- ${fd?.numberOfAnalystOpinions ?? "?"} analysts | Mean target: ${money(fd?.targetMeanPrice)} (range ${money(fd?.targetLowPrice)}–${money(fd?.targetHighPrice)}) | Recommendation: ${fd?.recommendationKey ?? "N/A"}

${dcfBlock}

**RECENT NEWS (last 30d)**
${newsHeadlines || "(no recent headlines available)"}

---

Write a structured equity research note in Markdown. Tone: analyst-style, precise, and opinionated. Use phrases like "the market appears to be discounting…", "we estimate…", "the bull thesis hinges on…", "this assumes sustained margin expansion of…". When you cite a specific number, append a source tag in parentheses immediately after it: \`(Actual)\` for reported financials, \`(Calculated)\` for our DCF/derived figures, \`(Estimated)\` for forward-looking projections, \`(User assumption)\` for assumed inputs like WACC, and \`(Mock)\` only if a number is genuinely a placeholder. Write exactly these sections in this order:

## Investment Thesis
3–5 sentences. The single clearest articulation of why this stock is worth (or not worth) owning over a 12–24 month horizon. State your view.

## Key Debate
What are the bulls and bears actually arguing about right now? Frame it as the central question the market is trying to answer. Two short paragraphs.

## What the Market Is Pricing In
Use the Reverse DCF implied growth rate (${pct(valuation.impliedGrowthRate)}) and current multiples to back out what assumptions are baked into today's price. Be specific — e.g., "At the current price the market is implicitly assuming ~X% FCF growth for the next decade, which would be Y% above the consensus revenue trajectory." Compare against the company's history and peer group.

## Why the Stock Could Go Up
3–5 specific, numbered drivers — not generic platitudes. Each driver should be a concrete, measurable outcome (e.g., "Operating margin expansion to 30% (Estimated) — currently at ${pct(fd?.operatingMargins)} (Actual). Each 100bps of margin = ~$X EPS").

## Why the Stock Could Go Down
3–5 specific, numbered risks. Be honest. Quantify where possible.

## What Would Change Our View
Bullets. Specific events, prints, or data points that would force you to upgrade or downgrade. E.g., "Two consecutive quarters of <10% revenue growth would invalidate the base-case growth assumption and bring fair value down to ~$X."

## Key Assumptions Table
A markdown table with columns: Assumption | Value | Source | Sensitivity. Include at minimum: revenue growth, operating margin, FCF margin, WACC, terminal growth, forecast years, beta. Tag each row's source.

## Data Quality Checklist
A markdown table with columns: Item | Status | Note. Status is ✅ / ⚠️ / ❌. Cover: FCF availability and sign, shares-outstanding precision, beta source, debt data, growth-rate input, sell-side coverage depth. Be candid about what is weak.

## Recommendation
**Rating: [BUY / SELL / HOLD / ADD]**
**Conviction: [High / Medium / Low]**
**12-Month Price Target: $X (range $L – $H)**
**One-line thesis:** A single sentence.

Be direct. Take a position. The portfolio manager reading this needs a recommendation, not a survey of opinions.${
    lang === "ko"
      ? `

---

**중요 — 출력 언어 지시사항:**
위의 모든 내용을 **반드시 자연스러운 한국어로** 작성하십시오. 한국 증권사(미래에셋, 삼성증권, NH투자증권 등) 리서치센터의 기관투자자용 보고서 톤을 유지하십시오.

- 섹션 제목도 한국어로 번역하십시오:
  - "Investment Thesis" → "## 투자 의견"
  - "Key Debate" → "## 핵심 쟁점"
  - "What the Market Is Pricing In" → "## 시장이 반영 중인 기대치"
  - "Why the Stock Could Go Up" → "## 상승 동력"
  - "Why the Stock Could Go Down" → "## 하락 리스크"
  - "What Would Change Our View" → "## 투자의견 변경 트리거"
  - "Key Assumptions Table" → "## 주요 가정 표" (표 헤더도 한국어로: 가정 | 값 | 출처 | 민감도)
  - "Data Quality Checklist" → "## 데이터 품질 체크리스트" (헤더: 항목 | 상태 | 비고)
  - "Recommendation" → "## 투자의견"
- "Rating: BUY/SELL/HOLD/ADD" → "**투자의견: 매수 / 매도 / 보유 / 비중확대**"
- "Conviction" → "**확신도: 높음 / 중간 / 낮음**"
- "12-Month Price Target" → "**12개월 목표주가**"
- "One-line thesis" → "**한 줄 요약**"
- 출처 태그도 한국어: \`(실적)\` (Actual), \`(계산)\` (Calculated), \`(추정)\` (Estimated), \`(가정)\` (User assumption), \`(임시)\` (Mock)
- 숫자와 통화 단위는 그대로 유지하되 (예: ₩279,000, $150.5B), 본문은 자연스러운 한국 금융 전문 용어를 사용하십시오 (예: "영업이익률 확장", "FCF 성장률", "WACC", "잉여현금흐름", "가중평균자본비용", "사측 가이던스", "컨센서스 대비").
- 분석가 어조 표현 예시: "당사는 ~로 추정한다", "시장은 ~를 가격에 반영하고 있는 것으로 판단된다", "강세 시나리오의 핵심은 ~에 달려 있다", "보수적으로 보더라도 ~".

영어 단어를 섞지 마십시오. 모든 문장을 자연스러운 한국어로 작성하십시오.`
      : ""
  }`;

  try {
    const stream = anthropic.messages.stream({
      model: "claude-sonnet-4-6",
      max_tokens: 8192,
      messages: [{ role: "user", content: prompt }],
    });

    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        res.write(`data: ${JSON.stringify({ content: event.delta.text })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    req.log.error({ err, ticker }, "AI analysis failed");
    res.write(`data: ${JSON.stringify({ error: "Failed to generate analysis" })}\n\n`);
    res.end();
  }
});

export default router;
