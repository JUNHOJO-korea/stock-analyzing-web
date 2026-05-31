import { useEffect, useState } from "react";
import { Star, X } from "lucide-react";
import { getApiUrl } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";

interface Quote {
  ticker: string;
  name: string;
  price: number | null;
  changePct: number | null;
  currency: string | null;
}

function formatPrice(p: number | null, ccy: string | null): string {
  if (p == null) return "—";
  const sym = ccy === "KRW" ? "₩" : ccy === "USD" ? "$" : ccy === "JPY" ? "¥" : "";
  if (ccy === "KRW") return `${sym}${Math.round(p).toLocaleString()}`;
  return `${sym}${p.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function WatchlistSidebar({
  list,
  onPick,
  onRemove,
  activeTicker,
}: {
  list: string[];
  onPick: (ticker: string) => void;
  onRemove: (ticker: string) => void;
  activeTicker: string | null;
}) {
  const { t } = useI18n();
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});

  useEffect(() => {
    if (list.length === 0) {
      setQuotes({});
      return;
    }
    let cancelled = false;
    const load = () => {
      fetch(getApiUrl(`/api/quotes?symbols=${encodeURIComponent(list.join(","))}`))
        .then((r) => (r.ok ? r.json() : null))
        .then((data: Quote[] | null) => {
          if (cancelled || !data) return;
          const map: Record<string, Quote> = {};
          for (const q of data) map[q.ticker] = q;
          setQuotes(map);
        })
        .catch(() => {});
    };
    load();
    const id = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [list]);

  return (
    <div>
      <div className="flex items-center gap-1.5 mb-3 px-1">
        <Star className="h-3.5 w-3.5 text-primary fill-primary" />
        <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">{t("watchlist.title")}</h3>
      </div>
      {list.length === 0 ? (
        <p className="text-xs text-muted-foreground px-1 leading-relaxed">{t("watchlist.empty")}</p>
      ) : (
        <ul className="space-y-1">
          {list.map((tk) => {
            const q = quotes[tk];
            const isActive = activeTicker === tk;
            const pct = q?.changePct ?? null;
            const isUp = pct != null && pct >= 0;
            return (
              <li key={tk} className={`group rounded-lg ${isActive ? "bg-primary/10" : "hover:bg-muted"}`}>
                <div className="flex items-center px-2 py-1.5 gap-2">
                  <button
                    onClick={() => onPick(tk)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <div className={`text-xs font-bold truncate ${isActive ? "text-primary" : "text-foreground"}`}>
                      {q?.name ?? tk}
                    </div>
                    <div className="flex items-center justify-between mt-0.5 gap-2">
                      <span className="text-[10px] font-mono text-muted-foreground">{tk}</span>
                      {q ? (
                        <span className="text-[11px] font-mono tabular-nums flex items-center gap-1">
                          <span className="text-foreground">{formatPrice(q.price, q.currency)}</span>
                          {pct != null && (
                            <span className={isUp ? "text-positive" : "text-negative"}>
                              {isUp ? "+" : ""}
                              {pct.toFixed(2)}%
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">…</span>
                      )}
                    </div>
                  </button>
                  <button
                    onClick={() => onRemove(tk)}
                    className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground transition-opacity"
                    title={t("watchlist.remove")}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
