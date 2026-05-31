import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Info } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { ReactNode } from "react";

export function InfoTip({ tipKey, children }: { tipKey?: string; children?: ReactNode }) {
  const { t } = useI18n();
  const tip = tipKey ? t(tipKey) : null;
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex items-center align-middle cursor-help">
            {children ?? <Info className="h-3 w-3 text-muted-foreground hover:text-primary transition-colors" />}
          </span>
        </TooltipTrigger>
        {tip && (
          <TooltipContent side="top" className="max-w-xs text-xs leading-relaxed font-normal">
            {tip}
          </TooltipContent>
        )}
      </Tooltip>
    </TooltipProvider>
  );
}
