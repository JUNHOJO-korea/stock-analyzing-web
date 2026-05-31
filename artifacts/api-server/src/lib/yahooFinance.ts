/**
 * Custom Yahoo Finance client using direct API calls.
 * - v8 chart endpoint works without crumb (price, 52-week range)
 * - v10 quoteSummary needs a crumb (fundamentals); we try once and cache it
 */

const BASE_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
};

// ─── Crumb cache ──────────────────────────────────────────────────────────────

interface CrumbCache {
  crumb: string;
  cookie: string;
  expiresAt: number;
}

let crumbCache: CrumbCache | null = null;

async function fetchCrumb(): Promise<CrumbCache | null> {
  if (crumbCache && crumbCache.expiresAt > Date.now()) return crumbCache;

  try {
    // Step 1: consent / cookie page
    const consentRes = await fetch(
      "https://fc.yahoo.com",
      { headers: BASE_HEADERS, redirect: "follow" }
    );

    // Collect cookies from Set-Cookie
    const rawCookies = consentRes.headers.getSetCookie?.() ?? [];
    let cookie = rawCookies
      .map((c) => c.split(";")[0])
      .join("; ");

    // Step 2: get the crumb
    const crumbRes = await fetch(
      "https://query1.finance.yahoo.com/v1/test/getcrumb",
      {
        headers: {
          ...BASE_HEADERS,
          Cookie: cookie,
          "X-Yahoo-Client-Info": "crumb",
        },
      }
    );

    const crumb = (await crumbRes.text()).trim();

    if (!crumb || crumb.startsWith("{") || crumb.length === 0) {
      return null;
    }

    crumbCache = { crumb, cookie, expiresAt: Date.now() + 3_600_000 };
    return crumbCache;
  } catch {
    return null;
  }
}

// ─── v8 chart — no crumb needed ───────────────────────────────────────────────

export interface ChartMeta {
  symbol: string;
  longName?: string;
  shortName?: string;
  currency?: string;
  exchangeName?: string;
  regularMarketPrice?: number;
  chartPreviousClose?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketVolume?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
}

export async function fetchChart(ticker: string): Promise<ChartMeta | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=1d`;
    const res = await fetch(url, { headers: BASE_HEADERS });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart: { result: Array<{ meta: ChartMeta }> | null };
    };
    return json.chart?.result?.[0]?.meta ?? null;
  } catch {
    return null;
  }
}

// ─── Historical price series ──────────────────────────────────────────────────

export interface PricePoint {
  date: string; // ISO YYYY-MM-DD
  close: number;
}

/**
 * Fetch a historical daily price series for ~6 months.
 */
export async function fetchPriceHistory(ticker: string): Promise<PricePoint[]> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=6mo`;
    const res = await fetch(url, { headers: BASE_HEADERS });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      chart: {
        result: Array<{
          timestamp?: number[];
          indicators?: { quote?: Array<{ close?: Array<number | null> }> };
        }> | null;
      };
    };
    const result = json.chart?.result?.[0];
    if (!result?.timestamp || !result.indicators?.quote?.[0]?.close) return [];
    const ts = result.timestamp;
    const closes = result.indicators.quote[0].close;
    const out: PricePoint[] = [];
    for (let i = 0; i < ts.length; i++) {
      const c = closes[i];
      if (c == null || !isFinite(c)) continue;
      out.push({
        date: new Date(ts[i] * 1000).toISOString().slice(0, 10),
        close: c,
      });
    }
    return out;
  } catch {
    return [];
  }
}

// ─── Multi-range OHLC series for the interactive chart ────────────────────────

export type ChartRange = "1D" | "1W" | "1M" | "6M" | "1Y" | "5Y";

export interface ChartPoint {
  /** Epoch seconds (intraday ranges need time-of-day, not just the date). */
  t: number;
  close: number;
}

export interface ChartSeries {
  range: ChartRange;
  currency?: string;
  /** IANA exchange timezone (e.g. "America/New_York") so intraday times render in market time. */
  timezone?: string;
  /** True for intraday ranges (1D/1W) so the client formats the axis as time. */
  intraday: boolean;
  points: ChartPoint[];
}

