import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/copy-text";
import { cn } from "@/lib/utils";

type CopyBlockProps = {
  title: string;
  copyLabel: string;
  text: string;
  mono?: boolean;
};

export function CopyBlock({ title, copyLabel, text, mono = false }: CopyBlockProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const id = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-bg p-3 forced-colors:bg-[Canvas]">
      <div className="flex items-center justify-between gap-2">
        <span className={cn("text-xs font-bold text-muted", mono && "tracking-wider uppercase")}>{title}</span>
        <Button
          variant="ghost"
          size="sm"
          className="-me-2 px-2 text-xs text-select-ink"
          pendingAnnouncement={t("common.working")}
          onClick={async () => setCopied((await copyText(text)) ? "yes" : "no")}
        >
          {copied === "yes" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied === "yes" ? t("frontends.updateNotice.update.copied") : copied === "no" ? t("frontends.updateNotice.update.copyFail") : copyLabel}
        </Button>
      </div>
      <pre className={cn("whitespace-pre-wrap break-words text-fg forced-colors:text-[CanvasText]", mono ? "font-mono text-xs leading-normal" : "font-sans text-sm leading-normal")}>
        <code>{text}</code>
      </pre>
      <span role="status" className="sr-only">
        {copied === "yes" ? t("frontends.updateNotice.update.copied") : copied === "no" ? t("frontends.updateNotice.update.copyFail") : ""}
      </span>
    </div>
  );
}
