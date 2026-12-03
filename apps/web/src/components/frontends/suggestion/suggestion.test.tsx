import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { environmentText, suggestionUrl } from "./model";
import { SuggestionDialog } from "./suggestion-dialog";
import type { SuggestionEnvironment } from "./types";

const env: SuggestionEnvironment = { version: "0.3.0", install: "compose", browser: "Chrome 131", system: "Linux", language: "pt-BR" };
const repository = "leonardo-moraes360/paprika";

const query = (href: string | null) => new URL(href ?? "").searchParams;

describe("suggestion model", () => {
  it("writes the environment in two short lines", () => {
    expect(environmentText(env)).toBe("Paprika 0.3.0 · Docker Compose\nChrome 131 · Linux · pt-BR");
    expect(environmentText({ language: "en" })).toBe("en");
    expect(environmentText({})).toBe("");
  });

  it("builds the issue form URL with the template, the title and the environment", () => {
    const url = new URL(suggestionUrl(repository, "idea", "  Duplicate the page  ", env));
    expect(url.origin + url.pathname).toBe("https://github.com/leonardo-moraes360/paprika/issues/new");
    expect(url.searchParams.get("template")).toBe("idea.yml");
    expect(url.searchParams.get("title")).toBe("[Idea]: Duplicate the page");
    expect(url.searchParams.get("environment")).toBe(environmentText(env));
    const bug = new URL(suggestionUrl(repository, "bug", "", null));
    expect(bug.searchParams.get("template")).toBe("bug_report.yml");
    expect(bug.searchParams.get("title")).toBe("[Bug]: ");
    expect(bug.searchParams.has("environment")).toBe(false);
  });
});

describe("SuggestionDialog", () => {
  it("opens on Idea and shows exactly what goes with the issue", () => {
    render(<SuggestionDialog open onOpenChange={vi.fn()} repository={repository} environment={env} />);
    expect(screen.getByRole("heading", { name: "Send a suggestion" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Idea" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Include version and environment" })).toBeChecked();
    for (const value of ["Paprika 0.3.0", "Docker Compose", "Chrome 131", "Linux", "pt-BR"]) expect(screen.getByText(value)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Continue on GitHub/ });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(query(link.getAttribute("href")).get("template")).toBe("idea.yml");
  });

  it("puts the summary in the title and switches to the bug form", async () => {
    const user = userEvent.setup();
    render(<SuggestionDialog open onOpenChange={vi.fn()} repository={repository} environment={env} />);
    await user.type(screen.getByRole("textbox", { name: "What is the idea? (becomes the title)" }), "Duplicate the page");
    expect(screen.getByText("18/120")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Problem" }));
    expect(screen.getByRole("textbox", { name: "What went wrong? (becomes the title)" })).toHaveValue("Duplicate the page");
    expect(screen.getByText(/The issue is public/)).toBeInTheDocument();
    const params = query(screen.getByRole("link", { name: /Continue on GitHub/ }).getAttribute("href"));
    expect(params.get("template")).toBe("bug_report.yml");
    expect(params.get("title")).toBe("[Bug]: Duplicate the page");
  });

  it("leaves the environment out when unchecked", async () => {
    const user = userEvent.setup();
    render(<SuggestionDialog open onOpenChange={vi.fn()} repository={repository} environment={env} />);
    await user.click(screen.getByRole("checkbox", { name: "Include version and environment" }));
    expect(screen.queryByText("Docker Compose")).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing but what you write/)).toBeInTheDocument();
    expect(query(screen.getByRole("link", { name: /Continue on GitHub/ }).getAttribute("href")).has("environment")).toBe(false);
  });

  it("closes when it hands off to GitHub", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<SuggestionDialog open onOpenChange={onOpenChange} repository={repository} environment={env} />);
    const link = screen.getByRole("link", { name: /Continue on GitHub/ });
    link.addEventListener("click", (event) => event.preventDefault());
    await user.click(link);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
