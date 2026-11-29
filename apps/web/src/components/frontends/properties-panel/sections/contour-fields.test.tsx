import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { applyOps, createDocument, type Document, type Op } from "@paprika/core";
import { describe, expect, it, vi } from "vitest";
import "@/i18n";
import { PropertiesPanel, type PickNode, type PropertiesPanelProps } from "../index";

const STAR = "M50 0L61 35L98 35L68 57L79 91L50 70L21 91L32 57L2 35L39 35Z";
const SQUARE = "M0 0L10 0L10 10L0 10Z";

function buildDocument(frame: Record<string, unknown> = {}): Document {
  const ops: Op[] = [
    { op: "create", node: { type: "page", id: "p1", name: "Cover" } },
    { op: "create", parentId: "p1", node: { type: "frame", id: "f1", name: "Badge", x: 0, y: 0, width: 200, height: 100, fill: "rgb(26, 31, 49)", radius: 12, ...frame } as never },
    { op: "create", parentId: "p1", node: { type: "path", id: "p", name: "Square", x: 300, y: 0, width: 10, height: 10, d: SQUARE, fill: "#111111", fillRule: "evenodd" } },
    { op: "create", parentId: "p1", node: { type: "rect", id: "r", name: "Box", x: 400, y: 0, width: 10, height: 10 } },
  ];
  return applyOps(createDocument("Studio", "doc1"), ops).doc;
}

const starred = { contour: "path", contourPath: { d: STAR, viewBox: [0, 0, 100, 100] } };

function setup(doc: Document, rest: Partial<PropertiesPanelProps> = {}) {
  const handlers = { onApply: vi.fn(), onSelect: vi.fn(), onError: vi.fn() };
  const view = render(<PropertiesPanel doc={doc} node={doc.nodes.f1 ?? null} selected={["f1"]} {...handlers} {...rest} />);
  return { ...handlers, ...view };
}

const contour = (name: string) => screen.getByRole("radio", { name });

describe("the contour of a frame", () => {
  it("starts on Rectangle and switches to Ellipse in one step, hiding the radius with a note", async () => {
    const user = userEvent.setup();
    const { onApply } = setup(buildDocument());
    expect(screen.getByRole("group", { name: "Contour" })).toBeInTheDocument();
    expect(contour("Rectangle")).toBeChecked();
    expect(screen.getByRole("textbox", { name: "Radius" })).toBeInTheDocument();
    await user.click(contour("Ellipse"));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith([{ op: "update", id: "f1", props: { contour: "ellipse" } }], "contour");
  });

  it("on an ellipse, hides the radius (the value stays) and says why", () => {
    setup(buildDocument({ contour: "ellipse" }));
    expect(contour("Ellipse")).toBeChecked();
    expect(screen.queryByRole("textbox", { name: "Radius" })).not.toBeInTheDocument();
    expect(screen.getByText("An ellipse ignores the radius: the oval fills the whole box.")).toBeInTheDocument();
  });

  it("keeps Path reachable but inert, with a hint, when the frame has no path contour yet", async () => {
    const user = userEvent.setup();
    const { onApply } = setup(buildDocument());
    const path = contour("Path");
    expect(path).toHaveAttribute("aria-disabled", "true");
    expect(path).toHaveAccessibleDescription("Convert a path into a frame first");
    await user.click(path);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("goes back to Rectangle by clearing contour only, so the stored contourPath comes back with Path", async () => {
    const user = userEvent.setup();
    const { onApply } = setup(buildDocument(starred));
    await user.click(contour("Rectangle"));
    expect(onApply).toHaveBeenCalledWith([{ op: "update", id: "f1", props: { contour: null } }], "contour");
  });

  it("offers Path again on a frame that kept its contourPath under a rectangle contour", async () => {
    const user = userEvent.setup();
    const { onApply } = setup(buildDocument({ ...starred, contour: "rect" }));
    expect(contour("Path")).not.toHaveAttribute("aria-disabled");
    await user.click(contour("Path"));
    expect(onApply).toHaveBeenCalledWith([{ op: "update", id: "f1", props: { contour: "path" } }], "contour");
  });

  it("on a path contour, shows its summary, hides the radius and disables the conic gradient", () => {
    setup(buildDocument(starred));
    expect(contour("Path")).toBeChecked();
    expect(screen.getByRole("img", { name: "Contour preview" })).toBeInTheDocument();
    expect(screen.getByText("11 segments · nonzero")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Radius" })).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Conic" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Radial" })).toBeEnabled();
    expect(screen.getByText("Shadow and conic gradient don't apply to a path contour.")).toBeInTheDocument();
  });

  it("replaces the contour with a path picked on the canvas, in one step, fitted to the frame", async () => {
    const user = userEvent.setup();
    let taken: ((id: string | null) => boolean) | undefined;
    const pickNode: PickNode = { begin: vi.fn((onNode) => (taken = onNode)), cancel: vi.fn(), active: false };
    const { onApply, onError } = setup(buildDocument(starred), { pickNode });
    await user.click(screen.getByRole("button", { name: "Replace with selected path…" }));
    expect(pickNode.begin).toHaveBeenCalledTimes(1);
    expect(taken!("r")).toBe(false);
    expect(onError).toHaveBeenCalledWith("That is not a path: click a path on the canvas, or press Esc.");
    expect(taken!(null)).toBe(false);
    expect(onApply).not.toHaveBeenCalled();
    expect(taken!("p")).toBe(true);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(
      [{ op: "update", id: "f1", props: { contour: "path", contourPath: { d: SQUARE, viewBox: [-5, 0, 20, 10], fillRule: "evenodd", strokeCap: "round", strokeJoin: "round" } } }],
      "replace contour",
    );
  });

  it("while picking, says what to do and lets the person cancel", async () => {
    const user = userEvent.setup();
    const pickNode: PickNode = { begin: vi.fn(), cancel: vi.fn(), active: true };
    setup(buildDocument(starred), { pickNode });
    expect(screen.getByText("Click a path on the canvas. Esc cancels.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(pickNode.cancel).toHaveBeenCalled();
  });

  it("shows no contour control on a rectangle", () => {
    const doc = buildDocument();
    render(<PropertiesPanel doc={doc} node={doc.nodes.r!} selected={["r"]} onApply={vi.fn()} onSelect={vi.fn()} />);
    expect(screen.queryByRole("group", { name: "Contour" })).not.toBeInTheDocument();
  });
});
