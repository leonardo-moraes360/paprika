import { useSyncExternalStore } from "react";
import { readPersistedBoolean, writePersistedBoolean } from "./persist";

/** WCAG 2.1.4: the keys of one printable character (the tool letters, Shift+I, the pixel keys) can be turned off. On by default, kept in this browser. */
export const singleKeyShortcutsKey = "single-key-shortcuts";

const changeEvent = "paprika-single-key-shortcuts-change";

let cached: boolean | null = null;

export function singleKeyShortcutsOn(): boolean {
  if (cached === null) cached = readPersistedBoolean(singleKeyShortcutsKey) ?? true;
  return cached;
}

export function setSingleKeyShortcuts(on: boolean) {
  cached = on;
  writePersistedBoolean(singleKeyShortcutsKey, on);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(changeEvent));
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== `paprika.${singleKeyShortcutsKey}`) return;
    cached = null;
    onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(changeEvent, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changeEvent, onChange);
  };
}

const serverSnapshot = () => true;

export function useSingleKeyShortcuts() {
  const on = useSyncExternalStore(subscribe, singleKeyShortcutsOn, serverSnapshot);
  return [on, setSingleKeyShortcuts] as const;
}
