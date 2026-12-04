import { Check, Copy, Download, Printer } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { NoticeCard } from "@/components/ui/notice-card";
import { SecretField } from "@/components/ui/secret-field";
import { TextField } from "@/components/ui/text-field";
import { copyText } from "@/lib/copy-text";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import type { AppT } from "@/i18n/resources";
import { codesFile, countdown, isShownCode, passwordStrength } from "./model";
import type {
  AuthFailure,
  RecoveryScreenProps,
  SetupBusyScreenProps,
  SetupCodesScreenProps,
  SetupExpiredScreenProps,
  SetupProfileScreenProps,
  UnlockScreenProps,
} from "./types";

const clock = (iso: string | undefined, language: string | undefined) =>
  iso ? new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "";

function AuthPage({ title, intro, before, children, labelledBy }: { title: ReactNode; intro?: ReactNode; before?: ReactNode; children: ReactNode; labelledBy: string }) {
  return (
    <main className="flex min-h-screen items-start justify-center bg-bg px-4 py-10 sm:items-center print:block print:bg-transparent print:p-0">
      <section
        aria-labelledby={labelledBy}
        className="flex w-100 max-w-full flex-col gap-4.5 rounded-[14px] border border-line bg-panel p-7 text-fg shadow-popover print:border-0 print:shadow-none"
      >
        <BrandMark height={26} className="print:hidden" />
        {before}
        <div className="flex flex-col gap-1.5">
          <h1 id={labelledBy} className="text-xl font-bold tracking-tight">
            {title}
          </h1>
          {intro ? <p className="text-sm leading-[1.45] text-muted print:hidden">{intro}</p> : null}
        </div>
        {children}
      </section>
    </main>
  );
}

