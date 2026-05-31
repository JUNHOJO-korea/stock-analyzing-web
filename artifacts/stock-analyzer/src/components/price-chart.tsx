import { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Loader2 } from "lucide-react";
import { useGetStockChart, getGetStockChartQueryKey } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

type Range = "1D" | "1W" | "1M" | "6M" | "1Y" | "5Y";

const RANGES: Range[] = ["1D", "1W", "1M", "6M", "1Y", "5Y"];

interface PriceChartProps {
  ticker: string;
  /** Fallback currency while the series loads. */
  ccy: string;
}

interface Row {
  t: number;
  close: number;
}

export function PriceChart({ ticker, ccy }: PriceChartProps) {
  const { t, lang } = useI18n();
  const [range, setRange] = useState<Range>("6M");

  const { data, isLoading, isError } = useGetStockChart(ticker, range, {
    query: {
      queryKey: getGetStockChartQueryKey(ticker, range),
      enabled: !!ticker,
      staleTime: 60_000,
      retry: 1,
    },
  });

  const rows = useMemo<Row[]>(() => {
    if (!data?.points) return [];
    return data.points
      .map((p) => ({ t: p.t * 1000, close: p.close }))
      .sort((a, b) => a.t - b.t);
  }, [data]);

  const intraday = data?.intraday ?? false;
  const seriesCcy = data?.currency ?? ccy;
  const tz = data?.timezone ?? undefined;

  // Color the fill/stroke green when the period closed up, red when down
  // (Korean convention: red = up, blue/red here uses theme positive/negative).
  const periodUp = rows.length >= 2 ? rows[rows.length - 1].close >= rows[0].close : true;
  const accent = periodUp ? "hsl(var(--positive))" : "hsl(var(--negative))";

  const fmtTickX = (ts: number) => {
    const d = new Date(ts);
    if (intraday) {
      return d.toLocaleTimeString(lang === "ko" ? "ko-KR" : "en-US", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: tz,
      });
    }
    if (range === "5Y" || range === "1Y") {
      return d.toLocaleDateString(lang === "ko" ? "ko-KR" : "en-US", {
        month: "short",
        year: "2-digit",
      });
    }
    return d.toLocaleDateString(lang === "ko" ? "ko-KR" : "en-US", {
      month: "short",
      day: "numeric",
    });
  };

  const fmtTickY = (v: number) => {
    if (Math.abs(v) >= 10000) return v.toLocaleString();
    return v.toFixed(0);
  };

  const fmtLabelX = (ts: number) => {
    const d = new Date(ts);
    if (intraday) {
      return d.toLocaleString(lang === "ko" ? "ko-KR" : "en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: tz,
      });
    }
    return d.toLocaleDateString(lang === "ko" ? "ko-KR" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  return (
    <div className="w-full">
      {/* Range selector */}
      <div className="flex items-center gap-1 mb-3" role="tablist" aria-label={t("priceChart.rangeLabel")}>
        {RANGES.map((r) => (
          <button
            key={r}
            type="button"
            role="tab"
            aria-selected={range === r}
            onClick={() => setRange(r)}
            className={cn(
              "px-2.5 py-1 text-[11px] font-mono font-semibold rounded transition-colors",
              range === r
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            {r}
          </button>
        ))}
      </div>

      <div style={{ width: "100%", height: 300 }} className="relative">
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {!isLoading && (isError || rows.length === 0) && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground italic font-mono">
            {t("chart.empty")}
          </div>
        )}
        {!isLoading && !isError && rows.length > 0 && (
          <ResponsiveContainer>
            <AreaChart data={rows} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={accent} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={accent} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="2 4" stroke="hsl(var(--border))" vertical={false} />
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tickFormatter={fmtTickX}
                tick={{ fontSize: 10, fontFamily: "JetBrains Mono, monospace", fill: "hsl(var(--muted-foreground))" }}
                stroke="hsl(var(--border))"
                minTickGap={50}
              />
              <YAxis
                tickFormatter={fmtTickY}
                tick={{ fontSize: 10, fontFamily: "JetBrains Mono, monospace", fill: "hsl(var(--muted-foreground))" }}
                stroke="hsl(var(--border))"
                width={60}
                domain={["auto", "auto"]}
              />
              <Tooltip
                contentStyle={{
                  background: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: 4,
                  fontFamily: "JetBrains Mono, monospace",
                  fontSize: 11,
                }}
                labelFormatter={(label) => fmtLabelX(Number(label))}
                formatter={(value: number) => [formatCurrency(value, seriesCcy), t("chart.actualPrice")]}
              />
              <Area
                type="monotone"
                dataKey="close"
                stroke={accent}
                strokeWidth={2}
                fill="url(#priceFill)"
                dot={false}
                isAnimationActive={false}
                connectNulls
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
