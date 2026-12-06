import { Check, Copy, LoaderCircle, X } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CodeField } from "@/components/ui/code-field";
import { InlineNotice } from "@/components/ui/inline-notice";
import { NoticeCard } from "@/components/ui/notice-card";
import { Tag } from "@/components/ui/tag";
import { TextField } from "@/components/ui/text-field";
import { copyText } from "@/lib/copy-text";
import { cn } from "@/lib/utils";
import type { AppT } from "@/i18n/resources";
import { TwoFactorPairing } from "../_shared";
import { agentConfig, countdown } from "./model";
import { AuthPage, failureText, RateLimit, Steps, useWait } from "./parts";
import type {
  AgentStepScreenProps,
  AuthFailure,
  BackupStepScreenProps,
  EncryptDoneScreenProps,
  EncryptFailedScreenProps,
  EncryptRunningScreenProps,
  EncryptStepScreenProps,
  TwoFactorCodeScreenProps,
  TwoFactorStepScreenProps,
} from "./types";

const codeLength = 6;

/** Runs a submit once at a time and keeps its refusal for the screen. */
function useSubmit() {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<AuthFailure>();
  const run = async (submit: () => Promise<AuthFailure | undefined>) => {
    if (pending) return undefined;
    setPending(true);
    setFailure(undefined);
    const result = await submit();
    setPending(false);
    setFailure(result);
    return result;
  };
  return { pending, failure, run };
}

export function TwoFactorStepScreen({ steps, secret, uri, onEnable, onSkip }: TwoFactorStepScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  const [code, setCode] = useState("");
  const submit = useSubmit();
  const ready = code.length === codeLength && Boolean(secret) && !submit.pending;
  const enable = async (event: FormEvent) => {
    event.preventDefault();
    if (ready) await submit.run(() => onEnable(code));
  };
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.twoFactor.title")} intro={t("frontends.auth.twoFactor.intro")} before={<Steps steps={steps} current="twoFactor" />} wide>
      <form className="flex flex-col gap-4.5" onSubmit={enable} noValidate>
        <TwoFactorPairing
          secret={secret}
          uri={uri}
          code={code}
          onCodeChange={setCode}
          error={failureText(t, submit.failure)}
          labels={{
            qr: t("frontends.auth.twoFactor.qr"),
            scan: t("frontends.auth.twoFactor.scan"),
            byHand: t("frontends.auth.twoFactor.byHand"),
            copy: t("frontends.auth.twoFactor.copy"),
            copied: t("frontends.auth.twoFactor.copied"),
            code: t("frontends.auth.twoFactor.code"),
            codeHint: t("frontends.auth.twoFactor.codeHint"),
          }}
        />
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onSkip}>
            {t("frontends.auth.skip")}
          </Button>
          <Button type="submit" className="flex-1" disabled={!ready} data-pending={submit.pending ? "" : undefined} pendingAnnouncement={t("common.working")}>
            {t("frontends.auth.twoFactor.enable")}
          </Button>
        </div>
      </form>
    </AuthPage>
  );
}

export function BackupStepScreen({ steps, destination, docsUrl, onRun, onSkip }: BackupStepScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  const submit = useSubmit();
  const error = failureText(t, submit.failure);
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.backup.title")} intro={t("frontends.auth.backup.intro")} before={<Steps steps={steps} current="backup" />} wide>
      {destination ? (
        <div className="flex items-center gap-2 rounded-[10px] bg-surface px-3 py-2.5">
          <code className="min-w-0 flex-1 truncate font-mono text-xs text-fg">{destination}</code>
          <Tag tone="green">{t("frontends.auth.backup.on")}</Tag>
        </div>
      ) : (
        <div className="flex flex-col gap-2 rounded-[10px] bg-surface px-3 py-2.5 text-xs leading-[1.45] text-muted">
          <p>{t("frontends.auth.backup.off")}</p>
          <code className="font-mono text-xs text-fg">PAPRIKA_BACKUP_TO=s3://bucket/paprika</code>
          <a href={docsUrl} target="_blank" rel="noreferrer" className="self-start font-semibold text-select-ink underline underline-offset-4">
            {t("frontends.auth.backup.docs")}
          </a>
        </div>
      )}
      {error ? <InlineNotice tone="error">{error}</InlineNotice> : null}
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onSkip}>
          {destination ? t("frontends.auth.skip") : t("frontends.auth.continue")}
        </Button>
        {destination ? (
          <Button
            className="flex-1"
            disabled={submit.pending}
            data-pending={submit.pending ? "" : undefined}
            pendingAnnouncement={t("common.working")}
            onClick={() => void submit.run(onRun)}
          >
            {t("frontends.auth.backup.run")}
          </Button>
        ) : null}
      </div>
    </AuthPage>
  );
}