function Steps({ current }: { current: 0 | 1 }) {
  const { t } = useTranslation();
  const labels = [t("frontends.auth.steps.profile"), t("frontends.auth.steps.codes")];
  return (
    <ol aria-label={t("frontends.auth.steps.label")} className="flex items-center gap-3 print:hidden">
      {labels.map((label, i) => {
        const done = i < current;
        const here = i === current;
        return (
          <li key={label} aria-current={here ? "step" : undefined} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={cn(
                "flex size-5 items-center justify-center rounded-full text-[11px] font-bold",
                done || here ? "bg-action text-on-action" : "border border-line bg-surface text-muted",
              )}
            >
              {done ? <Check className="size-3" /> : i + 1}
            </span>
            <span className={cn("text-xs", here ? "font-bold text-fg" : "font-medium text-muted")}>
              {done ? t("frontends.auth.steps.done", { label }) : label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ClaimLine({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-lg bg-select-soft px-2.5 py-2 text-xs leading-[1.4] text-select-soft-ink">
      <span aria-hidden="true" className="size-1.75 shrink-0 rounded-full bg-select" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

function Meter({ password, min }: { password: string; min: number }) {
  const { t } = useTranslation();
  const strength = passwordStrength(password, min);
  const length = [...password].length;
  const fill = { red: "bg-red-ink", yellow: "bg-yellow-ink", green: "bg-green-ink", none: "bg-line" }[strength.tone];
  return (
    <div className="flex flex-col gap-1.5">
      <div aria-hidden="true" className="flex gap-1">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn("h-1 flex-1 rounded-full", i < strength.level ? fill : "bg-line")} />
        ))}
      </div>
      <p aria-live="polite" className="text-[11px] text-muted">
        {t(`frontends.auth.strength.${strength.key}`, { count: length, min })}
      </p>
    </div>
  );
}

function failureText(t: AppT, failure: AuthFailure | undefined) {
  if (!failure || failure.kind === "rate-limited") return undefined;
  if (failure.kind === "other") return failure.message ?? t("frontends.auth.errors.other");
  return t(`frontends.auth.errors.${failure.kind}`);
}

/** Seconds left of a 429, counted from the moment it arrived; the button comes back by itself at zero. */
function useWait(now?: number) {
  const current = useNow(now);
  const [wait, setWait] = useState<{ until: number; seconds: number }>();
  const left = wait ? Math.max(0, Math.min(wait.seconds, Math.ceil((wait.until - current) / 1000))) : 0;
  return { left, start: (seconds: number) => setWait({ until: Date.now() + seconds * 1000, seconds }), clear: () => setWait(undefined) };
}

function RateLimit({ left }: { left: number }) {
  const { t } = useTranslation();
  if (left <= 0) return null;
  return (
    <NoticeCard variant="band" status="danger" title={t("frontends.auth.rateLimit.title")} role="alert">
      {t("frontends.auth.rateLimit.text", { time: countdown(left) })}
    </NoticeCard>
  );
}

export function SetupProfileScreen({ minPassword, expiresAt, onSubmit }: SetupProfileScreenProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<AuthFailure>();
  const long = [...password].length >= minPassword;
  const same = password === repeat;
  const ready = name.trim().length > 0 && long && same && !pending;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setPending(true);
    setFailure(undefined);
    const result = await onSubmit(name.trim(), password);
    setPending(false);
    setFailure(result);
  };
  const toggle = t("frontends.auth.fields.show");
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.profile.title")} intro={t("frontends.auth.profile.intro")} before={<Steps current={0} />}>
      {expiresAt ? <ClaimLine>{t("frontends.auth.profile.claim", { time: clock(expiresAt, i18n.resolvedLanguage) })}</ClaimLine> : null}
      <form className="flex flex-col gap-4.5" onSubmit={submit} noValidate>
        <TextField label={t("frontends.auth.fields.name")} value={name} onValueChange={setName} autoComplete="name" maxLength={80} required />
        <div className="flex flex-col gap-1.5">
          <SecretField label={t("frontends.auth.fields.password")} toggleLabel={toggle} value={password} onValueChange={setPassword} autoComplete="new-password" required />
          <Meter password={password} min={minPassword} />
        </div>
        <SecretField
          label={t("frontends.auth.fields.repeat")}
          toggleLabel={toggle}
          value={repeat}
          onValueChange={setRepeat}
          autoComplete="new-password"
          error={repeat && !same ? t("frontends.auth.errors.mismatch") : undefined}
          invalid={repeat ? !same : undefined}
          required
        />
        {failureText(t, failure) ? <InlineNotice tone="error">{failureText(t, failure)}</InlineNotice> : null}
        <Button type="submit" disabled={!ready} data-pending={pending ? "" : undefined} pendingAnnouncement={t("common.working")} className="w-full">
          {t("frontends.auth.continue")}
        </Button>
      </form>
    </AuthPage>
  );
}

export function SetupCodesScreen({ codes, onConfirm }: SetupCodesScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failure, setFailure] = useState<AuthFailure>();
  const known = isShownCode(codes, typed);
  const text = codesFile(codes, t("frontends.auth.codes.fileTitle"));
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "paprika-recovery-codes.txt" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!known || pending) return;
    setPending(true);
    setFailure(undefined);
    const result = await onConfirm(typed);
    setPending(false);
    setFailure(result);
  };
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.codes.title")} intro={t("frontends.auth.codes.intro")} before={<Steps current={1} />}>
      <ol aria-label={t("frontends.auth.codes.list")} className="flex flex-col gap-2 rounded-[10px] border border-line bg-surface p-3.5 print:border-0">
        {codes.map((code, i) => (
          <li key={code} className="flex items-baseline gap-2.5">
            <span aria-hidden="true" className="w-3 text-xs text-muted">
              {i + 1}
            </span>
            <code className="font-mono text-sm font-semibold tracking-[0.5px] text-fg">{code}</code>
          </li>
        ))}
      </ol>
      <div className="flex gap-2 print:hidden">
        <Button
          variant="secondary"
          className="flex-1 px-2"
          onClick={async () => {
            setCopied(await copyText(text));
          }}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? t("frontends.auth.codes.copied") : t("frontends.auth.codes.copy")}
        </Button>
        <Button variant="secondary" className="flex-1 px-2" onClick={download}>
          <Download aria-hidden="true" />
          {t("frontends.auth.codes.download")}
        </Button>
        <Button variant="secondary" className="flex-1 px-2" onClick={() => globalThis.print()}>
          <Printer aria-hidden="true" />
          {t("frontends.auth.codes.print")}
        </Button>
      </div>
      <NoticeCard variant="band" status="warning" title={t("frontends.auth.codes.warningTitle")} className="print:hidden">
        {t("frontends.auth.codes.warning")}
      </NoticeCard>
      <form className="flex flex-col gap-4.5 print:hidden" onSubmit={submit} noValidate>
        <TextField
          label={t("frontends.auth.codes.confirm")}
          description={t("frontends.auth.codes.hint")}
          value={typed}
          onValueChange={setTyped}
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          error={failureText(t, failure)}
        />
        <Button type="submit" disabled={!known || pending} data-pending={pending ? "" : undefined} pendingAnnouncement={t("common.working")} className="w-full">
          {t("frontends.auth.continue")}
        </Button>
      </form>
    </AuthPage>
  );
}

