import { useEffect, useState } from "react";
import { TrendingUp, TrendingDown, Loader2 } from "lucide-react";
import { getApiUrl } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";

type Market = "kospi" | "kosdaq" | "us";

interface Quote {
  ticker: string;
  name: string;
  price: number | null;
  changePct: number | null;
  currency: string | null;
}

interface MoversResponse {
  market: string;
  gainers: Quote[];
  losers: Quote[];
}

function formatPrice(p: number | null, ccy: string | null): string {
  if (p == null) return "—";
  const sym = ccy === "KRW" ? "₩" : ccy === "USD" ? "$" : ccy === "JPY" ? "¥" : "";
  if (ccy === "KRW") return `${sym}${Math.round(p).toLocaleString()}`;
  return `${sym}${p.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function ChangeBadge({ pct }: { pct: number | null }) {
  if (pct == null) return <span className="text-muted-foreground text-sm">—</span>;
  const isUp = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-sm font-semibold tabular-nums ${
        isUp ? "text-positive" : "text-negative"
      }`}
    >
      {isUp ? "▲" : "▼"} {Math.abs(pct).toFixed(2)}%
    </span>
  );
}

export function MoversPanel({ onPick }: { onPick: (ticker: string) => void }) {
  const { t } = useI18n();
  const [market, setMarket] = useState<Market>("kospi");
  const [data, setData] = useState<MoversResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(getApiUrl(`/api/movers?market=${market}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((json: MoversResponse | null) => {
        if (cancelled) return;
        setData(json);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [market]);

  const tabs: Array<{ id: Market; label: string }> = [
    { id: "kospi", label: t("movers.kospi") },
    { id: "kosdaq", label: t("movers.kosdaq") },
    { id: "us", label: t("movers.us") },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground mb-1">{t("movers.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("movers.subtitle")}</p>
      </div>

      <div className="inline-flex items-center gap-1 p-1 bg-muted rounded-full">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setMarket(tab.id)}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-colors ${
              market === tab.id
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : data ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <MoverList
            title={t("movers.topGainers")}
            icon={<TrendingUp className="h-4 w-4 text-positive" />}
            items={data.gainers}
            onPick={onPick}
          />
          <MoverList
            title={t("movers.topLosers")}
            icon={<TrendingDown className="h-4 w-4 text-negative" />}
            items={data.losers}
            onPick={onPick}
          />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("movers.error")}</p>
      )}
    </div>
  );
}

function MoverList({
  title,
  icon,
  items,
  onPick,
}: {
  title: string;
  icon: React.ReactNode;
  items: Quote[];
  onPick: (ticker: string) => void;
}) {
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex items-center gap-2">
        {icon}
        <h3 className="text-sm font-bold text-foreground">{title}</h3>
      </div>
      <ul className="divide-y divide-border">
        {items.length === 0 ? (
          <li className="px-4 py-6 text-sm text-muted-foreground text-center">—</li>
        ) : (
          items.slice(0, 8).map((q, i) => (
            <li key={q.ticker}>
              <button
                onClick={() => onPick(q.ticker)}
                className="w-full px-4 py-3 flex items-center gap-3 hover:bg-muted/50 transition-colors text-left"
              >
                <span className="text-xs font-mono text-muted-foreground w-5 tabular-nums">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-foreground truncate">{q.name}</div>
                  <div className="text-xs text-muted-foreground font-mono">{q.ticker}</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold text-foreground tabular-nums">
                    {formatPrice(q.price, q.currency)}
                  </div>
                  <ChangeBadge pct={q.changePct} />
                </div>
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