export function AgentStepScreen({ steps, mcpUrl, onCreate, onFinish }: AgentStepScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  const [name, setName] = useState("");
  const [token, setToken] = useState<string>();
  const [copied, setCopied] = useState(false);
  const submit = useSubmit();
  const config = token ? agentConfig(mcpUrl, token) : "";
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || token) return;
    await submit.run(async () => {
      const result = await onCreate(name.trim());
      if ("token" in result) {
        setToken(result.token);
        return undefined;
      }
      return result;
    });
  };
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.agent.title")} intro={t("frontends.auth.agent.intro")} before={<Steps steps={steps} current="agent" />} wide>
      <form className="flex flex-col gap-4.5" onSubmit={create} noValidate>
        <TextField
          label={t("frontends.auth.agent.name")}
          placeholder={t("frontends.auth.agent.placeholder")}
          value={name}
          onValueChange={setName}
          maxLength={80}
          readOnly={Boolean(token)}
          error={failureText(t, submit.failure)}
        />
        {token ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-fg">{t("frontends.auth.agent.config")}</span>
            <pre className="overflow-x-auto rounded-lg border border-line bg-surface p-3 font-mono text-[11px] leading-normal text-fg">{config}</pre>
            <p className="text-[11px] text-muted">{t("frontends.auth.agent.once")}</p>
          </div>
        ) : null}
        <div className="flex gap-2">
          {token ? (
            <>
              <Button variant="secondary" className="flex-1" onClick={async () => setCopied(await copyText(config))}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copied ? t("frontends.auth.codes.copied") : t("frontends.auth.agent.copy")}
              </Button>
              <Button className="flex-1" onClick={onFinish}>
                {t("frontends.auth.agent.finish")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" className="flex-1" onClick={onFinish}>
                {t("frontends.auth.skip")}
              </Button>
              <Button type="submit" className="flex-1" disabled={!name.trim() || submit.pending} data-pending={submit.pending ? "" : undefined} pendingAnnouncement={t("common.working")}>
                {t("frontends.auth.agent.create")}
              </Button>
            </>
          )}
        </div>
      </form>
    </AuthPage>
  );
}

type Stage = { state: "done" | "now" | "next" | "fail"; label: string; detail?: string };