// Yahoo v8 chart accepts (range, interval) pairs. We pick an interval that
// keeps each range to a reasonable number of points.
const RANGE_CONFIG: Record<ChartRange, { range: string; interval: string; intraday: boolean }> = {
  "1D": { range: "1d", interval: "5m", intraday: true },
  "1W": { range: "5d", interval: "30m", intraday: true },
  "1M": { range: "1mo", interval: "1d", intraday: false },
  "6M": { range: "6mo", interval: "1d", intraday: false },
  "1Y": { range: "1y", interval: "1d", intraday: false },
  "5Y": { range: "5y", interval: "1wk", intraday: false },
};

/**
 * Fetch a price series for an interactive chart at the requested range. Uses
 * the Yahoo v8 chart endpoint (no crumb required) and returns epoch-second
 * timestamps so intraday ranges render correctly.
 */
export async function fetchChartSeries(
  ticker: string,
  range: ChartRange
): Promise<ChartSeries> {
  const cfg = RANGE_CONFIG[range] ?? RANGE_CONFIG["6M"];
  const empty: ChartSeries = { range, intraday: cfg.intraday, points: [] };
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${cfg.interval}&range=${cfg.range}`;
    const res = await fetch(url, { headers: BASE_HEADERS });
    if (!res.ok) return empty;
    const json = (await res.json()) as {
      chart: {
        result: Array<{
          meta?: { currency?: string; exchangeTimezoneName?: string };
          timestamp?: number[];
          indicators?: { quote?: Array<{ close?: Array<number | null> }> };
        }> | null;
      };
    };
    const result = json.chart?.result?.[0];
    if (!result?.timestamp || !result.indicators?.quote?.[0]?.close) return empty;
    const ts = result.timestamp;
    const closes = result.indicators.quote[0].close;
    const points: ChartPoint[] = [];
    for (let i = 0; i < ts.length; i++) {
      const c = closes[i];
      if (c == null || !isFinite(c)) continue;
      points.push({ t: ts[i], close: c });
    }
    return {
      range,
      currency: result.meta?.currency,
      timezone: result.meta?.exchangeTimezoneName,
      intraday: cfg.intraday,
      points,
    };
  } catch {
    return empty;
  }
}

// ─── v10 quoteSummary — needs crumb ───────────────────────────────────────────

export interface QuoteSummary {
  financialData?: {
    recommendationKey?: string;
    recommendationMean?: number;
    numberOfAnalystOpinions?: number;
    targetLowPrice?: number;
    targetHighPrice?: number;
    targetMeanPrice?: number;
    currentPrice?: number;
    revenueGrowth?: number;
    earningsGrowth?: number;
    grossMargins?: number;
    operatingMargins?: number;
    profitMargins?: number;
    returnOnEquity?: number;
    returnOnAssets?: number;
    debtToEquity?: number;
    currentRatio?: number;
    freeCashflow?: number;
    totalDebt?: number;
    totalCash?: number;
  };
  summaryDetail?: {
    trailingPE?: number;
    forwardPE?: number;
    dividendYield?: number;
    beta?: number;
    fiftyTwoWeekHigh?: number;
    fiftyTwoWeekLow?: number;
    marketCap?: number;
  };
  defaultKeyStatistics?: {
    pegRatio?: number;
    priceToBook?: number;
    enterpriseToEbitda?: number;
    shortRatio?: number;
    trailingEps?: number;
    forwardEps?: number;
    sharesOutstanding?: number;
    earningsQuarterlyGrowth?: number;
  };
  // Yahoo also returns this in financialData but we expose it for clarity:
  // recommendationMean is 1=Strong Buy, 2=Buy, 3=Hold, 4=Underperform, 5=Sell.
  assetProfile?: {
    sector?: string;
    industry?: string;
    longBusinessSummary?: string;
  };
  earnings?: {
    earningsChart?: {
      quarterly?: Array<{
        date?: string;
        actual?: number;
        estimate?: number;
      }>;
    };
  };
}

/**
 * Lightweight variant of fetchQuoteSummary used by the bulk picks screener.
 * Only fetches financialData + defaultKeyStatistics + summaryDetail (the
 * modules we need for analyst targets, recommendations, EPS, and PEs) so
 * each call is faster than the full version above.
 */
export async function fetchQuoteSummaryLight(
  ticker: string
): Promise<QuoteSummary | null> {
  const cred = await fetchCrumb();
  if (!cred) return null;
  try {
    const modules = ["financialData", "defaultKeyStatistics", "summaryDetail"].join(",");
    const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=${encodeURIComponent(modules)}&crumb=${encodeURIComponent(cred.crumb)}&formatted=false`;
    const res = await fetch(url, { headers: { ...BASE_HEADERS, Cookie: cred.cookie } });
    if (!res.ok) return null;
    const json = (await res.json()) as { quoteSummary: { result: Array<QuoteSummary> | null } };
    return json.quoteSummary?.result?.[0] ?? null;
  } catch {
    return null;
  }
}

