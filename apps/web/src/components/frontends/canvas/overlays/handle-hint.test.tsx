import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  axisCursor,
  cornerCursor,
  HINT_DELAY_MS,
  resizeCursor,
  useHandleHint,
} from "./handle-hint";

describe("resize cursors", () => {
  it("picks the arrow closest to the direction, whatever the turn", () => {
    expect(resizeCursor(0)).toBe("ew-resize");
    expect(resizeCursor(44)).toBe("nwse-resize");
    expect(resizeCursor(90)).toBe("ns-resize");
    expect(resizeCursor(-45)).toBe("nesw-resize");
    expect(resizeCursor(200)).toBe("ew-resize");
  });

  it("follows the node's rotation for corners and spacing axes", () => {
    expect(cornerCursor("se", 0)).toBe("nwse-resize");
    expect(cornerCursor("ne", 0)).toBe("nesw-resize");
    expect(cornerCursor("se", 45)).toBe("ns-resize");
    expect(cornerCursor("nw", 90)).toBe("nesw-resize");
    expect(axisCursor("x", 0)).toBe("ew-resize");
    expect(axisCursor("y", 0)).toBe("ns-resize");
    expect(axisCursor("x", 90)).toBe("ns-resize");
  });
});

function Probe() {
  const { hint, bind } = useHandleHint();
  return (
    <div>
      <button type="button" data-testid="a" {...bind("a")} />
      <button type="button" data-testid="b" {...bind("b")} />
      <output data-testid="hint">{hint ?? ""}</output>
    </div>
  );
}

describe("useHandleHint", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("shows the hovered handle after the delay and hides it on leave", () => {
    const r = render(<Probe />);
    fireEvent.pointerEnter(r.getByTestId("a"), { pointerType: "mouse" });
    expect(r.getByTestId("hint").textContent).toBe("");
    act(() => void vi.advanceTimersByTime(HINT_DELAY_MS));
    expect(r.getByTestId("hint").textContent).toBe("a");
    fireEvent.pointerLeave(r.getByTestId("a"));
    expect(r.getByTestId("hint").textContent).toBe("");
  });

  it("a leave before the delay shows nothing", () => {
    const r = render(<Probe />);
    fireEvent.pointerEnter(r.getByTestId("a"), { pointerType: "mouse" });
    fireEvent.pointerLeave(r.getByTestId("a"));
    act(() => void vi.advanceTimersByTime(HINT_DELAY_MS * 2));
    expect(r.getByTestId("hint").textContent).toBe("");
  });

  it("a press shows it at once and keeps it while held, even off the handle", () => {
    const r = render(<Probe />);
    fireEvent.pointerEnter(r.getByTestId("b"), { pointerType: "touch" });
    act(() => void vi.advanceTimersByTime(HINT_DELAY_MS));
    expect(r.getByTestId("hint").textContent).toBe("");
    fireEvent.pointerDown(r.getByTestId("b"));
    expect(r.getByTestId("hint").textContent).toBe("b");
    fireEvent.pointerLeave(r.getByTestId("b"));
    expect(r.getByTestId("hint").textContent).toBe("b");
    fireEvent.pointerUp(window);
    expect(r.getByTestId("hint").textContent).toBe("");
  });
});
