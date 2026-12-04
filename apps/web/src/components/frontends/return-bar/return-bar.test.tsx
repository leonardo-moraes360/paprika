import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { ReturnBar } from "./index";

afterEach(() => i18n.changeLanguage("en"));

describe("ReturnBar", () => {
  it("says where the person came from and goes back or closes", async () => {
    const onBack = vi.fn();
    const onDismiss = vi.fn();
    render(<ReturnBar name="Checkout" selection={1} onBack={onBack} onDismiss={onDismiss} />);
    const bar = screen.getByRole("region", { name: "Return" });
    expect(bar).toHaveTextContent("You came from Checkout, with 1 selection");
    await userEvent.click(screen.getByRole("button", { name: "Back to Checkout" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("counts the selection, names an unknown origin, and has no close button without onDismiss", async () => {
    await i18n.changeLanguage("pt-BR");
    const { rerender } = render(<ReturnBar name="" selection={0} onBack={() => {}} />);
    expect(screen.getByRole("button", { name: "Voltar para outro workspace" })).toBeInTheDocument();
    expect(screen.getByText("Você veio de outro workspace")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fechar" })).toBeNull();
    rerender(<ReturnBar name="App" selection={3} onBack={() => {}} />);
    expect(screen.getByText("Você veio de App, com 3 seleções")).toBeInTheDocument();
  });
});
