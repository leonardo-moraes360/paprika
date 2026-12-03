import type { UpdateInstall, UpdateLock, VersionInfo } from "@/components/frontends/update-notice";
import type { ServerVersion } from "@/data/queries/version";

const installs = new Set<UpdateInstall>(["compose", "image", "source"]);
const locks = new Set<UpdateLock>(["", "env", "dev"]);

export function toVersionInfo(status: ServerVersion | undefined): VersionInfo | undefined {
  if (!status || typeof status.version !== "string" || !status.version) return undefined;
  const install = installs.has(status.install as UpdateInstall) ? (status.install as UpdateInstall) : "source";
  const locked = locks.has(status.check?.locked as UpdateLock) ? (status.check.locked as UpdateLock) : "dev";
  const checkedAt = status.checkedAt ? Date.parse(status.checkedAt) : Number.NaN;
  const latest = status.latest && typeof status.latest.version === "string" && /^https:\/\/github\.com\//.test(status.latest.url) ? { version: status.latest.version, url: status.latest.url } : undefined;
  return {
    version: status.version,
    install,
    enabled: status.check?.enabled === true,
    locked,
    ...(latest ? { latest } : {}),
    ...(Number.isFinite(checkedAt) ? { checkedAt } : {}),
    ...(status.error ? { error: status.error } : {}),
    updateAvailable: status.updateAvailable === true && latest !== undefined,
  };
}
