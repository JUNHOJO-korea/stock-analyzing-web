import { Router, type IRouter } from "express";
import { anthropic } from "@workspace/integrations-anthropic-ai";
import { fetchQuotesBatch, fetchNews, type QuoteBatchItem } from "../lib/yahooFinance";
import { computeMonthlyPicks, type MonthlyPick } from "../lib/monthlyPicks";

const router: IRouter = Router();

// Simple in-memory token-bucket rate limiter for LLM-backed endpoints.
// Per-IP: 20 requests / 60s.
const rlBuckets = new Map<string, { count: number; resetAt: number }>();
const RL_WINDOW_MS = 60_000;
const RL_MAX = 20;
function rateLimit(req: { ip?: string; socket?: { remoteAddress?: string } }): boolean {
  const key = req.ip ?? req.socket?.remoteAddress ?? "anon";
  const now = Date.now();
  const bucket = rlBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    rlBuckets.set(key, { count: 1, resetAt: now + RL_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RL_MAX) return false;
  bucket.count++;
  return true;
}

// Ticker / symbol allowlist: letters, digits, dot, dash; up to 15 chars.
const TICKER_RE = /^[A-Z0-9.\-]{1,15}$/;

// Curated universes — major liquid names per market.
const KOSPI_UNIVERSE = [
  "005930.KS", // Samsung Electronics
  "000660.KS", // SK Hynix
  "207940.KS", // Samsung Biologics
  "005380.KS", // Hyundai Motor
  "035420.KS", // NAVER
  "051910.KS", // LG Chem
  "005490.KS", // POSCO Holdings
  "006400.KS", // Samsung SDI
  "035720.KS", // Kakao
  "068270.KS", // Celltrion
  "105560.KS", // KB Financial
  "055550.KS", // Shinhan Financial
  "012330.KS", // Hyundai Mobis
  "028260.KS", // Samsung C&T
  "066570.KS", // LG Electronics
  "003670.KS", // Posco Future M
  "017670.KS", // SK Telecom
  "015760.KS", // KEPCO
  "032830.KS", // Samsung Life
  "086790.KS", // Hana Financial
];

const KOSDAQ_UNIVERSE = [
  "247540.KQ", // Ecopro BM
  "086520.KQ", // Ecopro
  "091990.KQ", // Celltrion Healthcare → now merged but kept for example
  "196170.KQ", // Alteogen
  "263750.KQ", // Pearl Abyss
  "112040.KQ", // Wemade
  "041510.KQ", // SM Entertainment
  "035900.KQ", // JYP Entertainment
  "293490.KQ", // Kakao Games
  "058470.KQ", // Leeno Industrial
  "240810.KQ", // Wonik IPS
  "095340.KQ", // ISC
  "357780.KQ", // Solbrain
  "278280.KQ", // Cheonbo
  "067310.KQ", // HansolChemical
];

const US_UNIVERSE = [
  "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AVGO",
  "BRK-B", "LLY", "JPM", "V", "WMT", "MA", "COST", "NFLX",
  "AMD", "ORCL", "CRM", "ADBE",
];

// Korean-name aliases for common Korean stocks. Yahoo's search API rejects
// non-Latin queries, so we provide a small local dictionary so users can type
// "삼성", "카카오", "네이버", etc. and find the right ticker. We also include
// common English alternative spellings ("Samsung", "Kakao") as fallback.
interface KoreanAlias {
  symbol: string;
  name: string; // Display name (English from Yahoo)
  korean: string; // Official Korean name
  aliases: string[]; // Additional searchable forms (lowercased)
  exchange: string;
}
const KOREAN_ALIASES: KoreanAlias[] = [
  { symbol: "005930.KS", name: "Samsung Electronics Co., Ltd.", korean: "삼성전자", aliases: ["samsung electronics", "samsung", "삼성", "삼전"], exchange: "KOSPI" },
  { symbol: "000660.KS", name: "SK hynix Inc.", korean: "SK하이닉스", aliases: ["sk hynix", "hynix", "에스케이하이닉스", "하이닉스"], exchange: "KOSPI" },
  { symbol: "207940.KS", name: "Samsung Biologics Co.,Ltd.", korean: "삼성바이오로직스", aliases: ["samsung biologics", "삼바"], exchange: "KOSPI" },
  { symbol: "005380.KS", name: "Hyundai Motor Company", korean: "현대차", aliases: ["hyundai motor", "hyundai", "현대자동차", "현대"], exchange: "KOSPI" },
  { symbol: "035420.KS", name: "NAVER Corporation", korean: "네이버", aliases: ["naver"], exchange: "KOSPI" },
  { symbol: "051910.KS", name: "LG Chem Ltd.", korean: "LG화학", aliases: ["lg chem", "엘지화학"], exchange: "KOSPI" },
  { symbol: "005490.KS", name: "POSCO Holdings Inc.", korean: "포스코홀딩스", aliases: ["posco", "포스코"], exchange: "KOSPI" },
  { symbol: "006400.KS", name: "Samsung SDI Co., Ltd.", korean: "삼성SDI", aliases: ["samsung sdi"], exchange: "KOSPI" },
  { symbol: "035720.KS", name: "Kakao Corp.", korean: "카카오", aliases: ["kakao"], exchange: "KOSPI" },
  { symbol: "068270.KS", name: "Celltrion, Inc.", korean: "셀트리온", aliases: ["celltrion"], exchange: "KOSPI" },
  { symbol: "105560.KS", name: "KB Financial Group Inc.", korean: "KB금융", aliases: ["kb financial", "kb금융지주", "케이비금융"], exchange: "KOSPI" },
  { symbol: "055550.KS", name: "Shinhan Financial Group Co., Ltd.", korean: "신한지주", aliases: ["shinhan", "신한금융지주", "신한금융"], exchange: "KOSPI" },
  { symbol: "086790.KS", name: "Hana Financial Group Inc.", korean: "하나금융지주", aliases: ["hana financial", "하나금융", "하나"], exchange: "KOSPI" },
  { symbol: "012330.KS", name: "Hyundai Mobis Co.,Ltd", korean: "현대모비스", aliases: ["hyundai mobis", "mobis"], exchange: "KOSPI" },
  { symbol: "028260.KS", name: "Samsung C&T Corporation", korean: "삼성물산", aliases: ["samsung c&t", "samsung ct"], exchange: "KOSPI" },
  { symbol: "066570.KS", name: "LG Electronics Inc.", korean: "LG전자", aliases: ["lg electronics", "엘지전자", "엘지", "lg"], exchange: "KOSPI" },
  { symbol: "003670.KS", name: "Posco Future M Co., Ltd.", korean: "포스코퓨처엠", aliases: ["posco future m", "포스코케미칼"], exchange: "KOSPI" },
  { symbol: "017670.KS", name: "SK Telecom Co., Ltd.", korean: "SK텔레콤", aliases: ["sk telecom", "에스케이텔레콤", "sk텔"], exchange: "KOSPI" },
  { symbol: "015760.KS", name: "Korea Electric Power Corporation", korean: "한국전력", aliases: ["kepco", "한전"], exchange: "KOSPI" },
  { symbol: "032830.KS", name: "Samsung Life Insurance Co., Ltd.", korean: "삼성생명", aliases: ["samsung life"], exchange: "KOSPI" },
  { symbol: "316140.KS", name: "Woori Financial Group Inc.", korean: "우리금융지주", aliases: ["woori financial", "우리금융", "우리"], exchange: "KOSPI" },
  { symbol: "030200.KS", name: "KT Corporation", korean: "KT", aliases: ["kt", "케이티"], exchange: "KOSPI" },
  { symbol: "009150.KS", name: "Samsung Electro-Mechanics Co., Ltd.", korean: "삼성전기", aliases: ["samsung electro-mechanics", "samsung electro"], exchange: "KOSPI" },
  { symbol: "034730.KS", name: "SK Inc.", korean: "SK", aliases: ["sk inc"], exchange: "KOSPI" },
  { symbol: "000270.KS", name: "Kia Corporation", korean: "기아", aliases: ["kia", "기아자동차"], exchange: "KOSPI" },
  { symbol: "005935.KS", name: "Samsung Electronics Co., Ltd. (Pref)", korean: "삼성전자우", aliases: ["samsung electronics pref"], exchange: "KOSPI" },
  { symbol: "071050.KS", name: "Korea Investment Holdings Co., Ltd.", korean: "한국금융지주", aliases: ["korea investment holdings", "한국투자금융지주", "한국투자증권", "한국투자"], exchange: "KOSPI" },
  { symbol: "006800.KS", name: "Mirae Asset Securities Co., Ltd.", korean: "미래에셋증권", aliases: ["mirae asset securities", "mirae asset", "미래에셋"], exchange: "KOSPI" },
  { symbol: "016360.KS", name: "Samsung Securities Co., Ltd.", korean: "삼성증권", aliases: ["samsung securities"], exchange: "KOSPI" },
  { symbol: "039490.KS", name: "Kiwoom Securities Co., Ltd.", korean: "키움증권", aliases: ["kiwoom securities", "kiwoom", "키움"], exchange: "KOSPI" },
  { symbol: "247540.KQ", name: "Ecopro BM Co., Ltd.", korean: "에코프로비엠", aliases: ["ecopro bm", "에코프로bm"], exchange: "KOSDAQ" },
  { symbol: "086520.KQ", name: "Ecopro Co., Ltd.", korean: "에코프로", aliases: ["ecopro"], exchange: "KOSDAQ" },
  { symbol: "196170.KQ", name: "Alteogen Inc.", korean: "알테오젠", aliases: ["alteogen"], exchange: "KOSDAQ" },
  { symbol: "263750.KQ", name: "Pearl Abyss Corp.", korean: "펄어비스", aliases: ["pearl abyss"], exchange: "KOSDAQ" },
  { symbol: "041510.KQ", name: "SM Entertainment Co., Ltd.", korean: "에스엠", aliases: ["sm entertainment", "sm", "에스엠엔터"], exchange: "KOSDAQ" },
  { symbol: "035900.KQ", name: "JYP Entertainment Corp.", korean: "JYP Ent.", aliases: ["jyp entertainment", "jyp", "제이와이피"], exchange: "KOSDAQ" },
  { symbol: "293490.KQ", name: "Kakao Games Corp.", korean: "카카오게임즈", aliases: ["kakao games"], exchange: "KOSDAQ" },
  { symbol: "352820.KS", name: "HYBE Co., Ltd.", korean: "하이브", aliases: ["hybe", "빅히트"], exchange: "KOSPI" },
];

/** Look up a Korean stock by its ticker symbol (e.g. "207940.KS"). */
export function lookupKoreanStock(symbol: string): KoreanAlias | null {
  return KOREAN_ALIASES.find((a) => a.symbol === symbol) ?? null;
}

function searchAliases(q: string): SearchResult[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const matches: { score: number; item: KoreanAlias }[] = [];
  for (const item of KOREAN_ALIASES) {
    const haystack: string[] = [item.korean.toLowerCase(), item.name.toLowerCase(), item.symbol.toLowerCase(), ...item.aliases];
    let best = -1;
    for (const h of haystack) {
      if (h === needle) best = Math.max(best, 100);
      else if (h.startsWith(needle)) best = Math.max(best, 60);
      else if (h.includes(needle)) best = Math.max(best, 30);
    }
    if (best > 0) matches.push({ score: best, item });
  }
  matches.sort((a, b) => b.score - a.score);
  return matches.slice(0, 8).map((m) => ({
    symbol: m.item.symbol,
    name: m.item.name,
    exchange: m.item.exchange,
    type: "equity",
    korean: m.item.korean,
  }));
}

interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
  korean?: string;
}

