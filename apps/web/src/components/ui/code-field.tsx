import { Input } from "@ui-sdk/react/input";
import type { ComponentProps } from "react";
import { FormField, type FieldChromeProps } from "./form-field";
import { cn } from "@/lib/utils";

export type CodeFieldProps = Omit<ComponentProps<typeof Input>, "value" | "defaultValue" | "onValueChange" | "maxLength"> &
  FieldChromeProps & {
    value: string;
    onValueChange: (value: string) => void;
    length?: number;
  };

/** A numeric one-time code: one real input over a box per digit, so paste, autofill and screen readers see a single field. */
export function CodeField({ label, description, error, invalid, validationMessages, fieldClassName, className, value, onValueChange, length = 6, disabled, name, ...props }: CodeFieldProps) {
  const digits = [...value.slice(0, length)];
  return (
    <FormField label={label} description={description} error={error} invalid={invalid} validationMessages={validationMessages} disabled={disabled} name={name} className={fieldClassName}>
      <div className="group relative">
        <div aria-hidden="true" className="flex gap-2">
          {Array.from({ length }, (_, i) => (
            <span
              key={i}
              className={cn(
                "flex h-11 min-w-0 flex-1 items-center justify-center rounded-md border border-field bg-field-bg font-mono text-lg font-semibold text-fg",
                "group-has-[[aria-invalid=true]]:border-red-ink",
                i === Math.min(digits.length, length - 1) && "group-has-[input:focus-visible]:border-[1.5px] group-has-[input:focus-visible]:border-select",
                disabled && "bg-surface text-muted",
              )}
            >
              {digits[i] ?? ""}
            </span>
          ))}
        </div>
        <Input
          value={value}
          onValueChange={(next: string) => onValueChange(next.replace(/\D/g, "").slice(0, length))}
          inputMode="numeric"
          autoComplete="one-time-code"
          spellCheck={false}
          maxLength={length}
          disabled={disabled}
          className={cn("absolute inset-0 size-full cursor-text appearance-none rounded-md bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent", className)}
          {...props}
        />
      </div>
    </FormField>
  );
}
