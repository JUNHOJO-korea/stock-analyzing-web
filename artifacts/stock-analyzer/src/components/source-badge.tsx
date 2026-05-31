import { useI18n } from "@/lib/i18n";

export type SourceType = "actual" | "calculated" | "estimated" | "mock" | "user";

const colors: Record<SourceType, string> = {
  actual: "bg-positive/15 text-positive border-positive/30",
  calculated: "bg-primary/15 text-primary border-primary/30",
  estimated: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  mock: "bg-muted text-muted-foreground border-border",
  user: "bg-purple-500/15 text-purple-400 border-purple-500/30",
};

export function SourceBadge({ source }: { source: SourceType }) {
  const { t } = useI18n();
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded-sm border text-[10px] font-mono font-medium uppercase tracking-wide ${colors[source]}`}
      title={t(`source.${source}`)}
    >
      {t(`source.${source}`)}
    </span>
  );
}
