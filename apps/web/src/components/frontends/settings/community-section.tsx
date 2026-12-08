import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tag } from "@/components/ui/tag";
import { Card, useFailureText } from "./parts";
import type { CommunityFeatureSummary, SettingsFailure, SettingsProps } from "./types";

type Feature = "explore" | "federation";

/** Settings > Community (PAP-A-173, board "ADR 0020 · Explorar e Federações", scene 10): who turned each feature on, and the switches. */
export function CommunitySection({ community, onTurnOn, onTurnOff }: { community: SettingsProps["community"]; onTurnOn: SettingsProps["onCommunityTurnOn"]; onTurnOff: SettingsProps["onCommunityTurnOff"] }) {
  if (community === undefined) return <Skeleton className="h-32 rounded-xl" />;
  return (
    <>
      {community.explore ? <FeatureCard feature="explore" info={community.explore} onTurnOn={onTurnOn} onTurnOff={onTurnOff} /> : null}
      {community.federation ? <FeatureCard feature="federation" info={community.federation} onTurnOn={onTurnOn} onTurnOff={onTurnOff} /> : null}
    </>
  );
}

function FeatureCard({ feature, info, onTurnOn, onTurnOff }: { feature: Feature; info: CommunityFeatureSummary; onTurnOn: SettingsProps["onCommunityTurnOn"]; onTurnOff: SettingsProps["onCommunityTurnOff"] }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const failureText = useFailureText();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<SettingsFailure | undefined>();
  const k = `frontends.settings.community.${feature}` as const;
  const when = info.consent ? new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }).format(info.consent.at) : "";
  const lines = [
    ...(info.locked ? [t(`${k}.locked`)] : []),
    ...(info.on && info.consent ? [t("frontends.settings.community.onBy", { by: info.consent.by, when, version: info.consent.version })] : []),
    ...(!info.on && !info.locked ? [info.consent && !info.consent.current ? t(`${k}.changed`) : t(`${k}.offText`)] : []),
    ...(info.on && info.listening !== undefined
      ? [info.listening ? t("frontends.settings.community.listening", { address: info.listening }) : t("frontends.settings.community.noListener")]
      : []),
  ];
  return (
    <Card
      labelledBy={id}
      title={t(`${k}.title`)}
      aside={<Tag tone={info.on ? "green" : "neutral"}>{info.on ? t("frontends.settings.community.on") : t("frontends.settings.community.off")}</Tag>}
    >
      {lines.map((line) => (
        <p key={line} className="text-sm leading-[1.45] text-muted">
          {line}
        </p>
      ))}
      {!info.canChange ? <p className="text-sm text-muted">{t("frontends.settings.community.adminOnly")}</p> : null}
      {info.canChange && !info.locked ? (
        <div>
          {info.on ? (
            <Button size="sm" variant="secondary" onClick={() => setConfirm(true)}>
              {t("frontends.settings.community.turnOff")}
            </Button>
          ) : (
            <Button size="sm" onClick={() => onTurnOn(feature)}>
              {t("frontends.settings.community.seeRisks")}
            </Button>
          )}
        </div>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm text-red-ink">
          {failureText(failure)}
        </p>
      ) : null}
      <AlertDialog
        open={confirm}
        onOpenChange={setConfirm}
        pendingAnnouncement={t("common.working")}
        title={t(`${k}.offTitle`)}
        description={t(`${k}.offBody`)}
        cancelLabel={t("frontends.settings.community.cancel")}
        confirmLabel={t("frontends.settings.community.turnOff")}
        confirmDisabled={pending}
        onConfirm={async () => {
          setPending(true);
          const outcome = await onTurnOff(feature);
          setPending(false);
          setFailure(outcome.ok ? undefined : outcome.failure);
          setConfirm(false);
        }}
      >
        <p className="text-sm text-muted">{t("frontends.settings.community.againRisks")}</p>
      </AlertDialog>
    </Card>
  );
}
