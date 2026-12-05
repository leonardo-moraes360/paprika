import { Check, Copy } from "lucide-react";
import { useMemo, useState } from "react";
import { encode } from "uqr";
import { Button } from "@/components/ui/button";
import { CodeField } from "@/components/ui/code-field";
import { QrCode } from "@/components/ui/qr-code";
import { copyText } from "@/lib/copy-text";

export type TwoFactorPairingLabels = { qr: string; scan: string; byHand: string; copy: string; copied: string; code: string; codeHint: string };

/** Groups of four, as authenticator apps show a key typed by hand. */
export const spacedSecret = (secret: string) => secret.replace(/(.{4})(?=.)/g, "$1 ");

/** The QR, the key typed by hand and the code that proves the app has it; the first setup and Settings › Security both pair with it. */
export function TwoFactorPairing({
  secret,
  uri,
  code,
  onCodeChange,
  error,
  labels,
}: {
  secret?: string;
  uri?: string;
  code: string;
  onCodeChange: (code: string) => void;
  error?: string;
  labels: TwoFactorPairingLabels;
}) {
  const [copied, setCopied] = useState(false);
  const modules = useMemo(() => (uri ? encode(uri, { ecc: "M", border: 2 }).data : null), [uri]);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-3.5">
        {modules ? <QrCode modules={modules} label={labels.qr} size={136} /> : <div aria-hidden="true" className="size-34 shrink-0 rounded-lg bg-surface" />}
        <ol className="flex min-w-0 flex-col gap-2 text-xs leading-[1.45] text-muted">
          <li>{labels.scan}</li>
          <li className="flex flex-col gap-1.5">
            {labels.byHand}
            <code className="font-mono text-xs font-semibold break-all text-fg">{secret ? spacedSecret(secret) : ""}</code>
            <Button variant="ghost" size="sm" disabled={!secret} className="self-start px-0 text-select-ink" onClick={async () => setCopied(secret ? await copyText(secret) : false)}>
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? labels.copied : labels.copy}
            </Button>
          </li>
        </ol>
      </div>
      <CodeField label={labels.code} description={labels.codeHint} value={code} onValueChange={onCodeChange} error={error} invalid={error ? true : undefined} />
    </div>
  );
}
