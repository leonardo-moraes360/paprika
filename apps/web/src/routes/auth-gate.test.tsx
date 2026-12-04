import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Notifications } from "@/components/notifications";
import { dismissToasts } from "@/lib/notify";
import { AuthGate } from "./-auth-gate";

type Reply = { status?: number; body: unknown; headers?: Record<string, string> };

const codes = ["7KQ2M-X9D4F-R8T1V-H3NCP", "B5W8Z-0QJ6K-M2R7X-T4YVA", "N3F9C-K1P5H-W7D2Q-G8ZXM", "Q6T4V-R2M8B-Y5K1J-C9WHD", "H8X1Z-D4N7Q-P3V6F-K2BTR", "M2C5Y-W9G3T-J7R4K-X1QNE"];

function serve(routes: Record<string, (init?: RequestInit) => Reply>) {
  const calls: { path: string; body?: unknown }[] = [];
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const route = routes[path];
    const reply = route ? route(init) : { status: 404, body: { error: "not found" } };
    return Promise.resolve(
      new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { "content-type": "application/json", ...reply.headers } }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AuthGate>
        <p>the app</p>
      </AuthGate>
      <Notifications />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  dismissToasts();
});

describe("AuthGate", () => {
  it("renders the app when the server runs without login", async () => {
    serve({ "/api/auth/state": () => ({ body: { login: false } }) });
    mount();
    expect(await screen.findByText("the app")).toBeInTheDocument();
  });

  it("walks the first setup: profile, codes, then the app", async () => {
    const user = userEvent.setup();
    let state: unknown = {
      login: true,
      state: "setup",
      authenticated: false,
      setup: { claimed: true, expired: false, mine: true, from: "127.0.0.1", expiresAt: "2026-12-04T21:34:00Z", pending: false, minPassword: 12 },
    };
    const calls = serve({
      "/api/auth/state": () => ({ body: state }),
      "/api/auth/setup": () => ({ body: { codes, next: "/api/auth/setup/confirm" } }),
      "/api/auth/setup/confirm": () => {
        state = { login: true, state: "unlocked", authenticated: true, recoveryCodesLeft: 6 };
        return { body: { state: "unlocked", recoveryCodesLeft: 6 } };
      },
    });
    mount();
    expect(await screen.findByRole("heading", { name: "Create the owner profile" })).toBeInTheDocument();
    expect(screen.queryByText("the app")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Your name"), "Leo");
    await user.type(screen.getByLabelText("Password"), "correct horse battery");
    await user.type(screen.getByLabelText("Repeat the password"), "correct horse battery");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Save the recovery codes" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Type one of the codes to continue"), codes[2] as string);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("the app")).toBeInTheDocument();
    expect(calls.find((call) => call.path === "/api/auth/setup")?.body).toEqual({ name: "Leo", password: "correct horse battery" });
    expect(calls.find((call) => call.path === "/api/auth/setup/confirm")?.body).toEqual({ code: codes[2] });
  });

  it("shows the busy screen to a browser that did not claim the setup", async () => {
    serve({
      "/api/auth/state": () => ({
        body: { login: true, state: "setup", authenticated: false, setup: { claimed: true, expired: false, mine: false, from: "127.0.0.1", expiresAt: "2026-12-04T21:34:00Z", pending: false, minPassword: 12 } },
      }),
    });
    mount();
    expect(await screen.findByRole("heading", { name: "Setup in progress" })).toBeInTheDocument();
  });

  it("shows the expired screen after the window", async () => {
    serve({
      "/api/auth/state": () => ({ body: { login: true, state: "setup", authenticated: false, setup: { claimed: true, expired: true, mine: true, pending: false, minPassword: 12 } } }),
    });
    mount();
    expect(await screen.findByRole("heading", { name: "The setup time ran out" })).toBeInTheDocument();
  });

  it("unlocks with the password, and counts the wait of a 429", async () => {
    const user = userEvent.setup();
    let state: unknown = { login: true, state: "locked", authenticated: false };
    let tries = 0;
    serve({
      "/api/auth/state": () => ({ body: state }),
      "/api/auth/unlock": () => {
        tries++;
        if (tries === 1) return { status: 401, body: { error: "wrong password" } };
        if (tries === 2) return { status: 429, body: { error: "too many attempts", retryAfter: 32 }, headers: { "retry-after": "32" } };
        state = { login: true, state: "unlocked", authenticated: true, recoveryCodesLeft: 6 };
        return { body: { state: "unlocked", recoveryCodesLeft: 6 } };
      },
    });
    mount();
    expect(await screen.findByRole("heading", { name: "This Paprika is locked" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Password"), "wrong wrong wrong");
    await user.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByText("Wrong password.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByRole("button", { name: "Unlock in 0:32" })).toBeDisabled();
  });

  it("unlocks with a recovery code and warns how many are left", async () => {
    const user = userEvent.setup();
    let state: unknown = { login: true, state: "locked", authenticated: false };
    const calls = serve({
      "/api/auth/state": () => ({ body: state }),
      "/api/auth/unlock": () => {
        state = { login: true, state: "unlocked", authenticated: true, recoveryCodesLeft: 5 };
        return { body: { state: "unlocked", recoveryCodesLeft: 5 } };
      },
    });
    mount();
    await user.click(await screen.findByRole("button", { name: "Forgot the password: use a recovery code" }));
    await user.type(screen.getByLabelText("Recovery code"), codes[4] as string);
    await user.type(screen.getByLabelText("New password"), "a brand new phrase");
    await user.type(screen.getByLabelText("Repeat the new password"), "a brand new phrase");
    await user.click(screen.getByRole("button", { name: "Change the password and unlock" }));
    expect(await screen.findByText("the app")).toBeInTheDocument();
    expect(await screen.findByText("5 recovery codes left")).toBeInTheDocument();
    expect(calls.find((call) => call.path === "/api/auth/unlock")?.body).toEqual({ code: codes[4], newPassword: "a brand new phrase" });
  });

  it("asks an open server for the password when this browser has no session", async () => {
    serve({ "/api/auth/state": () => ({ body: { login: true, state: "unlocked", authenticated: false } }) });
    mount();
    expect(await screen.findByRole("heading", { name: "Sign in to this Paprika" })).toBeInTheDocument();
  });
});
