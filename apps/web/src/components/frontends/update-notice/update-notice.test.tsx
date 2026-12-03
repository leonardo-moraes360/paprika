import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AboutDialog } from "./about-dialog";
import { shownUpdate, updateCommands } from "./model";
import { UpdateDialog } from "./update-dialog";
import type { VersionInfo } from "./types";

const base: VersionInfo = { version: "0.1.0", install: "compose", enabled: false, locked: "", updateAvailable: false };
const available: VersionInfo = {
  ...base,
  enabled: true,
  latest: { version: "0.2.0", url: "https://github.com/leonardo-moraes360/paprika/releases/tag/v0.2.0" },
  checkedAt: Date.parse("2026-12-03T12:00:00Z"),
  updateAvailable: true,
};

describe("AboutDialog", () => {
  it("is off by default and turns the check on", async () => {
    const user = userEvent.setup();
    const onEnabledChange = vi.fn(() => Promise.resolve());
    render(<AboutDialog open onOpenChange={vi.fn()} info={base} onEnabledChange={onEnabledChange} onCheckNow={vi.fn(() => Promise.resolve())} />);
    const box = screen.getByRole("checkbox", { name: "Tell me when there is a new version" });
    expect(box).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "Check now" })).not.toBeInTheDocument();
    await user.click(box);
    expect(onEnabledChange).toHaveBeenCalledWith(true);
  });

  it("locks the box when the environment or a dev build decides", () => {
    const { rerender } = render(<AboutDialog open onOpenChange={vi.fn()} info={{ ...base, locked: "env", enabled: true }} onEnabledChange={vi.fn()} onCheckNow={vi.fn()} />);
    expect(screen.getByRole("checkbox")).toBeDisabled();
    expect(screen.getByText("Set by PAPRIKA_UPDATE_CHECK on the server.")).toBeInTheDocument();
    rerender(<AboutDialog open onOpenChange={vi.fn()} info={{ ...base, version: "dev", locked: "dev" }} onEnabledChange={vi.fn()} onCheckNow={vi.fn()} />);
    expect(screen.getByRole("checkbox")).toBeDisabled();
    expect(screen.getByText("Development build: there is no version to compare.")).toBeInTheDocument();
  });

  it("shows the last answer and checks again", async () => {
    const user = userEvent.setup();
    const onCheckNow = vi.fn(() => Promise.resolve());
    const { rerender } = render(<AboutDialog open onOpenChange={vi.fn()} info={{ ...available, updateAvailable: false, latest: undefined }} onEnabledChange={vi.fn()} onCheckNow={onCheckNow} />);
    expect(screen.getByRole("status")).toHaveTextContent("You are on the newest version.");
    await user.click(screen.getByRole("button", { name: "Check now" }));
    expect(onCheckNow).toHaveBeenCalledOnce();
    rerender(<AboutDialog open onOpenChange={vi.fn()} info={{ ...available, error: "GitHub answered 503" }} onEnabledChange={vi.fn()} onCheckNow={onCheckNow} />);
    expect(screen.getByRole("status")).toHaveTextContent("Could not check: GitHub answered 503");
  });

  it("offers the suggestion dialog only when the owner handles it", async () => {
    const user = userEvent.setup();
    const onOpenSuggestion = vi.fn();
    const { rerender } = render(<AboutDialog open onOpenChange={vi.fn()} info={base} onEnabledChange={vi.fn()} onCheckNow={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Send a suggestion" })).not.toBeInTheDocument();
    rerender(<AboutDialog open onOpenChange={vi.fn()} info={base} onEnabledChange={vi.fn()} onCheckNow={vi.fn()} onOpenSuggestion={onOpenSuggestion} />);
    expect(screen.getByText("Ideas and problems")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Send a suggestion" }));
    expect(onOpenSuggestion).toHaveBeenCalledOnce();
  });

  it("says when saving the choice fails", async () => {
    const user = userEvent.setup();
    render(<AboutDialog open onOpenChange={vi.fn()} info={base} onEnabledChange={() => Promise.reject(new Error("disk full"))} onCheckNow={vi.fn()} />);
    await user.click(screen.getByRole("checkbox"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save: disk full");
  });
});

describe("UpdateDialog", () => {
  it("opens on the agent prompt and offers the manual ways", async () => {
    const user = userEvent.setup();
    render(<UpdateDialog open onOpenChange={vi.fn()} info={available} onSkip={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Paprika 0.2.0 is available" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "With an agent" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/Update the Paprika on this machine from version 0.1.0 to 0.2.0/)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Image" }));
    expect(screen.getByText(/docker pull ghcr.io\/leonardo-moraes360\/paprika:0.2.0/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /What changed in 0.2.0/ })).toHaveAttribute("href", available.latest?.url);
  });

  it("skips this version", async () => {
    const user = userEvent.setup();
    const onSkip = vi.fn();
    const onOpenChange = vi.fn();
    render(<UpdateDialog open onOpenChange={onOpenChange} info={available} onSkip={onSkip} />);
    await user.click(screen.getByRole("button", { name: "Skip this version" }));
    expect(onSkip).toHaveBeenCalledWith("0.2.0");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("update model", () => {
  it("names the install in the prompt and keeps the data", () => {
    render(<UpdateDialog open onOpenChange={vi.fn()} info={{ ...available, install: "image" }} onSkip={vi.fn()} />);
    const prompt = screen.getByText(/Update the Paprika on this machine/).textContent ?? "";
    expect(prompt).toContain("published Docker image");
    expect(prompt).toContain("paprika-data");
    expect(prompt).toContain("https://paprikaspice.org/docs/install.html#update");
  });

  it("gives the commands of each install", () => {
    expect(updateCommands("compose", "0.2.0")).toEqual(["cd paprika", "git pull", "docker compose up -d --build"]);
    expect(updateCommands("source", "0.2.0")).toContain("pnpm build");
  });

  it("shows the item only for an update that is on and not skipped", () => {
    expect(shownUpdate(available, null)).toBe("0.2.0");
    expect(shownUpdate(available, "0.2.0")).toBeNull();
    expect(shownUpdate({ ...available, enabled: false }, null)).toBeNull();
    expect(shownUpdate({ ...available, updateAvailable: false }, null)).toBeNull();
    expect(shownUpdate(undefined, null)).toBeNull();
  });
});
