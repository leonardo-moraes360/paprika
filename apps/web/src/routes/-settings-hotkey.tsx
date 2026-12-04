import { useHotkey } from "@tanstack/react-hotkeys";
import { useNavigate } from "@tanstack/react-router";
import { useAuthState } from "@/data/queries/auth";

/** Ctrl+, (Cmd+, on macOS) opens the settings from anywhere, only while the owner is signed in with login on. */
export function SettingsHotkey() {
  const auth = useAuthState();
  const navigate = useNavigate();
  const enabled = auth.data?.login === true && auth.data.state === "unlocked" && auth.data.authenticated;
  useHotkey("Mod+,", () => void navigate({ to: "/settings" }), { enabled });
  return null;
}
