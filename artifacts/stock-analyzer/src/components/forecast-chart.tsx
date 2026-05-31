import { useMemo } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  CartesianGrid,
  Legend,
} from "recharts";
import { useI18n } from "@/lib/i18n";
import { formatCurrency } from "@/lib/format";

interface PricePoint {
  date: string;
  close: number;
}

interface Forecast {
  horizonMonths: number;
  bull: number | null;
  base: number | null;
  bear: number | null;
}

interface ForecastChartProps {
  history: PricePoint[];
  forecast: Forecast | null | undefined;
  ccy: string;
}

interface Row {
  date: string;
  ts: number;
  actual?: number;
  bull?: number;
  base?: number;
  bear?: number;
}

export function ForecastChart({ history, forecast, ccy }: ForecastChartProps) {
  const { t, lang } = useI18n();

  const rows = useMemo<Row[]>(() => {
    if (!history || history.length === 0) return [];
    const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
    const past: Row[] = sorted.map((p) => ({
      date: p.date,
      ts: new Date(p.date).getTime(),
      actual: p.close,
    }));

    // Anchor for forecast lines = the last actual close (so dashed lines start
    // at the same point as solid line ends — visual continuity).
    const last = past[past.length - 1];
    if (!last || !forecast) return past;
    // Anchor forecast lines at the last historical close so the dashed lines
    // start exactly where the solid actual-price line ends (visual continuity).
    const anchor = last.actual ?? null;
    if (anchor == null) return past;

    // Replace the last point so it has all four series equal to anchor
    past[past.length - 1] = {
      ...last,
      bull: anchor,
      base: anchor,
      bear: anchor,
    };

    // Build forward points (monthly steps over horizonMonths)
    const months = forecast.horizonMonths || 6;
    const lastDate = new Date(last.date);
    const interp = (start: number, end: number | null, t01: number) =>
      end == null ? undefined : start + (end - start) * t01;

    for (let m = 1; m <= months; m++) {
      const d = new Date(lastDate);
      d.setMonth(d.getMonth() + m);
      const t01 = m / months;
      past.push({
        date: d.toISOString().slice(0, 10),
        ts: d.getTime(),
        bull: interp(anchor, forecast.bull, t01),
        base: interp(anchor, forecast.base, t01),
        bear: interp(anchor, forecast.bear, t01),
      });
    }
    return past;
  }, [history, forecast]);

  const todayMs = useMemo(() => {
    if (!history || history.length === 0) return null;
    const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
    return new Date(sorted[sorted.length - 1].date).getTime();
  }, [history]);

  const fmtTickX = (ts: number) =>
    new Date(ts).toLocaleDateString(lang === "ko" ? "ko-KR" : "en-US", {
      month: "short",
      year: "2-digit",
    });

  const fmtTickY = (v: number) => {
    if (Math.abs(v) >= 10000) return v.toLocaleString();
    return v.toFixed(0);
  };

  if (!history || history.length === 0) {
    return (
      <div className="text-xs text-muted-foreground italic font-mono py-12 text-center">
        {t("chart.empty")}
      </div>
    );
  }

  return (
    <div className="w-full">
      <div style={{ width: "100%", height: 320 }}>
        <ResponsiveContainer>
          <ComposedChart data={rows} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="hsl(var(--border))" vertical={false} />
            <XAxis
              dataKey="ts"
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
              labelFormatter={(label) =>
                new Date(Number(label)).toLocaleDateString(lang === "ko" ? "ko-KR" : "en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })
              }
              formatter={(value: number, name: string) => [formatCurrency(value, ccy), name]}
            />
            <Legend
              wrapperStyle={{ fontSize: 10, fontFamily: "JetBrains Mono, monospace", paddingTop: 8 }}
              iconType="plainline"
            />
            {todayMs != null && (
              <ReferenceLine
                x={todayMs}
                stroke="hsl(var(--primary))"
                strokeDasharray="3 3"
                strokeOpacity={0.6}
                label={{
                  value: t("chart.today"),
                  position: "insideTopRight",
                  fill: "hsl(var(--primary))",
                  fontSize: 10,
                  fontFamily: "JetBrains Mono, monospace",
                }}
              />
            )}
            <Line
              type="monotone"
              dataKey="actual"
              name={t("chart.actualPrice")}
              stroke="hsl(var(--primary))"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
              connectNulls
            />
            <Line
              type="monotone"
              dataKey="bull"
              name={t("chart.bullForecast")}
              stroke="hsl(var(--positive))"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              dot={false}
              isAnimationActive={false}
              connectNulls
            />
            <Line
              type="monotone"
              dataKey="base"
              name={t("chart.baseForecast")}
              stroke="hsl(var(--primary))"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              dot={false}
              isAnimationActive={false}
              connectNulls
            />
            <Line
              type="monotone"
              dataKey="bear"
              name={t("chart.bearForecast")}
              stroke="hsl(var(--negative))"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              dot={false}
              isAnimationActive={false}
              connectNulls
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="text-[10px] text-muted-foreground mt-2 font-mono leading-relaxed">
        {t("chart.legendNote")}
      </p>
    </div>
  );
}
