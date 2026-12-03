import { ArrowUpRight } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { cn, focusRing } from "@/lib/utils";
import { splitLinks } from "./split-links";
import type { PinLinks } from "./types";

export function PinText({ text, links }: { text: string; links?: PinLinks }) {
  const { t } = useTranslation();
  const parts = useMemo(() => (links ? splitLinks(text) : null), [text, links]);
  if (!parts || !links) return text;
  return parts.map((part, index) => {
    const label = part.href ? links.describe(part.href) : null;
    if (!part.href || label === null)
      return <span key={index}>{part.text}</span>;
    const href = part.href;
    return (
      <button
        key={index}
        type="button"
        data-pin-link=""
        title={href}
        aria-label={t("frontends.pins.openLink", { name: label })}
        onClick={() => links.open(href)}
        className={cn(
          "inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-select bg-select-soft py-px ps-1.5 pe-2 align-baseline text-sm font-semibold text-fg hover:bg-select-soft/70 forced-colors:border-[LinkText]",
          focusRing,
        )}
      >
        <ArrowUpRight
          aria-hidden="true"
          className="size-3 shrink-0 stroke-[2.5] text-select-ink"
        />
        <span className="truncate">{label}</span>
      </button>
    );
  });
}