function Progress({ stages }: { stages: readonly Stage[] }) {
  const { t } = useTranslation();
  return (
    <ol className="flex flex-col gap-2.5 rounded-[10px] bg-surface p-3.5">
      {stages.map((stage) => (
        <li key={stage.label} aria-current={stage.state === "now" ? "step" : undefined} className="flex items-start gap-2.5">
          <span
            className={cn(
              "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
              stage.state === "done" && "bg-green-ink text-on-action",
              stage.state === "fail" && "bg-red-ink text-on-action",
              stage.state === "now" && "border border-select text-select-ink",
              stage.state === "next" && "border border-line",
            )}
          >
            {stage.state === "done" ? <Check aria-hidden="true" className="size-3" /> : null}
            {stage.state === "fail" ? <X aria-hidden="true" className="size-3" /> : null}
            {stage.state === "now" ? <LoaderCircle aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" /> : null}
            <span className="sr-only">{t(`frontends.auth.encrypt.stage.${stage.state}`)}</span>
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className={cn("text-sm", stage.state === "next" ? "text-muted" : "font-semibold text-fg")}>{stage.label}</span>
            {stage.detail ? <span className={cn("text-xs break-all", stage.state === "fail" ? "text-red-ink" : "text-muted")}>{stage.detail}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

function copyStages(t: AppT, state: "now" | "fail", plainCopy: string | undefined, error?: string): Stage[] {
  return [
    { state: "done", label: t("frontends.auth.encrypt.stages.plainCopy"), detail: plainCopy },
    { state, label: t("frontends.auth.encrypt.stages.copying"), detail: state === "fail" ? error : undefined },
    { state: "next", label: t("frontends.auth.encrypt.stages.team") },
    { state: "next", label: t("frontends.auth.encrypt.stages.token") },
  ];
}

export function EncryptStepScreen({ steps, onEncrypt }: EncryptStepScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.encrypt.title")} intro={t("frontends.auth.encrypt.intro")} before={<Steps steps={steps} current="encrypt" />} wide>
      <NoticeCard variant="band" status="warning" title={t("frontends.auth.encrypt.waitTitle")}>
        {t("frontends.auth.encrypt.wait")}
      </NoticeCard>
      <Button className="w-full" onClick={onEncrypt}>
        {t("frontends.auth.encrypt.start")}
      </Button>
    </AuthPage>
  );
}

export function EncryptRunningScreen({ steps, plainCopy }: EncryptRunningScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.encrypt.running")} before={<Steps steps={steps} current="encrypt" />} wide>
      <div role="status" aria-live="polite">
        <Progress stages={copyStages(t, "now", plainCopy)} />
      </div>
      <p className="text-xs leading-[1.45] text-muted">{t("frontends.auth.encrypt.runningNote")}</p>
    </AuthPage>
  );
}

export function EncryptDoneScreen({ plainCopy, importedAgent, onOpen, onDeleteCopy }: EncryptDoneScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  const submit = useSubmit();
  const [deleted, setDeleted] = useState(false);
  const stages: Stage[] = [
    { state: "done", label: t("frontends.auth.encrypt.stages.plainCopy"), detail: deleted ? t("frontends.auth.encrypt.deleted") : plainCopy },
    { state: "done", label: t("frontends.auth.encrypt.stages.encrypted") },
    { state: "done", label: t("frontends.auth.encrypt.stages.sealed") },
    ...(importedAgent ? [{ state: "done" as const, label: t("frontends.auth.encrypt.stages.imported"), detail: t("frontends.auth.encrypt.importedHint") }] : []),
  ];
  const error = failureText(t, submit.failure);
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.encrypt.doneTitle")} intro={t("frontends.auth.encrypt.doneIntro")} wide>
      <Progress stages={stages} />
      {error ? <InlineNotice tone="error">{error}</InlineNotice> : null}
      <Button className="w-full" onClick={onOpen}>
        {t("frontends.auth.encrypt.open")}
      </Button>
      {plainCopy && !deleted ? (
        <Button
          variant="destructive"
          className="w-full"
          disabled={submit.pending}
          data-pending={submit.pending ? "" : undefined}
          pendingAnnouncement={t("common.working")}
          onClick={async () => {
            const result = await submit.run(onDeleteCopy);
            if (!result) setDeleted(true);
          }}
        >
          {t("frontends.auth.encrypt.deleteCopy")}
        </Button>
      ) : null}
      <p className="text-xs leading-[1.45] text-muted">{t("frontends.auth.encrypt.ssd")}</p>
    </AuthPage>
  );
}

export function EncryptFailedScreen({ plainCopy, error, onRetry }: EncryptFailedScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.encrypt.failedTitle")} wide>
      <Progress stages={copyStages(t, "fail", plainCopy, error)} />
      <NoticeCard variant="band" status="success" title={t("frontends.auth.encrypt.safeTitle")}>
        {t("frontends.auth.encrypt.safe")}
      </NoticeCard>
      <Button className="w-full" onClick={onRetry}>
        {t("frontends.auth.encrypt.retry")}
      </Button>
    </AuthPage>
  );
}

export function TwoFactorCodeScreen({ onSubmit, onUseCode, now }: TwoFactorCodeScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  const [code, setCode] = useState("");
  const submit = useSubmit();
  const wait = useWait(now);
  const ready = code.length === codeLength && !submit.pending && wait.left === 0;
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    const result = await submit.run(() => onSubmit(code));
    if (result?.retryAfter) wait.start(result.retryAfter);
    else wait.clear();
  };
  const error = failureText(t, submit.failure);
  let label: ReactNode = t("frontends.auth.unlock.submit");
  if (wait.left > 0) label = t("frontends.auth.unlock.waiting", { time: countdown(wait.left) });
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.twoFactorCode.title")} intro={submit.failure ? undefined : t("frontends.auth.twoFactorCode.intro")}>
      <form className="flex flex-col gap-4.5" onSubmit={send} noValidate>
        <CodeField label={t("frontends.auth.twoFactor.code")} value={code} onValueChange={setCode} error={error} invalid={error ? true : undefined} autoFocus />
        <RateLimit left={wait.left} />
        <Button type="submit" disabled={!ready} data-pending={submit.pending ? "" : undefined} pendingAnnouncement={t("common.working")} className="w-full">
          {label}
        </Button>
        <Button variant="ghost" onClick={onUseCode} className="w-full text-select-ink">
          {t("frontends.auth.twoFactorCode.lost")}
        </Button>
      </form>
    </AuthPage>
  );
}
