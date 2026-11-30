import { Select, type SelectOption } from "@/components/ui/select";

export type ChoiceFieldProps = {
  label: string;
  value: string;
  options: readonly SelectOption[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  hideLabel?: boolean;
};

export function ChoiceField({ label, value, options, onValueChange, disabled, className, hideLabel }: ChoiceFieldProps) {
  return (
    <Select
      label={hideLabel ? undefined : label}
      aria-label={hideLabel ? label : undefined}
      value={value}
      options={[...options]}
      disabled={disabled}
      fieldClassName={className}
      onValueChange={(next) => {
        if (next !== null && next !== value) onValueChange(next);
      }}
    />
  );
}
