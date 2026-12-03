import { Select as SelectPrimitive, SelectContent, SelectGroup, SelectGroupLabel, SelectItem, SelectItemIndicator, SelectItemText, SelectSeparator, SelectTrigger, SelectValue, type SelectProps as SelectPrimitiveProps } from "@ui-sdk/react/select";
import { Check, ChevronDown } from "lucide-react";
import { fieldBoxSelf, type BoxDataProps, type DistributiveOmit } from "./field-box";
import { popupItem, popupSurface } from "./overlay-surface";
import { FormField, type FieldChromeProps } from "./form-field";
import { cn } from "@/lib/utils";

export type SelectOption = { value: string; label: string; disabled?: boolean };
export type SelectOptionGroup = { label: string; options: SelectOption[] };

export type SelectProps = DistributiveOmit<Extract<SelectPrimitiveProps<string, false>, { multiple?: false }>, "children" | "multiple" | "className"> &
  FieldChromeProps & {
    options: SelectOption[];
    groups?: SelectOptionGroup[];
    "aria-label"?: string;
    className?: string;
    boxProps?: BoxDataProps;
  };

function SelectOptionItem({ option }: { option: SelectOption }) {
  return (
    <SelectItem value={option.value} label={option.label} disabled={option.disabled} className={cn(popupItem, "justify-between")}>
      <SelectItemText className="min-w-0 flex-1 truncate">{option.label}</SelectItemText>
      <SelectItemIndicator>
        <Check aria-hidden="true" className="size-4 shrink-0" />
      </SelectItemIndicator>
    </SelectItem>
  );
}

export function Select({ options, groups = [], label, description, error, invalid, validationMessages, "aria-label": ariaLabel, className, boxProps, fieldClassName, disabled, name, ...props }: SelectProps) {
  return (
    <FormField label={label} description={description} error={error} invalid={invalid} validationMessages={validationMessages} disabled={disabled} name={name} className={fieldClassName}>
      <SelectPrimitive multiple={false} disabled={disabled} {...props}>
        <SelectTrigger
          aria-label={ariaLabel}
          {...boxProps}
          className={cn(
            "flex h-9 w-full cursor-pointer items-center gap-2 pr-2.5 pl-3 text-left text-base data-open:border-[1.5px] data-open:border-select forced-colors:data-open:border-2 forced-colors:data-open:border-[Highlight]",
            fieldBoxSelf,
            className,
          )}
        >
          <SelectValue className="min-w-0 flex-1 truncate data-placeholder:text-muted" />
          <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
        </SelectTrigger>
        <SelectContent className={cn(popupSurface, "max-h-(--available-height) overflow-y-auto")}>
          {options.map((option) => (
            <SelectOptionItem key={option.value} option={option} />
          ))}
          {groups.map((group, index) => (
            <SelectGroup key={group.label}>
              {index > 0 || options.length > 0 ? <SelectSeparator className="mx-1 my-1 h-px bg-line" /> : null}
              <SelectGroupLabel className="px-2 pt-1 pb-0.5 text-xs leading-[1.4] font-bold tracking-wide text-muted">{group.label}</SelectGroupLabel>
              {group.options.map((option) => (
                <SelectOptionItem key={option.value} option={option} />
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </SelectPrimitive>
    </FormField>
  );
}
