import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { LibraryUpdateDialog, type LibraryUpdateDialogProps } from "./index";

function setup(props: Partial<LibraryUpdateDialogProps> = {}) {
  const handlers = { onOpenChange: vi.fn(), onSkip: vi.fn(), onUpdate: vi.fn() };
  render(
    <LibraryUpdateDialog
      open
      libraryName="Brand"
      current={3}
      latest={4}
      components={[
        { name: "Button", instances: 28 },
        { name: "Old label", instances: 2, removed: true },
      ]}
      instances={30}
      added={1}
      tokens={["red.strong"]}
      notes={[{ version: 4, notes: "Rounder button." }]}
      lostOverrides={[{ path: "Button › Icon", reason: "gone" }]}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

afterEach(() => i18n.changeLanguage("en"));

describe("LibraryUpdateDialog", () => {
  it("says what the newer version changes here and what is lost, then updates or skips", async () => {
    const { onSkip, onUpdate } = setup();
    const dialog = screen.getByRole("dialog", { name: "Update: Brand v4" });
    expect(dialog).toHaveTextContent("You use v3. 2 components changed; 30 instances in this workspace.");
    const used = within(dialog).getByRole("region", { name: "Components used here" });
    expect(within(used).getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Button28 instances", "Old labelremoved · 2 instances stay marked here"]);
    expect(dialog).toHaveTextContent("1 new component · 1 token changes (red.strong)");
    expect(within(dialog).getByRole("region", { name: "Version notes" })).toHaveTextContent("v4 Rounder button.");
    expect(within(dialog).getByRole("status")).toHaveTextContent("1 override is lost: Button › Icon. The instances keep their ids.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Skip this version" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    await userEvent.click(within(dialog).getByRole("button", { name: "Update" }));
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it("disables both buttons while one works, shows the error, and is gone when closed", async () => {
    await i18n.changeLanguage("pt-BR");
    setup({ pending: "update", error: "falhou", components: [], instances: 0, added: 0, tokens: [], notes: [], lostOverrides: [] });
    const dialog = screen.getByRole("dialog", { name: "Atualização: Brand v4" });
    expect(dialog).toHaveTextContent("Você usa a v3. Nenhum componente usado aqui mudou; nenhuma instância neste workspace.");
    expect(within(dialog).getByRole("button", { name: "Pular esta versão" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Atualizar" })).toBeDisabled();
    expect(within(dialog).getByRole("alert")).toHaveTextContent("falhou");
    expect(within(dialog).queryByRole("region", { name: "Notas da versão" })).toBeNull();
  });

  it("renders nothing when closed", () => {
    render(<LibraryUpdateDialog open={false} libraryName="Brand" current={1} latest={2} components={[]} instances={0} added={0} tokens={[]} notes={[]} lostOverrides={[]} onOpenChange={() => {}} onSkip={() => {}} onUpdate={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
