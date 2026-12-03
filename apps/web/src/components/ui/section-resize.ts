import { bindDrag, definePrimitive, dragThreshold } from "@ui-sdk/core";

export type SectionResizePlan = {
  value: number;
  min: number;
  max: number;
  sizes: (value: number) => Record<string, number>;
};

export type SectionResizeOptions = {
  begin?: () => SectionResizePlan | null;
  onSizesCommit?: (sizes: Record<string, number>) => void;
  onReset?: () => void;
  step?: number;
  largeStep?: number;
  disabled?: boolean;
};

export const sectionSizeVar = "--section-size";

const clamp = (value: number, min: number, max: number) =>
  Math.round(Math.min(max, Math.max(min, value)));

export const sectionResize = definePrimitive({
  name: "section-resize",
  options: {
    begin: "action",
    onSizesCommit: "callback",
    onReset: "callback",
    step: "number",
    largeStep: "number",
    disabled: "boolean",
  },
  state: (options: SectionResizeOptions) => ({
    now: 0,
    min: 0,
    max: 0,
    dragging: false,
    disabled: options.disabled ?? false,
  }),
  sync: (options) => ({ disabled: options.disabled ?? false }),
  api: (context) => {
    let stop: (() => void) | undefined;
    context.onDestroy(() => stop?.());

    const plan = () =>
      context.store.get().disabled
        ? null
        : (context.options().begin?.() ?? null);
    const show = (next: SectionResizePlan, value: number) =>
      context.store.set({
        now: Math.round(value),
        min: Math.round(next.min),
        max: Math.round(next.max),
      });

    const commit = (sizes: Record<string, number>) =>
      context.options().onSizesCommit?.(sizes);
    const reset = () => {
      if (!context.store.get().disabled) context.options().onReset?.();
    };

    return {
      measure() {
        const next = context.options().begin?.();
        if (next) show(next, next.value);
      },
      reset,
      keydown(event: KeyboardEvent) {
        if (event.key === "Enter") {
          event.preventDefault();
          reset();
          return;
        }
        const next = plan();
        if (!next) return;
        const { step = 8, largeStep = 40 } = context.options();
        const by = event.shiftKey ? largeStep : step;
        const target =
          event.key === "ArrowDown"
            ? next.value + by
            : event.key === "ArrowUp"
              ? next.value - by
              : event.key === "Home"
                ? next.min
                : event.key === "End"
                  ? next.max
                  : null;
        if (target === null) return;
        event.preventDefault();
        const value = clamp(target, next.min, next.max);
        show(next, value);
        if (value !== Math.round(next.value)) commit(next.sizes(value));
      },
      pointerdown(event: PointerEvent, el: HTMLElement) {
        if (event.button !== 0) return;
        const next = plan();
        if (!next) return;
        stop?.();
        const startY = event.clientY;
        const saved = new Map<
          HTMLElement,
          { size: string; sized: string | null }
        >();
        let last = Math.round(next.value);
        const write = (value: number) => {
          const sizes = next.sizes(value);
          for (const [target, original] of saved) {
            if (sizes[target.id] !== undefined) continue;
            target.style.setProperty(sectionSizeVar, original.size);
            if (original.sized === null) target.removeAttribute("data-sized");
          }
          for (const [id, size] of Object.entries(sizes)) {
            const target = el.ownerDocument.getElementById(id);
            if (!target) continue;
            if (!saved.has(target))
              saved.set(target, {
                size: target.style.getPropertyValue(sectionSizeVar),
                sized: target.getAttribute("data-sized"),
              });
            target.style.setProperty(sectionSizeVar, `${size}px`);
            target.setAttribute("data-sized", "");
          }
          return sizes;
        };
        const restore = () => {
          for (const [target, original] of saved) {
            target.style.setProperty(sectionSizeVar, original.size);
            if (original.sized === null) target.removeAttribute("data-sized");
          }
        };
        stop = bindDrag(el, event, {
          threshold: dragThreshold,
          cancelOnEscape: true,
          onStart: () => {
            context.store.set({ dragging: true });
            show(next, next.value);
          },
          onMove: ({ y }) => {
            last = clamp(next.value + y - startY, next.min, next.max);
            write(last);
            el.setAttribute("aria-valuenow", String(last));
          },
          onEnd: (_event, canceled) => {
            stop = undefined;
            const moved = context.store.get().dragging;
            context.store.set({ dragging: false });
            if (!moved) return;
            if (canceled || last === Math.round(next.value)) {
              restore();
              show(next, next.value);
              return;
            }
            const sizes = next.sizes(last);
            show(next, last);
            commit(sizes);
          },
        });
      },
    };
  },
  slots: (slot) => ({
    root: slot<{ controls: string }>({
      props: { controls: "string" },
      role: "separator",
      focus: "tab-stop",
      keys: ["ArrowUp", "ArrowDown", "Home", "End", "Enter"],
      attrs: (state, part) => ({
        tabindex: state.disabled ? undefined : "0",
        "aria-controls": part.props.controls,
        "aria-orientation": "horizontal",
        "aria-valuenow": String(state.now),
        "aria-valuemin": String(state.min),
        "aria-valuemax": String(state.max),
        "aria-disabled": state.disabled ? "true" : undefined,
        "data-dragging": state.dragging ? "" : undefined,
        "data-disabled": state.disabled ? "" : undefined,
      }),
      on: {
        keydown: (event, { api }) => api.keydown(event as KeyboardEvent),
        pointerdown: (event, { el, api }) => {
          if (el) api.pointerdown(event as PointerEvent, el);
        },
        dblclick: (_event, { api }) => api.reset(),
        focus: (_event, { api }) => api.measure(),
        pointerenter: (_event, { api }) => api.measure(),
      },
    }),
  }),
});
