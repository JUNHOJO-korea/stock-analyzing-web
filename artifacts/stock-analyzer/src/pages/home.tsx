import { useState, useRef, useEffect } from "react";
import { Loader2, TrendingUp, Clock, BarChart3, Newspaper, LineChart, Target, AlertTriangle, Copy, Check, Languages, Activity, Gauge, Calculator, Star, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useGetStockData,
  useGetStockNews,
  getGetStockDataQueryKey,
  getGetStockNewsQueryKey,
  type Valuation,
  type Scenario,
} from "@workspace/api-client-react";
import { formatCurrency, formatLargeCurrency, formatPercent, formatDate } from "@/lib/format";
import { Markdown } from "@/components/markdown";
import { useI18n } from "@/lib/i18n";
import { SourceBadge, type SourceType } from "@/components/source-badge";
import { InfoTip } from "@/components/info-tip";
import { ForecastChart } from "@/components/forecast-chart";
import { PriceChart } from "@/components/price-chart";
import { MoversPanel } from "@/components/movers-panel";
import { WatchlistSidebar } from "@/components/watchlist-sidebar";
import { SymbolSearch } from "@/components/symbol-search";
import { MonthlyPicks } from "@/components/monthly-picks";
import { useWatchlist } from "@/lib/use-watchlist";
import { getApiUrl } from "@/lib/api-base";

