import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  use,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import {
  SectionDivider,
  sectionMinSize,
  sectionSizeVar,
  stackPlan,
  type SectionMeasure,
} from "@/components/ui/section-divider";
import { usePlacedOpen, useReorderMotion } from "@/lib/use-reorder-motion";
import { cn } from "@/lib/utils";
import { PropertiesPanelRegion } from "./store";

type Owner = { id: string; open: boolean; placed: boolean };

type SlotContextValue = {
  register: (owner: Owner) => () => void;
  domId: (id: string) => string;
};

const SlotContext = createContext<SlotContextValue | null>(null);

export function useSectionSlot(id: string, open: boolean) {
  const slot = use(SlotContext);
  const placedOpen = usePlacedOpen(open);
  useLayoutEffect(
    () => slot?.register({ id, open, placed: placedOpen }),
    [slot, id, open, placedOpen],
  );
  return slot ? slot.domId(id) : undefined;
}

type Item = { key: string; element: ReactElement };

function flatten(children: ReactNode, prefix = ""): Item[] {
  const items: Item[] = [];
  Children.forEach(children, (child, index) => {
    if (!isValidElement(child)) return;
    const key = `${prefix}${child.key ?? index}`;
    if (child.type === Fragment)
      items.push(
        ...flatten(
          (child.props as { children?: ReactNode }).children,
          `${key}/`,
        ),
      );
    else items.push({ key, element: child });
  });
  return items;
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

export function SectionList({
  children,
  className,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  const { t } = useTranslation();
  const prefix = useId();
  const sizes = PropertiesPanelRegion.useRegion((s) => s.sizes);
  const actions = PropertiesPanelRegion.useRegionActions();
  const [owners, setOwners] = useState<Record<string, Owner>>({});
  const root = useRef<HTMLDivElement>(null);
  const items = flatten(children);

  const slots = useMemo(() => {
    const byKey = new Map<string, SlotContextValue>();
    return (key: string) => {
      let value = byKey.get(key);
      if (!value) {
        value = {
          domId: (id) => `${prefix}section-${id}`,
          register: (owner) => {
            setOwners((current) =>
              current[key]?.id === owner.id &&
              current[key]?.open === owner.open &&
              current[key]?.placed === owner.placed
                ? current
                : { ...current, [key]: owner },
            );
            return () =>
              setOwners((current) => {
                if (current[key]?.id !== owner.id) return current;
                const { [key]: _gone, ...next } = current;
                return next;
              });
          },
        };
        byKey.set(key, value);
      }
      return value;
    };
  }, [prefix]);

  const isOpen = (key: string) => owners[key]?.placed !== false;
  const ordered = [
    ...items.filter((item) => isOpen(item.key)),
    ...items.filter((item) => !isOpen(item.key)),
  ];
  const orderKey = ordered.map((item) => item.key).join("|");
  const ownersKey = Object.entries(owners)
    .map(([key, owner]) => `${key}=${owner.id}`)
    .sort((a, b) => a.localeCompare(b))
    .join("|");

  useReorderMotion(root, orderKey, ownersKey);

  const measure =
    (index: number): (() => ReturnType<typeof stackPlan> | null) =>
    () => {
      const list = root.current;
      if (!list) return null;
      const doc = list.ownerDocument;
      const sections: SectionMeasure[] = [];
      for (const item of ordered.slice(index)) {
        const owner = owners[item.key];
        if (!owner?.open) continue;
        const el = doc.getElementById(`${prefix}section-${owner.id}`);
        if (!el) continue;
        const height = el.getBoundingClientRect().height;
        sections.push({
          id: el.id,
          height,
          min: Math.min(sectionMinSize, height),
        });
      }
      const [above, ...below] = sections;
      if (!above) return null;
      const aboveEl = doc.getElementById(above.id);
      const viewport = aboveEl ? scrollParent(aboveEl) : null;
      const top = aboveEl?.getBoundingClientRect().top ?? 0;
      const bottom =
        viewport?.getBoundingClientRect().bottom ?? top + above.height;
      return stackPlan(above, below, bottom - top);
    };

  const toSectionIds = (domSizes: Record<string, number>) => {
    const out: Record<string, number> = {};
    const start = `${prefix}section-`;
    for (const [domId, size] of Object.entries(domSizes))
      if (domId.startsWith(start)) out[domId.slice(start.length)] = size;
    return out;
  };

  return (
    <div ref={root} className={cn("flex flex-col", className)} {...rest}>
      {ordered.map((item, index) => {
        const id = owners[item.key]?.id;
        const sectionOpen = id !== undefined && owners[item.key]?.open === true;
        const size = sectionOpen ? sizes[id] : undefined;
        const next = ordered[index + 1];
        const style =
          size === undefined
            ? undefined
            : ({ [sectionSizeVar]: `${size}px` } as CSSProperties);
        return (
          <Fragment key={item.key}>
            <div
              data-section-slot={item.key}
              data-motion-key={item.key}
              id={id === undefined ? undefined : `${prefix}section-${id}`}
              data-sized={size === undefined ? undefined : ""}
              style={style}
              className="group/section flex min-h-0 shrink-0 flex-col data-sized:h-(--section-size)"
            >
              <SlotContext value={slots(item.key)}>{item.element}</SlotContext>
            </div>
            {sectionOpen && next ? (
              <SectionDivider
                controls={`${prefix}section-${id}`}
                aria-label={t("frontends.propertiesPanel.resizeSection")}
                aria-labelledby={`${prefix}divider-${id} ${prefix}section-${id}-title`}
                id={`${prefix}divider-${id}`}
                begin={measure(index)}
                onSizesCommit={(next) =>
                  actions.setSectionSizes(toSectionIds(next))
                }
                onReset={() => actions.resetSectionSize(id as string)}
              />
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
