/** What a component dragged from the Libraries panel carries to the canvas (a drag between two frontends). */
export type ComponentDrag = { componentId: string; libraryId?: string };

export const COMPONENT_DRAG_TYPE = "application/x-paprika-component";

export const hasComponentDrag = (data: DataTransfer | null | undefined) => !!data && [...data.types].includes(COMPONENT_DRAG_TYPE);

export function writeComponentDrag(data: DataTransfer, drag: ComponentDrag) {
  data.setData(COMPONENT_DRAG_TYPE, JSON.stringify(drag));
  data.effectAllowed = "copy";
}

/** The component in a drop, or `null` when the drop carries none (or something malformed). */
export function readComponentDrag(data: DataTransfer | null | undefined): ComponentDrag | null {
  if (!hasComponentDrag(data)) return null;
  try {
    const value = JSON.parse(data?.getData(COMPONENT_DRAG_TYPE) ?? "") as Partial<ComponentDrag>;
    if (typeof value.componentId !== "string" || !value.componentId) return null;
    return typeof value.libraryId === "string" && value.libraryId ? { componentId: value.componentId, libraryId: value.libraryId } : { componentId: value.componentId };
  } catch {
    return null;
  }
}
