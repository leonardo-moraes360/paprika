import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SectionDivider, stackPlan } from "./section-divider";

describe("stackPlan", () => {
  const plan = stackPlan(
    { id: "a", height: 150, min: 92 },
    [
      { id: "b", height: 140, min: 92 },
      { id: "c", height: 60, min: 60 },
      { id: "d", height: 200, min: 92 },
    ],
    400,
  );

  it("grows the section above and takes the height from the ones below, in order, down to their minimum", () => {
    expect(plan.sizes(170)).toEqual({ a: 170, b: 120 });
    expect(plan.sizes(250)).toEqual({ a: 250, b: 92, d: 148 });
    expect(plan.sizes(400)).toEqual({ a: 400, b: 92, d: 92 });
  });

  it("shrinks only the section above", () => {
    expect(plan.sizes(100)).toEqual({ a: 100 });
  });

  it("never lets the maximum fall under the minimum", () => {
    expect(stackPlan({ id: "a", height: 80, min: 80 }, [], 40).max).toBe(80);
  });
});

function Harness(props: {
  onSizesCommit?: (sizes: Record<string, number>) => void;
  onReset?: () => void;
}) {
  return (
    <div>
      <div id="a" />
      <SectionDivider
        controls="a"
        aria-label="Resize"
        begin={() =>
          stackPlan(
            { id: "a", height: 150, min: 92 },
            [{ id: "b", height: 140, min: 92 }],
            400,
          )
        }
        {...props}
      />
      <div id="b" />
    </div>
  );
}

async function drag(
  divider: HTMLElement,
  to: number,
  end: "up" | "escape" = "up",
) {
  await act(async () => {
    fireEvent.pointerDown(divider, {
      button: 0,
      pointerId: 1,
      clientY: 100,
      clientX: 10,
    });
    fireEvent.pointerMove(divider, {
      pointerId: 1,
      clientY: 110,
      clientX: 10,
      buttons: 1,
    });
    fireEvent.pointerMove(divider, {
      pointerId: 1,
      clientY: 100 + to,
      clientX: 10,
      buttons: 1,
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  await act(async () => {
    if (end === "escape")
      fireEvent.keyDown(divider.ownerDocument, { key: "Escape" });
    else
      fireEvent.pointerUp(divider, {
        pointerId: 1,
        clientY: 100 + to,
        clientX: 10,
      });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("SectionDivider", () => {
  it("is a horizontal separator in the tab order that says the height of the section it controls", async () => {
    render(<Harness />);
    const divider = screen.getByRole("separator", { name: "Resize" });
    expect(divider).toHaveAttribute("tabindex", "0");
    expect(divider).toHaveAttribute("aria-orientation", "horizontal");
    expect(divider).toHaveAttribute("aria-controls", "a");
    act(() => divider.focus());
    expect(divider).toHaveAttribute("aria-valuenow", "150");
    expect(divider).toHaveAttribute("aria-valuemin", "92");
    expect(divider).toHaveAttribute("aria-valuemax", "400");
  });

  it("writes the sizes as CSS variables while dragging and commits them once on release", async () => {
    const onSizesCommit = vi.fn();
    render(<Harness onSizesCommit={onSizesCommit} />);
    const divider = screen.getByRole("separator", { name: "Resize" });
    await drag(divider, 60);
    expect(onSizesCommit).toHaveBeenCalledTimes(1);
    expect(onSizesCommit).toHaveBeenCalledWith({ a: 210, b: 92 });
    expect(
      document.getElementById("a")?.style.getPropertyValue("--section-size"),
    ).toBe("210px");
    expect(document.getElementById("b")).toHaveAttribute("data-sized");
  });

  it("puts everything back when Escape cancels the drag", async () => {
    const onSizesCommit = vi.fn();
    render(<Harness onSizesCommit={onSizesCommit} />);
    const divider = screen.getByRole("separator", { name: "Resize" });
    await drag(divider, 60, "escape");
    expect(onSizesCommit).not.toHaveBeenCalled();
    expect(
      document.getElementById("a")?.style.getPropertyValue("--section-size"),
    ).toBe("");
    expect(document.getElementById("a")).not.toHaveAttribute("data-sized");
  });

  it("goes back to the content height on a double click or Enter", async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    render(<Harness onReset={onReset} />);
    const divider = screen.getByRole("separator", { name: "Resize" });
    await user.dblClick(divider);
    expect(onReset).toHaveBeenCalledTimes(1);
    act(() => divider.focus());
    await user.keyboard("{Enter}");
    expect(onReset).toHaveBeenCalledTimes(2);
  });

  it("moves 8 px with an arrow, 40 px with Shift and goes to the ends with Home and End", async () => {
    const user = userEvent.setup();
    const onSizesCommit = vi.fn();
    render(<Harness onSizesCommit={onSizesCommit} />);
    act(() => screen.getByRole("separator", { name: "Resize" }).focus());
    await user.keyboard("{ArrowDown}{Shift>}{ArrowUp}{/Shift}{Home}{End}");
    expect(onSizesCommit.mock.calls.map(([sizes]) => sizes.a)).toEqual([
      158, 110, 92, 400,
    ]);
  });
});