export default function Home() {
  const { t, lang, setLang } = useI18n();
  const [activeTicker, setActiveTicker] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const watchlist = useWatchlist();

  const [analysisText, setAnalysisText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState("");
  const [copied, setCopied] = useState(false);
  const [newsSummary, setNewsSummary] = useState<string | null>(null);
  const [newsSummaryLoading, setNewsSummaryLoading] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const analysisRequestIdRef = useRef(0);

  const { data: stockData, isLoading: isStockLoading, isError: isStockError, error: stockError } = useGetStockData(
    activeTicker ?? "",
    {
      query: {
        queryKey: getGetStockDataQueryKey(activeTicker ?? ""),
        enabled: !!activeTicker,
      },
    }
  );

  const { data: newsData, isLoading: isNewsLoading } = useGetStockNews(
    activeTicker ?? "",
    {
      query: {
        queryKey: getGetStockNewsQueryKey(activeTicker ?? ""),
        enabled: !!activeTicker,
      },
    }
  );

  const analyzeTicker = (ticker: string) => {
    setActiveTicker(ticker);
    if (!history.includes(ticker)) {
      setHistory(prev => [ticker, ...prev.slice(0, 9)]);
    }
    startStreamingAnalysis(ticker);
  };

  const startStreamingAnalysis = async (ticker: string) => {
    if (abortControllerRef.current) abortControllerRef.current.abort();
    const myId = ++analysisRequestIdRef.current;
    const isLatest = () => analysisRequestIdRef.current === myId;

    setAnalysisText("");
    setIsStreaming(true);
    setAnalysisLoading(true);
    setLoadingPhase(t("loading.financials"));
    abortControllerRef.current = new AbortController();

    try {
      setLoadingPhase(t("loading.news"));
      const res = await fetch(getApiUrl(`/api/stock/${encodeURIComponent(ticker)}/analyze?lang=${encodeURIComponent(lang)}`), {
        method: "POST",
        signal: abortControllerRef.current.signal,
      });
      if (!res.ok) throw new Error("Failed to start analysis");

      if (!isLatest()) return;
      setLoadingPhase(t("loading.analysis"));
      setAnalysisLoading(false);

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!isLatest()) return;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const json = JSON.parse(line.slice(6));
              if (json.content && isLatest()) setAnalysisText(prev => prev + json.content);
              if (json.done && isLatest()) {
                setIsStreaming(false);
                setLoadingPhase("");
              }
            } catch {
              // skip incomplete chunks
            }
          }
        }
      }
    } catch (err: unknown) {
      if (!isLatest()) return;
      if (err instanceof Error && err.name !== "AbortError") {
        setAnalysisText("Failed to generate analysis. Please try again.");
      }
      setIsStreaming(false);
      setAnalysisLoading(false);
      setLoadingPhase("");
    }
  };

  const handleCopyAnalysis = async () => {
    if (!analysisText) return;
    try {
      await navigator.clipboard.writeText(analysisText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, []);

  // Fetch one-line AI news summary whenever ticker / lang changes
  useEffect(() => {
    if (!activeTicker) {
      setNewsSummary(null);
      return;
    }
    let cancelled = false;
    setNewsSummary(null);
    setNewsSummaryLoading(true);
    fetch(getApiUrl(`/api/stock/${encodeURIComponent(activeTicker)}/news/summary?lang=${encodeURIComponent(lang)}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { summary: string | null } | null) => {
        if (cancelled) return;
        setNewsSummary(j?.summary ?? null);
        setNewsSummaryLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setNewsSummaryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTicker, lang]);

  // ─── Verdict parsing ──────────────────────────────────────────────────────────
  let verdict: { type: string; conviction: string; priceTarget: string } | null = null;
  if (!isStreaming && analysisText) {
    const ratingMatch = analysisText.match(/\*{0,2}Rating[:\s*]+\[?\s*(BUY|SELL|HOLD|ADD)\s*\]?\*{0,2}/i);
    const convictionMatch = analysisText.match(/\*{0,2}Conviction[:\s*]+\[?\s*(High|Medium|Low)\s*\]?\*{0,2}/i);
    const targetMatch = analysisText.match(/Price Target[^*\n]*?[:\s]+(\$[\d,.]+\s*[–\-]\s*\$[\d,.]+)/i)
      ?? analysisText.match(/Price Target[^*\n]*?[:\s]+(\$[\d,.]+)/i);
    if (ratingMatch) {
      verdict = {
        type: ratingMatch[1].toUpperCase(),
        conviction: convictionMatch ? convictionMatch[1].toUpperCase() : "MEDIUM",
        priceTarget: targetMatch ? targetMatch[1] : "—",
      };
    }
  }

  const errorMessage = stockError instanceof Error ? stockError.message : t("error.body");
  const isLoading = isStockLoading || isNewsLoading || analysisLoading;
  const ccy = stockData?.currency ?? "USD";
  const v = stockData?.valuation;

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden font-sans">
      {/* Sidebar */}
      <div className="w-72 border-r border-border bg-sidebar flex-col hidden md:flex">
        <div className="p-5 border-b border-border">
          <div className="flex items-center gap-2 font-bold text-primary tracking-tight">
            <Activity className="h-5 w-5" />
            <span className="text-base">{t("app.title")}</span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">{t("app.tagline")}</p>
        </div>
        <ScrollArea className="flex-1 p-4">
          <WatchlistSidebar
            list={watchlist.list}
            onPick={analyzeTicker}
            onRemove={watchlist.remove}
            activeTicker={activeTicker}
          />
          <div className="mt-6">
            <h3 className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2 px-1">{t("history.title")}</h3>
            {history.length === 0 ? (
              <p className="text-xs text-muted-foreground px-1">{t("history.empty")}</p>
            ) : (
              <div className="space-y-0.5">
                {history.slice(0, 10).map(tk => (
                  <button
                    key={tk}
                    onClick={() => analyzeTicker(tk)}
                    className={`w-full text-left px-2 py-1.5 rounded-lg text-xs font-mono font-semibold transition-colors ${
                      activeTicker === tk
                        ? "bg-primary/10 text-primary"
                        : "hover:bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tk}
                  </button>
                ))}
              </div>
            )}
          </div>
          <MonthlyPicks onPick={analyzeTicker} activeTicker={activeTicker} />
        </ScrollArea>
        <div className="p-3 border-t border-border">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setLang(lang === "en" ? "ko" : "en")}
            className="w-full justify-start text-xs gap-2 h-8"
          >
            <Languages className="h-3.5 w-3.5" />
            {t("lang.toggle")}
          </Button>
        </div>
      </div>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b border-border bg-card flex items-center px-6 gap-4">
          <SymbolSearch onPick={analyzeTicker} isLoading={isLoading} />
          <div className="md:hidden">
            <Button variant="ghost" size="sm" onClick={() => setLang(lang === "en" ? "ko" : "en")} className="h-8">
              <Languages className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <ScrollArea className="flex-1 bg-background">
          <div className="p-6 max-w-[1700px] mx-auto">
            {!activeTicker ? (
              <MoversPanel onPick={analyzeTicker} />
            ) : isStockError ? (
              <div className="bg-destructive/10 border border-destructive/20 text-destructive p-4 rounded-md flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 mt-0.5" />
                <div>
                  <h4 className="font-semibold">{t("error.heading")} {activeTicker}</h4>
                  <p className="text-sm mt-1">{errorMessage}</p>
                </div>
              </div>
            ) : isLoading && !stockData ? (
              <LoadingSkeleton phase={loadingPhase || t("loading.starting")} />
            ) : stockData ? (
              <div className="space-y-5 pb-12">
                {/* Header row */}
                <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-3">
                  <div>
                    <div className="flex items-center gap-3 mb-1">
                      <h1 className="text-3xl font-bold tracking-tight text-foreground font-mono">{stockData.ticker}</h1>
                      <button
                        onClick={() => watchlist.toggle(stockData.ticker)}
                        title={watchlist.has(stockData.ticker) ? t("watchlist.added") : t("watchlist.add")}
                        className="p-1.5 rounded-full hover:bg-muted transition-colors"
                      >
                        <Star
                          className={`h-5 w-5 transition-colors ${
                            watchlist.has(stockData.ticker)
                              ? "fill-primary text-primary"
                              : "text-muted-foreground"
                          }`}
                        />
                      </button>
                      <Badge variant="outline" className="bg-muted/50 border-border text-[10px] uppercase tracking-wider font-mono">
                        {stockData.sector || "—"}
                      </Badge>
                      {stockData.industry && (
                        <span className="text-xs text-muted-foreground hidden md:inline">{stockData.industry}</span>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">{stockData.name}</p>
                  </div>
                  <div className="text-left md:text-right text-xs text-muted-foreground font-mono">
                    Market Cap <span className="text-foreground font-semibold">{formatLargeCurrency(stockData.marketCap, ccy)}</span>
                  </div>
                </div>

                {/* Interactive price chart with selectable time ranges */}
                <Card className="bg-card border-border">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-mono">
                      <Activity className="h-3.5 w-3.5" />
                      {t("section.priceExplorer")}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <PriceChart ticker={activeTicker} ccy={ccy} />
                  </CardContent>
                </Card>

                {/* Price chart with 6-month forecast */}
                <Card className="bg-card border-border">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-mono">
                      <LineChart className="h-3.5 w-3.5" />
                      {t("section.priceChart")}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ForecastChart
                      history={stockData.priceHistory ?? []}
                      forecast={stockData.forecast ?? null}
                      ccy={ccy}
                    />
                  </CardContent>
                </Card>

                {/* Hero metrics strip */}
                <HeroStrip
                  price={stockData.price}
                  ccy={ccy}
                  fairValue={v?.baseFairValue ?? null}
                  upsidePct={v?.baseUpsidePct ?? null}
                  impliedGrowth={v?.impliedGrowthRate ?? null}
                  wacc={v?.assumptions.wacc ?? null}
                  riskScore={v?.riskScore ?? null}
                />

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left column: data + valuation */}
                  <div className="lg:col-span-7 xl:col-span-8 space-y-5">

                    {/* Valuation engine */}
                    <Card className="bg-card border-border">
                      <CardHeader className="pb-3">
                        <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-mono">
                          <Calculator className="h-3.5 w-3.5" />
                          {t("section.valuation")}
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {v && v.scenarios.length > 0 ? (
                          <ScenarioGrid scenarios={v.scenarios} ccy={ccy} />
                        ) : (
                          <p className="text-xs text-muted-foreground italic font-mono">{t("scenario.empty")}</p>
                        )}
                      </CardContent>
                    </Card>

                    {/* Key metrics */}
                    <Card className="bg-card border-border">
                      <CardHeader className="pb-3">
                        <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-mono">
                          <LineChart className="h-3.5 w-3.5" />
                          {t("section.keyMetrics")}
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-6 gap-y-5">
                          <Metric label={t("metric.peRatio")} tip="tooltip.pe" value={stockData.peRatio?.toFixed(2)} src="actual" />
                          <Metric label={t("metric.forwardPE")} tip="tooltip.forwardPE" value={stockData.forwardPE?.toFixed(2)} src="estimated" />
                          <Metric label={t("metric.peg")} tip="tooltip.peg" value={stockData.pegRatio?.toFixed(2)} src="calculated" />
                          <Metric label={t("metric.beta")} tip="tooltip.beta" value={stockData.beta?.toFixed(2)} src="actual" />
                          <Metric
                            label={t("metric.revGrowth")}
                            value={formatPercent(stockData.revenueGrowthYoY)}
                            src="actual"
                            valueClass={stockData.revenueGrowthYoY != null && stockData.revenueGrowthYoY > 0 ? "text-positive" : "text-negative"}
                          />
                          <Metric label={t("metric.eps")} value={stockData.eps != null ? `$${stockData.eps.toFixed(2)}` : undefined} src="actual" />
                          <Metric label={t("metric.grossMargin")} value={formatPercent(stockData.grossMargin)} src="actual" />
                          <Metric label={t("metric.opMargin")} tip="tooltip.opMargin" value={formatPercent(stockData.operatingMargin)} src="actual" />
                          <Metric label={t("metric.fcf")} tip="tooltip.fcf" value={formatLargeCurrency(stockData.freeCashFlow, ccy)} src="actual" />
                          <Metric label={t("metric.de")} value={stockData.debtToEquity?.toFixed(2)} src="actual" />
                          <Metric label={t("metric.divYield")} value={formatPercent(stockData.dividendYield)} src="actual" />
                          <Metric label={t("metric.52wHigh")} value={stockData.week52High != null ? `$${stockData.week52High.toFixed(2)}` : undefined} src="actual" />
                        </div>
                      </CardContent>
                    </Card>

                    {/* Assumptions + Data quality */}
                    {v && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <AssumptionsCard valuation={v} ccy={ccy} />
                        <DataQualityCard dataQuality={v.dataQuality} />
                      </div>
                    )}

                    {/* Earnings + Peers */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <Card className="bg-card border-border">
                        <CardHeader className="pb-2">
                          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-mono">
                            <Clock className="h-3.5 w-3.5" />
                            {t("section.earnings")}
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="p-0">
                          <Table>
                            <TableHeader className="bg-muted/30">
                              <TableRow className="border-border hover:bg-transparent">
                                <TableHead className="text-[10px] font-mono uppercase">{t("table.date")}</TableHead>
                                <TableHead className="text-[10px] font-mono uppercase text-right">{t("table.estimate")}</TableHead>
                                <TableHead className="text-[10px] font-mono uppercase text-right">{t("table.actual")}</TableHead>
                                <TableHead className="text-[10px] font-mono uppercase text-right">{t("table.surprise")}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {stockData.recentEarnings.slice(0, 4).map((e, i) => (
                                <TableRow key={i} className="border-border hover:bg-muted/20">
                                  <TableCell className="font-mono text-xs">{formatDate(e.date)}</TableCell>
                                  <TableCell className="text-right font-mono text-xs">{e.estimate?.toFixed(2) ?? "—"}</TableCell>
                                  <TableCell className="text-right font-mono text-xs">{e.actual?.toFixed(2) ?? "—"}</TableCell>
                                  <TableCell className={`text-right font-mono text-xs font-semibold ${e.surprise != null && e.surprise > 0 ? "text-positive" : "text-negative"}`}>
                                    {e.surprise != null ? `${e.surprise > 0 ? "+" : ""}${e.surprise.toFixed(1)}%` : "—"}
                                  </TableCell>
                                </TableRow>
                              ))}
                              {stockData.recentEarnings.length === 0 && (
                                <TableRow><TableCell colSpan={4} className="text-xs text-muted-foreground italic text-center py-6">—</TableCell></TableRow>
                              )}
                            </TableBody>
                          </Table>
                        </CardContent>
                      </Card>

                      <Card className="bg-card border-border">
                        <CardHeader className="pb-2">
                          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-mono">
                            <TrendingUp className="h-3.5 w-3.5" />
                            {t("section.peers")}
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="p-0">
                          {stockData.competitors.length === 0 ? (
                            <p className="text-xs text-muted-foreground italic px-4 py-3">—</p>
                          ) : (
                            <Table>
                              <TableHeader className="bg-muted/30">
                                <TableRow className="border-border hover:bg-transparent">
                                  <TableHead className="text-[10px] font-mono uppercase">{t("table.ticker")}</TableHead>
                                  <TableHead className="text-[10px] font-mono uppercase">{t("table.name")}</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {stockData.competitors.slice(0, 5).map((c, i) => (
                                  <TableRow key={i} className="border-border hover:bg-muted/20 cursor-pointer" onClick={() => analyzeTicker(c.ticker)}>
                                    <TableCell className="font-mono text-xs font-semibold text-primary hover:underline">{c.ticker}</TableCell>
                                    <TableCell className="text-xs max-w-[160px] truncate">{c.name}</TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          )}
                        </CardContent>
                      </Card>
                    </div>

                    {/* News */}
                    <Card className="bg-card border-border">
                      <CardHeader className="pb-3">
                        <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-mono">
                          <Newspaper className="h-3.5 w-3.5" />
                          {t("section.news")}
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {(newsSummary || newsSummaryLoading) && (
                          <div className="mb-4 p-3 rounded-lg bg-primary/5 border border-primary/20 flex items-start gap-2">
                            <Sparkles className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[10px] font-bold text-primary uppercase tracking-wider mb-1">{t("news.summary")}</div>
                              {newsSummaryLoading && !newsSummary ? (
                                <div className="text-xs text-muted-foreground italic">{t("news.summaryLoading")}</div>
                              ) : (
                                <div className="text-sm text-foreground leading-relaxed">{newsSummary}</div>
                              )}
                            </div>
                          </div>
                        )}
                        <div className="space-y-3">
                          {isNewsLoading ? (
                            <div className="animate-pulse space-y-3">
                              {[1, 2, 3].map(i => <div key={i} className="h-12 bg-muted/50 rounded-sm w-full" />)}
                            </div>
                          ) : newsData && newsData.length > 0 ? (
                            newsData.map((news, i) => (
                              <div key={i}>
                                {i > 0 && <Separator className="mb-3 bg-border" />}
                                <a href={news.link ?? "#"} target="_blank" rel="noreferrer" className="block hover:bg-muted/10 p-1 -mx-1 rounded-sm transition-colors group">
                                  <h4 className="text-sm font-medium text-foreground group-hover:text-primary transition-colors leading-snug">{news.title}</h4>
                                  <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground font-mono">
                                    <span>{news.publisher}</span>
                                    <span>·</span>
                                    <span>{formatDate(news.publishedAt)}</span>
                                  </div>
                                </a>
                              </div>
                            ))
                          ) : (
                            <p className="text-xs text-muted-foreground italic">—</p>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Right: Research note */}
                  <div className="lg:col-span-5 xl:col-span-4 flex flex-col h-[calc(100vh-9rem)] sticky top-5">
                    {verdict && (
                      <Card className={`mb-4 border ${
                        verdict.type === "BUY" || verdict.type === "ADD" ? "border-positive/50 bg-positive/10" :
                        verdict.type === "SELL" ? "border-negative/50 bg-negative/10" :
                        "border-primary/50 bg-primary/10"
                      }`}>
                        <CardContent className="p-4 flex items-center justify-between">
                          <div>
                            <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 font-mono font-semibold">{t("verdict.title")}</div>
                            <div className={`text-2xl font-black tracking-tight font-mono ${
                              verdict.type === "BUY" || verdict.type === "ADD" ? "text-positive" :
                              verdict.type === "SELL" ? "text-negative" : "text-primary"
                            }`}>
                              {verdict.type}
                            </div>
                            <div className="text-[10px] text-muted-foreground font-mono mt-0.5">{verdict.conviction} conviction</div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 font-mono font-semibold">{t("verdict.priceTarget")}</div>
                            <div className="text-base font-mono font-bold text-foreground">{verdict.priceTarget}</div>
                          </div>
                        </CardContent>
                      </Card>
                    )}

                    <Card className="flex-1 bg-card border-border flex flex-col overflow-hidden">
                      <CardHeader className="pb-3 border-b border-border/50 bg-card z-10">
                        <CardTitle className="text-xs font-semibold uppercase tracking-wider flex items-center justify-between font-mono">
                          <span className="flex items-center gap-2 text-primary">
                            <Target className="h-3.5 w-3.5" />
                            {t("section.research")}
                          </span>
                          <div className="flex items-center gap-2">
                            {isStreaming && (
                              <span className="flex items-center gap-1.5 text-[10px] text-primary font-mono lowercase">
                                <span className="relative flex h-1.5 w-1.5">
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-primary"></span>
                                </span>
                                {t("common.synthesizing")}
                              </span>
                            )}
                            {analysisText && !isStreaming && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={handleCopyAnalysis}
                                className="h-6 px-2 text-muted-foreground hover:text-foreground text-[10px] font-mono"
                                title={t("common.copy")}
                              >
                                {copied ? <><Check className="h-3 w-3 text-positive mr-1" /> {t("common.copied")}</> : <><Copy className="h-3 w-3 mr-1" /> {t("common.copy")}</>}
                              </Button>
                            )}
                          </div>
                        </CardTitle>
                      </CardHeader>
                      <ScrollArea className="flex-1 p-5">
                        {analysisText ? (
                          <div className="prose-sm dark:prose-invert max-w-none prose-headings:font-mono prose-headings:tracking-tight prose-h2:text-base prose-h2:text-primary prose-h2:font-semibold prose-h2:mt-6 prose-h2:mb-3 prose-h2:uppercase prose-h2:text-xs prose-h2:tracking-wider prose-p:text-sm prose-p:leading-relaxed prose-table:text-xs prose-th:font-mono prose-th:uppercase prose-th:text-[10px] prose-li:text-sm prose-li:leading-relaxed prose-strong:text-foreground">
                            <Markdown content={analysisText} />
                            {isStreaming && <span className="inline-block w-1.5 h-3.5 bg-primary animate-pulse ml-1 align-middle"></span>}
                          </div>
                        ) : (
                          <div className="h-full flex flex-col items-center justify-center text-muted-foreground space-y-3 pt-12">
                            <Loader2 className="h-7 w-7 animate-spin text-primary/50" />
                            <p className="text-xs font-mono text-center text-primary/80">
                              {loadingPhase || t("loading.starting")}
                            </p>
                          </div>
                        )}
                      </ScrollArea>
                    </Card>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}

// ─── Sub-components ─────────────────────────────────────────────────────────────

function WelcomePanel() {
  const { t } = useI18n();
  return (
    <div className="h-[calc(100vh-12rem)] flex flex-col items-center justify-center text-center text-muted-foreground">
      <Activity className="h-14 w-14 mb-4 text-primary/30" />
      <h2 className="text-xl font-bold text-foreground mb-2 font-mono tracking-tight">{t("welcome.heading")}</h2>
      <p className="max-w-lg text-sm leading-relaxed">{t("welcome.body")}</p>
    </div>
  );
}

function LoadingSkeleton({ phase }: { phase: string }) {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-20 bg-muted/40 rounded-md w-full"></div>
      <div className="h-32 bg-muted/40 rounded-md w-full"></div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <div className="h-40 bg-muted/40 rounded-md w-full"></div>
          <div className="h-40 bg-muted/40 rounded-md w-full"></div>
        </div>
        <div className="h-96 bg-muted/40 rounded-md w-full"></div>
      </div>
      <p className="text-xs text-center font-mono text-primary/70">{phase}</p>
    </div>
  );
}

function HeroStrip({
  price, ccy, fairValue, upsidePct, impliedGrowth, wacc, riskScore,
}: {
  price: number | null | undefined;
  ccy: string;
  fairValue: number | null;
  upsidePct: number | null;
  impliedGrowth: number | null;
  wacc: number | null;
  riskScore: number | null;
}) {
  const { t } = useI18n();
  const upsideColor = upsidePct == null ? "text-foreground" : upsidePct >= 0 ? "text-positive" : "text-negative";
  const riskColor = riskScore == null ? "text-foreground" : riskScore >= 65 ? "text-negative" : riskScore >= 40 ? "text-amber-400" : "text-positive";
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-px bg-border rounded-md overflow-hidden border border-border">
      <HeroCell label={t("hero.price")} value={price != null ? formatCurrency(price, ccy) : "—"} src="actual" />
      <HeroCell label={t("hero.fairValue")} tip="tooltip.fairValue" value={fairValue != null ? formatCurrency(fairValue, ccy) : "—"} src="calculated" />
      <HeroCell
        label={t("hero.upside")} tip="tooltip.upside"
        value={upsidePct != null ? `${upsidePct >= 0 ? "+" : ""}${(upsidePct * 100).toFixed(1)}%` : "—"}
        valueClass={upsideColor}
        src="calculated"
      />
      <HeroCell
        label={t("hero.impliedGrowth")} tip="tooltip.impliedGrowth"
        value={impliedGrowth != null ? `${(impliedGrowth * 100).toFixed(1)}%` : "—"}
        src="calculated"
      />
      <HeroCell label={t("hero.wacc")} tip="tooltip.wacc" value={wacc != null ? `${(wacc * 100).toFixed(2)}%` : "—"} src="calculated" />
      <HeroCell
        label={t("hero.risk")} tip="tooltip.risk"
        value={riskScore != null ? `${riskScore.toFixed(0)} / 100` : "—"}
        valueClass={riskColor}
        icon={<Gauge className="h-3 w-3" />}
        src="calculated"
      />
    </div>
  );
}

function HeroCell({
  label, value, valueClass = "text-foreground", tip, src, icon,
}: {
  label: string;
  value: string;
  valueClass?: string;
  tip?: string;
  src: SourceType;
  icon?: React.ReactNode;
}) {
  return (
    <div className="bg-card p-3 flex flex-col gap-1.5 min-w-0">
      <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-muted-foreground font-semibold">
        {icon}
        <span className="truncate">{label}</span>
        {tip && <InfoTip tipKey={tip} />}
      </div>
      <div className={`font-mono text-lg md:text-xl font-bold tracking-tight ${valueClass} truncate`}>{value}</div>
      <div><SourceBadge source={src} /></div>
    </div>
  );
}

function ScenarioGrid({ scenarios, ccy }: { scenarios: Scenario[]; ccy: string }) {
  const { t } = useI18n();
  const order: Array<"bear" | "base" | "bull"> = ["bear", "base", "bull"];
  const sorted = order.map((n) => scenarios.find((s) => s.name === n)).filter((s): s is NonNullable<typeof s> => !!s);
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {sorted.map((sc) => {
        const isBase = sc.name === "base";
        const upColor = sc.upsidePct == null ? "text-foreground" : sc.upsidePct >= 0 ? "text-positive" : "text-negative";
        return (
          <div
            key={sc.name}
            className={`p-3 rounded-sm border ${
              sc.name === "bull" ? "border-positive/30 bg-positive/5" :
              sc.name === "bear" ? "border-negative/30 bg-negative/5" :
              "border-primary/40 bg-primary/5"
            } ${isBase ? "ring-1 ring-primary/30" : ""}`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className={`text-[10px] font-mono uppercase tracking-wider font-bold ${
                sc.name === "bull" ? "text-positive" : sc.name === "bear" ? "text-negative" : "text-primary"
              }`}>{t(`scenario.${sc.name}`)}</span>
              <SourceBadge source="calculated" />
            </div>
            <div className="font-mono text-xl font-bold text-foreground">
              {sc.fairValuePerShare != null ? formatCurrency(sc.fairValuePerShare, ccy) : "—"}
            </div>
            <div className={`font-mono text-xs font-semibold ${upColor} mt-0.5`}>
              {sc.upsidePct != null ? `${sc.upsidePct >= 0 ? "+" : ""}${(sc.upsidePct * 100).toFixed(1)}% ${t("scenario.upside")}` : "—"}
            </div>
            <Separator className="my-2 bg-border/50" />
            <div className="space-y-1 text-[10px] font-mono text-muted-foreground">
              <Row label={t("scenario.growth")} value={`${(sc.growthRate * 100).toFixed(1)}%`} />
              <Row label={t("scenario.terminal")} value={`${(sc.terminalGrowth * 100).toFixed(2)}%`} />
              <Row label={t("scenario.wacc")} value={`${(sc.wacc * 100).toFixed(2)}%`} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2"><span>{label}</span><span className="text-foreground font-semibold">{value}</span></div>
  );
}

function AssumptionsCard({
  valuation, ccy,
}: {
  valuation: Valuation;
  ccy: string;
}) {
  const { t } = useI18n();
  const a = valuation.assumptions;
  const rows: Array<{ label: string; value: string; src: SourceType }> = [
    { label: t("assumptions.fcfBase"), value: a.baseFCF != null ? formatLargeCurrency(a.baseFCF, ccy) : "—", src: "actual" },
    { label: t("assumptions.growthBase"), value: `${(a.baseGrowthRate * 100).toFixed(1)}%`, src: "calculated" },
    { label: t("assumptions.forecastYears"), value: `${a.forecastYears}y`, src: "user" },
    { label: t("assumptions.terminalGrowth"), value: `${(a.terminalGrowth * 100).toFixed(2)}%`, src: "user" },
    { label: t("hero.wacc"), value: `${(a.wacc * 100).toFixed(2)}%`, src: "calculated" },
    { label: t("assumptions.riskFree"), value: `${(a.riskFreeRate * 100).toFixed(2)}%`, src: "user" },
    { label: t("assumptions.erp"), value: `${(a.equityRiskPremium * 100).toFixed(2)}%`, src: "user" },
    { label: t("metric.beta"), value: a.beta.toFixed(2), src: a.beta === 1.1 ? "estimated" : "actual" },
    { label: t("assumptions.taxRate"), value: `${(a.taxRate * 100).toFixed(0)}%`, src: "user" },
    { label: t("assumptions.netDebt"), value: a.netDebt != null ? formatLargeCurrency(a.netDebt, ccy) : "—", src: "calculated" },
  ];
  return (
    <Card className="bg-card border-border">
      <CardHeader className="pb-2">
        <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-mono">
          <Target className="h-3.5 w-3.5" />
          {t("section.assumptions")}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader className="bg-muted/30">
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="text-[10px] font-mono uppercase">{t("assumptions.field")}</TableHead>
              <TableHead className="text-[10px] font-mono uppercase text-right">{t("assumptions.value")}</TableHead>
              <TableHead className="text-[10px] font-mono uppercase text-right">{t("assumptions.source")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={i} className="border-border hover:bg-muted/20">
                <TableCell className="text-xs">{r.label}</TableCell>
                <TableCell className="text-right font-mono text-xs font-semibold">{r.value}</TableCell>
                <TableCell className="text-right"><SourceBadge source={r.src} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function DataQualityCard({ dataQuality }: { dataQuality: Array<{ field: string; ok: boolean; note: string | null }> }) {
  const { t } = useI18n();
  return (
    <Card className="bg-card border-border">
      <CardHeader className="pb-2">
        <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2 font-mono">
          <BarChart3 className="h-3.5 w-3.5" />
          {t("section.dataQuality")}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader className="bg-muted/30">
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="text-[10px] font-mono uppercase">{t("dataQuality.field")}</TableHead>
              <TableHead className="text-[10px] font-mono uppercase text-center">{t("dataQuality.status")}</TableHead>
              <TableHead className="text-[10px] font-mono uppercase">{t("dataQuality.note")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {dataQuality.map((d, i) => (
              <TableRow key={i} className="border-border hover:bg-muted/20">
                <TableCell className="text-xs font-mono">{d.field}</TableCell>
                <TableCell className="text-center text-xs">
                  {d.ok ? <span className="text-positive">●</span> : <span className="text-amber-400">●</span>}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{d.note ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Metric({
  label, value, valueClass = "text-foreground", tip, src,
}: {
  label: string;
  value: string | undefined | null;
  valueClass?: string;
  tip?: string;
  src: SourceType;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="text-[10px] text-muted-foreground font-mono uppercase tracking-wider font-semibold flex items-center gap-1">
        <span>{label}</span>
        {tip && <InfoTip tipKey={tip} />}
      </div>
      <p className={`font-mono text-sm font-bold ${valueClass}`}>{value != null ? value : "—"}</p>
      <SourceBadge source={src} />
    </div>
  );
}
