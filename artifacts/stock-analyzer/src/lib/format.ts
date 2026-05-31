// Currencies conventionally displayed without decimal places.
const ZERO_DECIMAL_CURRENCIES = new Set(["KRW", "JPY"]);

export function formatCurrency(value: number | null | undefined, currency: string = "USD"): string {
  if (value == null) return "—";
  const digits = ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatLargeNumber(value: number | null | undefined): string {
  if (value == null) return "—";
  
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`;
  
  return value.toFixed(2);
}

export function formatLargeCurrency(value: number | null | undefined, currency: string = "USD"): string {
  if (value == null) return "—";
  const formatted = formatLargeNumber(value);
  
  // A simple mapping for symbols
  const symbols: Record<string, string> = {
    USD: "$",
    EUR: "€",
    GBP: "£",
    JPY: "¥",
    CNY: "¥",
  };
  const sym = symbols[currency] || currency + " ";
  
  if (value < 0) {
    return `-${sym}${formatted.substring(1)}`;
  }
  return `${sym}${formatted}`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value == null) return "—";
  // Assuming value is a decimal like 0.05 for 5%
  return `${(value * 100).toFixed(2)}%`;
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  } catch (e) {
    return dateStr;
  }
}
