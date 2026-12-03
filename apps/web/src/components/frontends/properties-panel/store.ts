import type { Store } from "@tanstack/react-store";
import { createRegion } from "../_shared";

export type PropertiesPanelState = {
  open: Record<string, boolean>;
  sizes: Record<string, number>;
};

export type PropertiesPanelActions = {
  setSectionOpen: (id: string, open: boolean) => void;
  hydrate: (open: Record<string, boolean>) => void;
  setSectionSizes: (sizes: Record<string, number>) => void;
  resetSectionSize: (id: string) => void;
  hydrateSizes: (sizes: Record<string, number>) => void;
};

export const PropertiesPanelRegion = createRegion<PropertiesPanelState, PropertiesPanelActions>("PropertiesPanel", ({ setState }) => ({
  setSectionOpen: (id, open) => setState((s) => (s.open[id] === open ? s : { ...s, open: { ...s.open, [id]: open } })),
  hydrate: (open) => setState((s) => ({ ...s, open: { ...open, ...s.open } })),
  setSectionSizes: (sizes) => setState((s) => ({ ...s, sizes: { ...s.sizes, ...sizes } })),
  resetSectionSize: (id) =>
    setState((s) => {
      if (s.sizes[id] === undefined) return s;
      const { [id]: _removed, ...sizes } = s.sizes;
      return { ...s, sizes };
    }),
  hydrateSizes: (sizes) => setState((s) => ({ ...s, sizes: { ...sizes, ...s.sizes } })),
}));

export type PropertiesPanelStore = Store<PropertiesPanelState, PropertiesPanelActions>;

export const initialPropertiesPanelState = (open: Record<string, boolean> = {}, sizes: Record<string, number> = {}): PropertiesPanelState => ({ open, sizes });

export const isOpenMap = (value: unknown): value is Record<string, boolean> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((item) => typeof item === "boolean");

export const isSizeMap = (value: unknown): value is Record<string, number> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((item) => typeof item === "number" && Number.isFinite(item) && item > 0);