export function UnlockScreen({ variant, onUnlock, onUseCode, now }: UnlockScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<AuthFailure>();
  const wait = useWait(now);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password || pending || wait.left > 0) return;
    setPending(true);
    setFailure(undefined);
    const result = await onUnlock(password);
    setPending(false);
    setFailure(result);
    if (result?.retryAfter) wait.start(result.retryAfter);
    else wait.clear();
  };
  const error = failureText(t, failure);
  return (
    <AuthPage labelledBy={id} title={t(`frontends.auth.unlock.title.${variant}`)} intro={failure ? undefined : t(`frontends.auth.unlock.intro.${variant}`)}>
      <form className="flex flex-col gap-4.5" onSubmit={submit} noValidate>
        <SecretField
          label={t("frontends.auth.fields.password")}
          toggleLabel={t("frontends.auth.fields.show")}
          value={password}
          onValueChange={setPassword}
          autoComplete="current-password"
          error={error}
          invalid={error ? true : undefined}
          required
        />
        <RateLimit left={wait.left} />
        <Button type="submit" disabled={!password || pending || wait.left > 0} data-pending={pending ? "" : undefined} pendingAnnouncement={t("common.working")} className="w-full">
          {wait.left > 0 ? t("frontends.auth.unlock.waiting", { time: countdown(wait.left) }) : t("frontends.auth.unlock.submit")}
        </Button>
        <Button variant="ghost" onClick={onUseCode} className="w-full text-select-ink">
          {t("frontends.auth.unlock.useCode")}
        </Button>
      </form>
    </AuthPage>
  );
}

export function RecoveryScreen({ minPassword, onSubmit, onBack, now }: RecoveryScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<AuthFailure>();
  const wait = useWait(now);
  const same = password === repeat;
  const ready = code.trim().length > 0 && [...password].length >= minPassword && same && !pending && wait.left === 0;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setPending(true);
    setFailure(undefined);
    const result = await onSubmit(code, password);
    setPending(false);
    setFailure(result);
    if (result?.retryAfter) wait.start(result.retryAfter);
    else wait.clear();
  };
  const error = failureText(t, failure);
  const toggle = t("frontends.auth.fields.show");
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.recovery.title")} intro={t("frontends.auth.recovery.intro")}>
      <form className="flex flex-col gap-4.5" onSubmit={submit} noValidate>
        <TextField
          label={t("frontends.auth.recovery.code")}
          value={code}
          onValueChange={setCode}
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          error={failure?.kind === "wrong-code" ? error : undefined}
          required
        />
        <div className="flex flex-col gap-1.5">
          <SecretField label={t("frontends.auth.recovery.newPassword")} toggleLabel={toggle} value={password} onValueChange={setPassword} autoComplete="new-password" required />
          <Meter password={password} min={minPassword} />
        </div>
        <SecretField
          label={t("frontends.auth.recovery.repeat")}
          toggleLabel={toggle}
          value={repeat}
          onValueChange={setRepeat}
          autoComplete="new-password"
          error={repeat && !same ? t("frontends.auth.errors.mismatch") : undefined}
          invalid={repeat ? !same : undefined}
          required
        />
        {error && failure?.kind !== "wrong-code" ? <InlineNotice tone="error">{error}</InlineNotice> : null}
        <RateLimit left={wait.left} />
        <Button type="submit" disabled={!ready} data-pending={pending ? "" : undefined} pendingAnnouncement={t("common.working")} className="w-full">
          {wait.left > 0 ? t("frontends.auth.unlock.waiting", { time: countdown(wait.left) }) : t("frontends.auth.recovery.submit")}
        </Button>
        <Button variant="ghost" onClick={onBack} className="w-full text-select-ink">
          {t("frontends.auth.recovery.back")}
        </Button>
      </form>
    </AuthPage>
  );
}

export function SetupBusyScreen({ from, startedAt, expiresAt }: SetupBusyScreenProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const language = i18n.resolvedLanguage;
  return (
    <AuthPage
      labelledBy={id}
      title={t(from ? "frontends.auth.busy.title" : "frontends.auth.busy.localTitle")}
      intro={from ? t("frontends.auth.busy.intro", { time: clock(startedAt, language), from }) : t("frontends.auth.busy.localIntro")}
    >
      {from && expiresAt ? <ClaimLine>{t("frontends.auth.busy.deadline", { time: clock(expiresAt, language) })}</ClaimLine> : null}
      <p className="text-sm leading-[1.45] text-muted">{t("frontends.auth.restartHelp")}</p>
    </AuthPage>
  );
}

export function SetupExpiredScreen({ onReload }: SetupExpiredScreenProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <AuthPage labelledBy={id} title={t("frontends.auth.expired.title")} intro={t("frontends.auth.expired.intro")}>
      <p className="text-sm leading-[1.45] text-muted">{t("frontends.auth.restartHelp")}</p>
      <Button variant="secondary" onClick={onReload} className="w-full">
        {t("frontends.auth.expired.reload")}
      </Button>
    </AuthPage>
  );
}
