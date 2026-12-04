import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { deviceLabel, httpConfig, initialsOf, stdioConfig, validAgentName } from "./model";
import { Settings } from "./settings";
import type { AgentTokenEntry, Outcome, SessionEntry, SettingsProps } from "./types";

const now = Date.parse("2026-12-04T20:00:00Z");
const ok = <T,>(value: T): Promise<Outcome<T>> => Promise.resolve({ ok: true, value });
const fine = () => ok(undefined);

const agents: AgentTokenEntry[] = [
  { id: "a1", name: "Claude no notebook", hint: "ppk_4QH7…M2XC", scope: "editor", createdAt: "2026-12-04T10:00:00Z", expiresAt: "2027-03-04T10:00:00Z", lastUsedAt: "2026-12-04T19:58:00Z", active: true },
  { id: "a2", name: "Script antigo", hint: "ppk_ab12…cd34", scope: "viewer", createdAt: "2026-11-02T10:00:00Z", revokedAt: "2026-11-03T10:00:00Z", active: false },
];

const sessions: SessionEntry[] = [
  { id: "s1", agent: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", from: "127.0.0.1", createdAt: "2026-12-04T19:00:00Z", lastSeenAt: "2026-12-04T20:00:00Z", current: true },
  { id: "s2", agent: "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36", from: "192.168.0.12", createdAt: "2026-12-04T16:00:00Z", lastSeenAt: "2026-12-04T17:00:00Z", current: false },
];

function setup(overrides: Partial<SettingsProps> = {}) {
  const props: SettingsProps = {
    section: "profile",
    onSectionChange: vi.fn(),
    onBack: vi.fn(),
    profileName: "Leonardo",
    onRenameProfile: vi.fn(fine),
    minPassword: 12,
    recoveryCodesLeft: 5,
    recoveryCodesTotal: 6,
    onChangePassword: vi.fn(fine),
    onRegenerateCodes: vi.fn(() => ok(["AAAAA-BBBBB-CCCCC-DDDDD", "EEEEE-FFFFF-GGGGG-HHHHH"])),
    sessions,
    onEndSession: vi.fn(fine),
    onEndOtherSessions: vi.fn(fine),
    onLockNow: vi.fn(fine),
    agents,
    onCreateAgent: vi.fn((name: string, scope: AgentTokenEntry["scope"]) =>
      ok({ token: "ppk_SECRETSECRETSECRETSECRET", agent: { id: "a3", name, hint: "ppk_SECR…CRET", scope, createdAt: "2026-12-04T20:00:00Z", active: true } }),
    ),
    onRevokeAgent: vi.fn(fine),
    mcpUrl: "http://127.0.0.1:4777/mcp",
    team: null,
    onOpenWorkspaces: vi.fn(),
    now,
    ...overrides,
  };
  render(<Settings {...props} />);
  return props;
}

describe("settings model", () => {
  it("checks agent names like the server", () => {
    expect(validAgentName("Claude no notebook")).toBe(true);
    expect(validAgentName("ci@build:1/2+x-y_z.")).toBe(true);
    expect(validAgentName("  ")).toBe(false);
    expect(validAgentName("bad;name")).toBe(false);
    expect(validAgentName("x".repeat(65))).toBe(false);
  });

  it("builds the configurations and labels", () => {
    expect(JSON.parse(httpConfig("http://h/mcp", "ppk_x"))).toEqual({ mcpServers: { paprika: { type: "http", url: "http://h/mcp", headers: { Authorization: "Bearer ppk_x" } } } });
    expect(JSON.parse(stdioConfig("ppk_x")).mcpServers.paprika.env).toEqual({ PAPRIKA_AGENT_TOKEN: "ppk_x" });
    expect(initialsOf("Leonardo Moraes")).toBe("LM");
    expect(initialsOf(" ")).toBe("?");
    expect(deviceLabel(sessions[0]!.agent)).toBe("Firefox · Linux");
    expect(deviceLabel(sessions[1]!.agent)).toBe("Chrome · Windows");
    expect(deviceLabel("curl/8")).toBe("curl/8");
  });
});

describe("Settings", () => {
  it("navigates between sections and goes back", async () => {
    const user = userEvent.setup();
    const props = setup();
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(nav).getByRole("button", { name: /Profile/ })).toHaveAttribute("aria-current", "page");
    await user.click(within(nav).getByRole("button", { name: /Agents/ }));
    expect(props.onSectionChange).toHaveBeenCalledWith("agents");
    await user.click(screen.getByRole("button", { name: "Workspaces" }));
    expect(props.onBack).toHaveBeenCalled();
  });

  it("saves a new profile name only when it changed", async () => {
    const user = userEvent.setup();
    const props = setup();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    const field = screen.getByRole("textbox", { name: "Name" });
    await user.clear(field);
    await user.type(field, "Leo");
    await user.click(save);
    expect(props.onRenameProfile).toHaveBeenCalledWith("Leo");
    expect(await screen.findByText("Name saved.")).toBeInTheDocument();
  });

  it("changes the password after both new fields match and shows a wrong current password on its field", async () => {
    const user = userEvent.setup();
    const onChangePassword = vi.fn(() => Promise.resolve<Outcome>({ ok: false, failure: { kind: "wrong-password" } }));
    setup({ section: "security", onChangePassword });
    const submit = screen.getByRole("button", { name: "Change password" });
    await user.type(screen.getByLabelText("Current password"), "old password!!");
    await user.type(screen.getByLabelText("New password"), "a new long phrase");
    await user.type(screen.getByLabelText("Repeat the new password"), "a new long phrasX");
    expect(submit).toBeDisabled();
    expect(screen.getByLabelText("Repeat the new password")).toHaveAccessibleDescription(/The passwords are not the same/);
    await user.clear(screen.getByLabelText("Repeat the new password"));
    await user.type(screen.getByLabelText("Repeat the new password"), "a new long phrase");
    await user.click(submit);
    expect(onChangePassword).toHaveBeenCalledWith("old password!!", "a new long phrase");
    expect(screen.getByLabelText("Current password")).toHaveAccessibleDescription(/Wrong password/);
  });

  it("generates new recovery codes after the password and shows them once", async () => {
    const user = userEvent.setup();
    const props = setup({ section: "security" });
    expect(screen.getByText("5 of 6 left")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Generate new codes" }));
    const dialog = await screen.findByRole("dialog", { name: "Generate new codes" });
    await user.type(within(dialog).getByLabelText("Password"), "owner password!");
    await user.click(within(dialog).getByRole("button", { name: "Generate" }));
    expect(props.onRegenerateCodes).toHaveBeenCalledWith("owner password!");
    const shown = await screen.findByRole("dialog", { name: "Save the new recovery codes" });
    expect(within(shown).getByText("AAAAA-BBBBB-CCCCC-DDDDD")).toBeInTheDocument();
    await user.click(within(shown).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("lists the sessions, ends one and locks after confirming", async () => {
    const user = userEvent.setup();
    const props = setup({ section: "security" });
    expect(screen.getByText("Firefox · Linux")).toBeInTheDocument();
    expect(screen.getByText("you")).toBeInTheDocument();
    expect(screen.getByText("192.168.0.12 · 3 h ago")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "End" }));
    expect(props.onEndSession).toHaveBeenCalledWith("s2");
    await waitFor(() => expect(screen.getByRole("button", { name: "Lock now" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Lock now" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Lock this Paprika now?" });
    await user.click(within(confirm).getByRole("button", { name: "Lock" }));
    expect(props.onLockNow).toHaveBeenCalled();
  });

  it("lists agent tokens without a revoke button on a revoked one", () => {
    setup({ section: "agents" });
    expect(screen.getByRole("heading", { name: "1 active token" })).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Agent tokens" });
    const rows = within(table).getAllByRole("row");
    expect(within(rows[1]!).getByText("Editor")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("2 min ago")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("revoked")).toBeInTheDocument();
    expect(within(rows[2]!).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revoke the token of Claude no notebook" })).toBeInTheDocument();
  });

  it("creates a token and shows it once with the HTTP and stdio configuration", async () => {
    const user = userEvent.setup();
    const props = setup({ section: "agents" });
    await user.click(screen.getByRole("button", { name: "New agent" }));
    const dialog = await screen.findByRole("dialog", { name: "New agent" });
    const create = within(dialog).getByRole("button", { name: "Create token" });
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    await user.type(name, "bad;name");
    expect(create).toBeDisabled();
    await user.clear(name);
    await user.type(name, "Revisor de PR");
    await user.click(within(dialog).getByRole("radio", { name: "Commenter" }));
    await user.click(within(dialog).getByRole("radio", { name: "Never" }));
    await user.click(create);
    expect(props.onCreateAgent).toHaveBeenCalledWith("Revisor de PR", "commenter", 0);
    const token = await screen.findByRole("dialog", { name: "Token for Revisor de PR" });
    expect(within(token).getByText("ppk_SECRETSECRETSECRETSECRET")).toBeInTheDocument();
    expect(within(token).getByLabelText("Configuration")).toHaveTextContent('"url": "http://127.0.0.1:4777/mcp"');
    await user.click(within(token).getByRole("radio", { name: "stdio" }));
    expect(within(token).getByLabelText("Configuration")).toHaveTextContent('"PAPRIKA_AGENT_TOKEN": "ppk_SECRETSECRETSECRETSECRET"');
    await user.click(within(token).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows a name conflict from the server on the name field", async () => {
    const user = userEvent.setup();
    const onCreateAgent = vi.fn(() => Promise.resolve({ ok: false as const, failure: { kind: "conflict" as const } }));
    setup({ section: "agents", onCreateAgent });
    await user.click(screen.getByRole("button", { name: "New agent" }));
    const dialog = await screen.findByRole("dialog", { name: "New agent" });
    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "Claude no notebook");
    await user.click(within(dialog).getByRole("button", { name: "Create token" }));
    expect(within(dialog).getByRole("textbox", { name: "Name" })).toHaveAccessibleDescription(/already in use/);
  });

  it("revokes after confirming", async () => {
    const user = userEvent.setup();
    const props = setup({ section: "agents" });
    await user.click(screen.getByRole("button", { name: "Revoke the token of Claude no notebook" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Revoke the token of Claude no notebook?" });
    await user.click(within(confirm).getByRole("button", { name: "Revoke" }));
    expect(props.onRevokeAgent).toHaveBeenCalledWith("a1");
  });

  it("shows backups as coming and the team summary", async () => {
    const user = userEvent.setup();
    const props = setup({ section: "backups" });
    expect(screen.getByRole("button", { name: "Back up now" })).toBeDisabled();
    document.body.innerHTML = "";
    setup({ section: "team", team: { team: { name: "Estúdio Leo", founder: true, role: "admin", members: 4, online: 2, agentCap: null } }, onOpenWorkspaces: props.onOpenWorkspaces });
    expect(screen.getByRole("heading", { name: "Estúdio Leo" })).toBeInTheDocument();
    expect(screen.getByText("Admin · Founder")).toBeInTheDocument();
    expect(screen.getByText("4 people · 2 connected")).toBeInTheDocument();
    expect(screen.getByText("Do what you do")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open workspaces" }));
    expect(props.onOpenWorkspaces).toHaveBeenCalled();
  });

  it("tells when there is no team mode", () => {
    setup({ section: "team", team: null });
    expect(screen.getByRole("heading", { name: "This Paprika runs without team mode" })).toBeInTheDocument();
  });
});
