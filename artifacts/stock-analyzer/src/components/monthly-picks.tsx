import { useEffect, useState } from "react";
import { Sparkles, TrendingUp, Loader2 } from "lucide-react";
import { getApiUrl } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";

interface PickSignals {
  analystUpsidePct: number | null;
  targetMean: number | null;
  targetHigh: number | null;
  targetLow: number | null;
  numAnalysts: number | null;
  recommendationMean: number | null;
  forwardEpsGrowthPct: number | null;
  forwardPE: number | null;
  momentum50d: number | null;
}

interface MonthlyPick {
  symbol: string;
  name: string;
  market: "KOSPI" | "KOSDAQ" | "US";
  price: number;
  changePct: number | null;
  currency: string;
  score: number;
  signals: PickSignals;
  rationaleEn: string;
  rationaleKo: string;
}

interface MonthlyPicksProps {
  onPick: (ticker: string) => void;
  activeTicker: string | null;
}

const MARKET_TABS: Array<{ key: "all" | "kospi" | "kosdaq" | "us"; labelKey: string }> = [
  { key: "all", labelKey: "picks.tab.all" },
  { key: "kospi", labelKey: "picks.tab.kospi" },
  { key: "us", labelKey: "picks.tab.us" },
];

function fmtPrice(p: number, ccy: string): string {
  if (ccy === "KRW") return `₩${Math.round(p).toLocaleString()}`;
  if (ccy === "USD") return `$${p.toFixed(2)}`;
  return p.toLocaleString();
}

export function MonthlyPicks({ onPick, activeTicker }: MonthlyPicksProps) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<"all" | "kospi" | "kosdaq" | "us">("all");
  const [picks, setPicks] = useState<MonthlyPick[]>([]);
  const [loading, setLoading] = useState(false);
  const [cachedAt, setCachedAt] = useState<number | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    fetch(getApiUrl(`/api/picks?market=${tab}`), { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { picks: MonthlyPick[]; cachedAt: number } | null) => {
        if (ctrl.signal.aborted) return;
        setPicks(j?.picks ?? []);
        setCachedAt(j?.cachedAt ?? null);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setPicks([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [tab]);

  const cachedAgo = cachedAt
    ? Math.max(0, Math.round((Date.now() - cachedAt) / 60000))
    : null;

  return (
    <div className="mt-6">
      <div className="flex items-center gap-1.5 px-1 mb-2">
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        <h3 className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
          {t("picks.title")}
        </h3>
      </div>
      <p className="text-[10px] text-muted-foreground px-1 mb-2 leading-relaxed">
        {t("picks.subtitle")}
      </p>

      <div className="flex gap-1 px-1 mb-2">
        {MARKET_TABS.map((m) => (
          <button
            key={m.key}
            onClick={() => setTab(m.key)}
            className={`text-[10px] font-semibold uppercase px-2 py-1 rounded-md transition-colors ${
              tab === m.key
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/70"
            }`}
          >
            {t(m.labelKey)}
          </button>
        ))}
      </div>

      {loading && picks.length === 0 ? (
        <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          {t("picks.loading")}
        </div>
      ) : picks.length === 0 ? (
        <p className="text-xs text-muted-foreground px-1">{t("picks.empty")}</p>
      ) : (
        <div className="space-y-1">
          {picks.map((p, i) => {
            const isActive = activeTicker === p.symbol;
            const rationale = lang === "ko" ? p.rationaleKo : p.rationaleEn;
            const upDown =
              p.changePct == null
                ? null
                : p.changePct >= 0
                  ? "positive"
                  : "negative";
            return (
              <button
                key={p.symbol}
                onClick={() => onPick(p.symbol)}
                className={`w-full text-left px-2 py-2 rounded-lg transition-colors group ${
                  isActive
                    ? "bg-primary/10 ring-1 ring-primary/30"
                    : "hover:bg-muted"
                }`}
              >
                <div className="flex items-start gap-2">
                  <span className="text-[10px] font-bold text-primary tabular-nums w-4 mt-0.5">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground truncate">
                        {p.name}
                      </span>
                      <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                        {fmtPrice(p.price, p.currency)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {p.symbol}
                      </span>
                      {p.changePct != null && (
                        <span
                          className={`text-[10px] font-mono font-semibold ${
                            upDown === "positive" ? "text-positive" : "text-negative"
                          }`}
                        >
                          {p.changePct >= 0 ? "▲" : "▼"}
                          {Math.abs(p.changePct).toFixed(2)}%
                        </span>
                      )}
                      <span className="text-[9px] uppercase text-muted-foreground/60 tracking-wide ml-auto">
                        {p.market}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1 leading-snug line-clamp-2">
                      {rationale}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-1 px-1 mt-2 text-[9px] text-muted-foreground/70">
        <TrendingUp className="h-2.5 w-2.5" />
        <span>{t("picks.disclaimer")}</span>
        {cachedAgo != null && (
          <span className="ml-auto">
            {t("picks.updated").replace("{n}", String(cachedAgo))}
          </span>
        )}
      </div>
    </div>
  );
}
