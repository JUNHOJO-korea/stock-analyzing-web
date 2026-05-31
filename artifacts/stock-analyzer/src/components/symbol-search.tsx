import { useEffect, useRef, useState } from "react";
import { Search, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { getApiUrl } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";

interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
  korean?: string;
}

interface SymbolSearchProps {
  onPick: (ticker: string) => void;
  isLoading?: boolean;
}

export function SymbolSearch({ onPick, isLoading }: SymbolSearchProps) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const q = value.trim();
    if (q.length < 1) {
      setResults([]);
      setSearching(false);
      return;
    }
    const myId = ++reqIdRef.current;
    setSearching(true);
    const handle = setTimeout(async () => {
      try {
        const r = await fetch(getApiUrl(`/api/search?q=${encodeURIComponent(q)}`));
        if (!r.ok) throw new Error();
        const j = (await r.json()) as { results: SearchResult[] };
        if (reqIdRef.current !== myId) return;
        setResults(j.results ?? []);
        setHighlight(0);
      } catch {
        if (reqIdRef.current === myId) setResults([]);
      } finally {
        if (reqIdRef.current === myId) setSearching(false);
      }
    }, 180);
    return () => clearTimeout(handle);
  }, [value]);

  // Close on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const submit = (ticker: string) => {
    const tk = ticker.trim().toUpperCase();
    if (!tk) return;
    onPick(tk);
    setValue(tk);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || results.length === 0) {
      if (e.key === "Enter") {
        e.preventDefault();
        submit(value);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = results[highlight];
      submit(pick ? pick.symbol : value);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const showDropdown = open && value.trim().length > 0;

  return (
    <div ref={containerRef} className="flex-1 max-w-2xl relative">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
      <Input
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder={t("search.placeholder")}
        className="pl-9 pr-24 bg-background border-border font-medium text-sm focus-visible:ring-primary h-9"
        autoComplete="off"
      />
      <Button
        type="button"
        onClick={() => submit(value)}
        className="absolute right-1 top-0.5 h-8 px-4 font-medium"
        disabled={!value.trim() || isLoading}
      >
        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : t("search.analyze")}
      </Button>

      {showDropdown && (
        <div className="absolute left-0 right-0 mt-1 bg-card border border-border rounded-lg shadow-lg z-50 overflow-hidden">
          {searching && results.length === 0 && (
            <div className="px-3 py-3 text-xs text-muted-foreground flex items-center gap-2">
              <Loader2 className="h-3 w-3 animate-spin" />
              {t("search.searching")}
            </div>
          )}
          {!searching && results.length === 0 && value.trim().length > 0 && (
            <div className="px-3 py-3 text-xs text-muted-foreground">
              {t("search.noResults")}
            </div>
          )}
          {results.map((r, i) => (
            <button
              key={r.symbol}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                submit(r.symbol);
              }}
              onMouseEnter={() => setHighlight(i)}
              className={`w-full text-left px-3 py-2 flex items-center justify-between gap-3 transition-colors ${
                i === highlight ? "bg-muted" : "hover:bg-muted/60"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-foreground truncate">
                  {r.korean ? `${r.korean} · ${r.name}` : r.name}
                </div>
                <div className="text-[11px] text-muted-foreground font-mono">
                  {r.symbol}
                  {r.exchange ? ` · ${r.exchange}` : ""}
                </div>
              </div>
              <span className="text-[10px] text-muted-foreground uppercase tracking-wide shrink-0">
                {r.type}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