interface QuoteOut {
  ticker: string;
  name: string;
  price: number | null;
  changePct: number | null;
  currency: string | null;
}

function toOut(q: QuoteBatchItem): QuoteOut {
  return {
    ticker: q.symbol,
    name: q.longName ?? q.shortName ?? q.symbol,
    price: q.regularMarketPrice ?? null,
    changePct: q.regularMarketChangePercent ?? null,
    currency: q.currency ?? null,
  };
}

router.get("/movers", async (req, res): Promise<void> => {
  const market = String(req.query.market ?? "kospi").toLowerCase();
  let universe: string[];
  if (market === "kosdaq") universe = KOSDAQ_UNIVERSE;
  else if (market === "us") universe = US_UNIVERSE;
  else universe = KOSPI_UNIVERSE;

  const quotes = await fetchQuotesBatch(universe);
  const withChange = quotes
    .map(toOut)
    .filter((q) => q.price != null && q.changePct != null);

  const sorted = [...withChange].sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0));
  const gainers = sorted.slice(0, 8);
  const losers = sorted.slice(-8).reverse();

  res.json({ market, gainers, losers });
});

router.get("/quotes", async (req, res): Promise<void> => {
  const symbolsRaw = String(req.query.symbols ?? "").trim();
  if (!symbolsRaw) {
    res.json([]);
    return;
  }
  const symbols = symbolsRaw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => TICKER_RE.test(s))
    .slice(0, 50)
    .map((s) => {
      if (/^[0-9]{6}$/.test(s)) return `${s}.KS`;
      return s;
    });

  if (symbols.length === 0) {
    res.json([]);
    return;
  }

  const quotes = await fetchQuotesBatch(symbols);
  res.json(quotes.map(toOut));
});