export async function fetchQuoteSummary(
  ticker: string
): Promise<QuoteSummary | null> {
  const cred = await fetchCrumb();
  if (!cred) return null;

  try {
    const modules = [
      "financialData",
      "summaryDetail",
      "defaultKeyStatistics",
      "assetProfile",
      "earnings",
    ].join(",");

    const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=${encodeURIComponent(modules)}&crumb=${encodeURIComponent(cred.crumb)}&formatted=false`;

    const res = await fetch(url, {
      headers: {
        ...BASE_HEADERS,
        Cookie: cred.cookie,
      },
    });

    if (!res.ok) return null;

    const json = (await res.json()) as {
      quoteSummary: { result: Array<QuoteSummary> | null };
    };

    const result = json.quoteSummary?.result?.[0];
    return result ?? null;
  } catch {
    return null;
  }
}

// ─── Competitors via recommendations ─────────────────────────────────────────

export interface CompetitorQuote {
  symbol: string;
  name?: string;
}

export async function fetchCompetitors(ticker: string): Promise<CompetitorQuote[]> {
  try {
    const url = `https://query2.finance.yahoo.com/v6/finance/recommendationsbysymbol/${encodeURIComponent(ticker)}`;
    const res = await fetch(url, { headers: BASE_HEADERS });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      finance: {
        result: Array<{ recommendedSymbols: Array<{ symbol: string }> }> | null;
      };
    };
    const symbols = json.finance?.result?.[0]?.recommendedSymbols ?? [];
    return symbols.slice(0, 5).map((s) => ({ symbol: s.symbol }));
  } catch {
    return [];
  }
}

// ─── Batch quotes ─────────────────────────────────────────────────────────────

export interface QuoteBatchItem {
  symbol: string;
  shortName?: string;
  longName?: string;
  regularMarketPrice?: number;
  regularMarketChange?: number;
  regularMarketChangePercent?: number;
  regularMarketVolume?: number;
  currency?: string;
  marketCap?: number;
  // Extended fields used by the monthly-picks screen. Yahoo v7 returns these
  // by default for most equities; they may be undefined for thinly traded
  // names or when the batch falls back to chart-only data.
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  fiftyTwoWeekHighChangePercent?: number;
  fiftyTwoWeekLowChangePercent?: number;
  fiftyDayAverage?: number;
  fiftyDayAverageChangePercent?: number;
  twoHundredDayAverage?: number;
  twoHundredDayAverageChangePercent?: number;
  trailingPE?: number;
  forwardPE?: number;
  priceToBook?: number;
  epsTrailingTwelveMonths?: number;
  epsForward?: number;
  averageDailyVolume3Month?: number;
}

/**
 * Fetch quotes for many tickers in a single Yahoo v7 request.
 * Falls back to per-ticker fetchChart if v7 fails or returns nothing.
 */
