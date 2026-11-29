import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import "@/i18n";
import { FollowChip } from "./index";

describe("FollowChip", () => {
  it("says who is followed and the tool, and Stop calls back", async () => {
    const onStop = vi.fn();
    render(<FollowChip name="claude" tone="agent-1" tool="update_nodes" idle={false} onStop={onStop} />);
    const chip = screen.getByRole("status");
    expect(chip).toHaveTextContent("Following claude");
    expect(chip).toHaveTextContent("update_nodes");
    await userEvent.setup().click(screen.getByRole("button", { name: "Stop following claude" }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("idle: says the agent is idle and keeps Stop", () => {
    render(<FollowChip name="claude" tone="agent-2" tool="update_nodes" idle onStop={vi.fn()} />);
    const chip = screen.getByRole("status");
    expect(chip).toHaveAttribute("data-idle", "true");
    expect(chip).toHaveTextContent("claude is idle · waiting");
    expect(chip).not.toHaveTextContent("update_nodes");
    expect(screen.getByRole("button", { name: "Stop following claude" })).toBeInTheDocument();
  });
});