// Smart symbol search — proxy to Yahoo Finance search so users can type a
// company name (e.g. "삼성", "Samsung", "Apple") instead of a ticker code.
interface YahooSearchQuote {
  symbol?: string;
  shortname?: string;
  longname?: string;
  exchDisp?: string;
  typeDisp?: string;
  quoteType?: string;
}
interface YahooSearchResponse { quotes?: YahooSearchQuote[] }

// Lightweight in-memory TTL cache for /api/search (reduces outbound Yahoo
// traffic and the abuse surface of an unauthenticated proxy).
const searchCache = new Map<string, { at: number; data: { results: SearchResult[] } }>();
const SEARCH_TTL_MS = 30_000;

router.get("/search", async (req, res): Promise<void> => {
  if (!rateLimit(req)) {
    res.status(429).json({ error: "Rate limit exceeded. Try again in a minute." });
    return;
  }
  const q = String(req.query.q ?? "").trim().replace(/\s+/g, " ");
  if (q.length < 1 || q.length > 64) {
    res.json({ results: [] });
    return;
  }
  const cacheKey = q.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < SEARCH_TTL_MS) {
    res.json(cached.data);
    return;
  }
  // Local Korean alias matches first (Yahoo rejects non-Latin queries).
  const localResults = searchAliases(q);
  // Skip Yahoo if the query has no Latin letters (it would fail anyway).
  const hasLatin = /[A-Za-z]/.test(q);
  let yahooResults: SearchResult[] = [];
  if (hasLatin) {
    try {
      const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0&lang=en-US`;
      const r = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; StockAnalyzer/1.0)" },
        signal: AbortSignal.timeout(6000),
      });
      if (r.ok) {
        const json = (await r.json()) as YahooSearchResponse;
        yahooResults = (json.quotes ?? [])
          .filter((q) => q.symbol && (q.quoteType === "EQUITY" || q.quoteType === "ETF"))
          .slice(0, 8)
          .map((q) => ({
            symbol: q.symbol!,
            name: q.longname ?? q.shortname ?? q.symbol!,
            exchange: q.exchDisp ?? "",
            type: q.typeDisp ?? q.quoteType ?? "",
          }));
      }
    } catch {
      // ignore — fall back to local matches only
    }
  }
  // Merge: local first (more relevant for Korean intent), dedupe by symbol.
  const seen = new Set<string>();
  const merged: SearchResult[] = [];
  for (const r of [...localResults, ...yahooResults]) {
    if (seen.has(r.symbol)) continue;
    seen.add(r.symbol);
    merged.push(r);
    if (merged.length >= 10) break;
  }
  const payload = { results: merged };
  searchCache.set(cacheKey, { at: Date.now(), data: payload });
  // Bound cache size to avoid unbounded growth.
  if (searchCache.size > 500) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }
  res.json(payload);
});

// Monthly AI picks — multi-factor quantitative screen across the curated
// universes. Cached for 30 minutes to avoid hammering Yahoo on every page
// load (signals don't change minute-by-minute).
const PICKS_CACHE_TTL_MS = 30 * 60 * 1000;
const picksCache = new Map<string, { at: number; data: MonthlyPick[] }>();
// Single-flight: dedupe concurrent cache misses for the same market so we
// only hit Yahoo once per (cacheKey, expiry window).
const picksInflight = new Map<string, Promise<MonthlyPick[]>>();

router.get("/picks", async (req, res): Promise<void> => {
  if (!rateLimit(req)) {
    res.status(429).json({ error: "Rate limit exceeded. Try again in a minute." });
    return;
  }
  const marketParam = String(req.query.market ?? "all").toLowerCase();
  // Whitelist to prevent arbitrary cache-key proliferation.
  const market = (["all", "kospi", "kosdaq", "us"].includes(marketParam) ? marketParam : "all") as
    | "all" | "kospi" | "kosdaq" | "us";
  const universe =
    market === "kospi" ? KOSPI_UNIVERSE
    : market === "kosdaq" ? KOSDAQ_UNIVERSE
    : market === "us" ? US_UNIVERSE
    : [...KOSPI_UNIVERSE, ...KOSDAQ_UNIVERSE, ...US_UNIVERSE];

  const cached = picksCache.get(market);
  if (cached && Date.now() - cached.at < PICKS_CACHE_TTL_MS) {
    res.json({ market, picks: cached.data, cachedAt: cached.at });
    return;
  }

  try {
    let inflight = picksInflight.get(market);
    if (!inflight) {
      inflight = computeMonthlyPicks(universe.map((symbol) => ({ symbol })), 10)
        .then((picks) => {
          picksCache.set(market, { at: Date.now(), data: picks });
          return picks;
        })
        .finally(() => {
          picksInflight.delete(market);
        });
      picksInflight.set(market, inflight);
    }
    const picks = await inflight;
    res.json({ market, picks, cachedAt: Date.now() });
  } catch {
    res.status(500).json({ market, picks: [], error: "Failed to compute picks" });
  }
});

// One-line AI gloss of recent headlines for a ticker.
router.get("/stock/:ticker/news/summary", async (req, res): Promise<void> => {
  if (!rateLimit(req)) {
    res.status(429).json({ error: "Rate limit exceeded. Try again in a minute." });
    return;
  }
  const ticker = String(req.params.ticker ?? "").trim().toUpperCase();
  if (!ticker || !TICKER_RE.test(ticker)) {
    res.status(400).json({ error: "Invalid ticker" });
    return;
  }
  const lang = req.query.lang === "ko" ? "ko" : "en";

  const resolved = /^[0-9]{6}$/.test(ticker) ? `${ticker}.KS` : ticker;
  const news = await fetchNews(resolved);
  const top = news.slice(0, 5).map((n) => n.title ?? "").filter(Boolean);
  if (top.length === 0) {
    res.json({ summary: null });
    return;
  }

  const headlines = top.map((h, i) => `${i + 1}. ${h}`).join("\n");
  const prompt =
    lang === "ko"
      ? `다음은 ${resolved} 종목의 최근 뉴스 헤드라인입니다. 이 헤드라인들을 종합해서 "지금 이 주식이 왜 움직이고 있는가"를 한국어 한 문장(최대 60자)으로 요약하세요. 추측 금지, 헤드라인에 명시된 사실만 사용. 답변은 그 한 문장만 출력하세요.\n\n${headlines}`
      : `Below are recent news headlines for ${resolved}. Summarize what is moving this stock right now in ONE English sentence (max 25 words). Use only facts stated in the headlines. Output only that single sentence.\n\n${headlines}`;

  try {
    const result = await anthropic.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 200,
      messages: [{ role: "user", content: prompt }],
    });
    const text = result.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim();
    res.json({ summary: text || null });
  } catch {
    res.json({ summary: null });
  }
});

export default router;