export async function fetchQuotesBatch(symbols: string[]): Promise<QuoteBatchItem[]> {
  const cleaned = symbols.map((s) => s.trim()).filter(Boolean);
  if (cleaned.length === 0) return [];

  const tryV7 = async (): Promise<QuoteBatchItem[] | null> => {
    try {
      const cred = await fetchCrumb();
      const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(cleaned.join(","))}${cred ? `&crumb=${encodeURIComponent(cred.crumb)}` : ""}`;
      const res = await fetch(url, {
        headers: {
          ...BASE_HEADERS,
          ...(cred ? { Cookie: cred.cookie } : {}),
        },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        quoteResponse?: { result?: QuoteBatchItem[] | null };
      };
      const out = json.quoteResponse?.result ?? null;
      if (!out || out.length === 0) return null;
      return out;
    } catch {
      return null;
    }
  };

  const v7 = await tryV7();
  if (v7) return v7;

  // Fallback: parallel chart calls
  const results = await Promise.all(
    cleaned.map(async (sym) => {
      const meta = await fetchChart(sym);
      if (!meta) return null;
      const price = meta.regularMarketPrice;
      const prev = meta.chartPreviousClose;
      const change = price != null && prev != null ? price - prev : undefined;
      const changePct = price != null && prev != null && prev !== 0 ? ((price - prev) / prev) * 100 : undefined;
      const item: QuoteBatchItem = {
        symbol: sym,
        shortName: meta.shortName,
        longName: meta.longName,
        regularMarketPrice: price,
        regularMarketChange: change,
        regularMarketChangePercent: changePct,
        regularMarketVolume: meta.regularMarketVolume,
        currency: meta.currency,
      };
      return item;
    })
  );
  return results.filter((r): r is QuoteBatchItem => r !== null);
}

// ─── News search ─────────────────────────────────────────────────────────────

export interface YahooNewsItem {
  title?: string;
  publisher?: string;
  link?: string;
  providerPublishTime?: number;
}

export interface NewsContext {
  /** Full English company name from Yahoo (e.g. "Samsung Biologics Co.,Ltd."). */
  englishName?: string;
  /** Korean name when known (e.g. "삼성바이오로직스"). */
  koreanName?: string;
  /** Additional search aliases (lowercased). */
  aliases?: string[];
}

const STOPWORDS = new Set([
  "co", "ltd", "inc", "corp", "corporation", "company", "holdings", "group",
  "the", "and", "&", "plc", "ag", "sa", "se", "nv",
]);

/**
 * Reduce a company name to its identifying tokens. "Samsung Biologics Co.,Ltd."
 * → ["samsung", "biologics"]. Used both to build search queries and to filter
 * irrelevant articles out of Yahoo's noisy news search.
 */
function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[.,()'"]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

/**
 * Build a tight Yahoo search query string from a company name. Quoting the
 * primary name biases Yahoo toward exact-phrase matches instead of returning
 * unrelated headlines that happen to contain a single common token.
 */
function buildQueries(ticker: string, ctx?: NewsContext): string[] {
  const queries: string[] = [];
  // For US tickers Yahoo's news index recognizes the symbol directly.
  const isKorean = /\.K[SQ]$/i.test(ticker);
  if (!isKorean) queries.push(ticker);

  if (ctx?.englishName) {
    // Trim corporate suffixes for cleaner queries.
    const trimmed = ctx.englishName
      .replace(/[,.]/g, " ")
      .replace(/\b(Co|Ltd|Inc|Corp|Corporation|Company|Holdings|Group|PLC|AG|SA)\b\.?/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    if (trimmed.length >= 3) queries.push(`"${trimmed}"`);
  }
  if (ctx?.koreanName && ctx.koreanName.length >= 2) {
    queries.push(ctx.koreanName);
  }
  // Final fallback for Korean stocks: try the symbol (often returns junk but
  // better than nothing if name search yields zero results).
  if (isKorean && queries.length === 0) queries.push(ticker);
  return queries;
}

/** A title/summary is considered relevant if it contains any name token. */
function isRelevant(item: YahooNewsItem, tokens: string[], koreanName?: string): boolean {
  if (tokens.length === 0 && !koreanName) return true; // no filter possible
  const haystack = `${item.title ?? ""} ${(item as { summary?: string }).summary ?? ""}`.toLowerCase();
  if (koreanName && haystack.includes(koreanName.toLowerCase())) return true;
  return tokens.some((t) => {
    // Word-boundary match for Latin tokens to avoid "lg" matching "logged".
    if (/^[a-z0-9]+$/i.test(t)) {
      const re = new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      return re.test(haystack);
    }
    return haystack.includes(t);
  });
}

async function searchNewsOnce(query: string): Promise<YahooNewsItem[]> {
  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&newsCount=20&quotesCount=0&enableFuzzyQuery=false`;
    const res = await fetch(url, {
      headers: { ...BASE_HEADERS, Referer: "https://finance.yahoo.com/" },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { news?: YahooNewsItem[] };
    return json.news ?? [];
  } catch {
    return [];
  }
}

/**
 * Fetch news from Google News RSS. Yahoo's `v1/finance/search?q=` endpoint is
 * effectively broken for company-name queries (it returns the same generic
 * top-news list for every query, including Korean ticker codes), so we use
 * Google News as the primary source. It's free, requires no auth, supports
 * Korean queries via hl=ko&gl=KR, and actually returns articles relevant to
 * the company name.
 */
async function fetchGoogleNews(
  query: string,
  lang: "ko" | "en"
): Promise<YahooNewsItem[]> {
  try {
    const params = lang === "ko" ? "hl=ko&gl=KR&ceid=KR:ko" : "hl=en-US&gl=US&ceid=US:en";
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${params}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; StockAnalyzer/1.0)" },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssItems(xml);
  } catch {
    return [];
  }
}

/**
 * Lightweight RSS 2.0 parser tailored to Google News output. Avoids pulling
 * in an XML dependency for a format we know exactly. Each <item> has:
 *   <title>Headline - Source Name</title>
 *   <link>https://news.google.com/rss/articles/...</link>
 *   <pubDate>Wed, 13 May 2026 01:49:16 GMT</pubDate>
 *   <source url="...">Source</source>
 */
function parseRssItems(xml: string): YahooNewsItem[] {
  const items: YahooNewsItem[] = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/g;
  const titleRe = /<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/;
  const linkRe = /<link>([\s\S]*?)<\/link>/;
  const dateRe = /<pubDate>([\s\S]*?)<\/pubDate>/;
  const sourceRe = /<source[^>]*>([\s\S]*?)<\/source>/;

  let match: RegExpExecArray | null;
  while ((match = itemRe.exec(xml)) !== null) {
    const block = match[1];
    const titleRaw = titleRe.exec(block)?.[1]?.trim() ?? "";
    const link = linkRe.exec(block)?.[1]?.trim() ?? "";
    const dateRaw = dateRe.exec(block)?.[1]?.trim() ?? "";
    const source = sourceRe.exec(block)?.[1]?.trim();

    if (!titleRaw) continue;

    // Google News titles are formatted "Headline - Publisher". Prefer the
    // explicit <source> tag when present (authoritative); only fall back to
    // splitting on " - " when source is missing AND the trailing segment
    // looks like a publisher name (short, no terminal punctuation).
    let title = titleRaw;
    let publisher = source;
    if (source && titleRaw.endsWith(` - ${source}`)) {
      title = titleRaw.slice(0, -(` - ${source}`.length)).trim();
    } else if (!source) {
      const dashIdx = titleRaw.lastIndexOf(" - ");
      if (dashIdx > 0 && dashIdx > titleRaw.length - 50) {
        const inferred = titleRaw.slice(dashIdx + 3).trim();
        if (inferred.length > 0 && inferred.length < 40 && !/[.!?]$/.test(inferred)) {
          title = titleRaw.slice(0, dashIdx).trim();
          publisher = inferred;
        }
      }
    }

    const ts = dateRaw ? Math.floor(new Date(dateRaw).getTime() / 1000) : undefined;
    items.push({
      title: decodeHtmlEntities(title),
      publisher: publisher ? decodeHtmlEntities(publisher) : undefined,
      link,
      providerPublishTime: ts && !isNaN(ts) ? ts : undefined,
    });
  }
  return items;
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)));
}

