import { Select } from "@/components/ui/select";
import type { PinRecipientGroup } from "./types";

const ANY = "__any__";

const toSelect = (value: string) => (value === "" ? ANY : value);
const fromSelect = (value: string | null) => (value === null || value === ANY ? "" : value);

export function RecipientSelect({ label, groups, value, disabled, onChange, className = "w-55" }: { label: string; groups: readonly PinRecipientGroup[]; value: string; disabled?: boolean; onChange: (value: string) => void; className?: string }) {
  const selectGroups = groups.map((group) => ({ label: group.label, options: group.options.map((option) => ({ value: toSelect(option.value), label: option.label })) }));
  return <Select aria-label={label} options={[]} groups={selectGroups} value={toSelect(value)} disabled={disabled} onValueChange={(next) => onChange(fromSelect(next))} className={className} fieldClassName={className} />;
}