/**
 * Fetch company news. Yahoo's news search keys on company names, not Korean
 * ticker codes, so for Korean stocks we MUST query by name — querying with
 * "207940.KS" returns generic top news (Fed governors, sports, etc.).
 *
 * Strategy:
 *   1. Build a list of queries: ticker (US only), quoted English name,
 *      Korean name. Each is tried in turn.
 *   2. Merge results, dedupe by URL.
 *   3. Filter by relevance: title or summary must contain at least one
 *      identifying token from the company name (or the Korean name verbatim).
 *      This drops the cross-contamination Yahoo's search injects.
 */
export async function fetchNews(
  ticker: string,
  ctx?: NewsContext
): Promise<YahooNewsItem[]> {
  const isKorean = /\.K[SQ]$/i.test(ticker);
  const all: YahooNewsItem[] = [];

  // Primary source: Google News RSS. Issue parallel queries for the Korean
  // and English names (and the US ticker symbol) so we get the union of
  // domestic and English-language coverage.
  const googleQueries: Array<{ q: string; lang: "ko" | "en" }> = [];
  if (ctx?.koreanName) googleQueries.push({ q: ctx.koreanName, lang: "ko" });
  if (ctx?.englishName) {
    const cleanedEn = ctx.englishName
      .replace(/[,.]/g, " ")
      .replace(/\b(Co|Ltd|Inc|Corp|Corporation|Company|Holdings|Group|PLC|AG|SA)\b\.?/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    if (cleanedEn.length >= 3) {
      // Quote the name to bias toward exact-phrase matches.
      googleQueries.push({ q: `"${cleanedEn}" stock`, lang: "en" });
    }
  }
  if (!isKorean && /^[A-Z]+$/.test(ticker) && ticker.length >= 2) {
    googleQueries.push({ q: `${ticker} stock`, lang: "en" });
  }

  if (googleQueries.length > 0) {
    const results = await Promise.all(googleQueries.map((g) => fetchGoogleNews(g.q, g.lang)));
    for (const r of results) all.push(...r);
  }

  // Tertiary fallback: Yahoo (works for some US tickers but is unreliable for
  // company-name queries). Only invoked if Google returned nothing.
  if (all.length === 0) {
    const yahooQueries = buildQueries(ticker, ctx);
    const yahooResults = await Promise.all(yahooQueries.map((q) => searchNewsOnce(q)));
    for (const r of yahooResults) all.push(...r);
  }

  // Dedupe by link (or title as fallback).
  const seen = new Set<string>();
  const deduped: YahooNewsItem[] = [];
  for (const it of all) {
    const key = (it.link ?? it.title ?? "").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(it);
  }

  // Build relevance tokens from every name we know about.
  const tokenSet = new Set<string>();
  if (ctx?.englishName) nameTokens(ctx.englishName).forEach((t) => tokenSet.add(t));
  for (const a of ctx?.aliases ?? []) nameTokens(a).forEach((t) => tokenSet.add(t));
  // For US tickers the symbol itself is a strong relevance signal.
  if (!isKorean && ticker.length >= 2 && /^[A-Z]+$/.test(ticker)) {
    tokenSet.add(ticker.toLowerCase());
  }
  const tokens = [...tokenSet];

  const relevant = deduped.filter((it) => isRelevant(it, tokens, ctx?.koreanName));
  // Strict policy: if filtering kills everything we return EMPTY rather than
  // junk. The user explicitly asked for accurate results — bad data is worse
  // than no data.
  // Sort by recency (newest first).
  relevant.sort((a, b) => (b.providerPublishTime ?? 0) - (a.providerPublishTime ?? 0));
  return relevant.slice(0, 20);
}
