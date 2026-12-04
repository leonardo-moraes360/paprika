import type { Op } from "@paprika/core";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { INTERRUPTED_MESSAGE, isInterruptedError, isOfflineError, OFFLINE_MESSAGE, untilShown, useLiveActions, useLiveClient } from "@/data/live";
import { showStatusToast } from "@/lib/notify";
import { errorText } from "@/lib/use-async-action";
import { useOpenInLibrary } from "./use-open-library";

const READ_ONLY_TOAST_ID = "team:read-only";
const LINKED_COPY_TOAST_ID = "library:read-only";

/** The server's `LinkedCopyError` (`libraries_load.go`): a write to a library component's linked copy, with the link to the library. */
const LINKED_COPY = /^"([^"]*)" is a read-only copy of a component from library "([^"]*)" v\d+: edit it in the library \((\/w\/[^)\s]+)\)/;
const LIBRARY_TOKENS = /^tokens that came from a library are read-only here/;

/**
 * A write the server refused because it touched a library component's linked copy (ADR 0007): the warning of the board
 * ("You cannot edit Button here · It comes from Brand"), with "Open in library". Returns whether it showed it.
 */
export function useLinkedCopyNotice() {
  const { t } = useTranslation();
  const { openPath } = useOpenInLibrary();
  return useCallback(
    (error: unknown): boolean => {
      const text = errorText(error);
      const copy = LINKED_COPY.exec(text);
      if (copy) {
        const [, component, library, path] = copy as unknown as [string, string, string, string];
        showStatusToast({
          status: "warning",
          id: LINKED_COPY_TOAST_ID,
          title: t("app.libraryReadOnly.title", { name: component }),
          description: t("app.libraryReadOnly.description", { library }),
          action: { label: t("app.libraryReadOnly.open"), onAction: () => void openPath(path) },
        });
        return true;
      }
      if (LIBRARY_TOKENS.test(text)) {
        showStatusToast({ status: "warning", id: LINKED_COPY_TOAST_ID, title: t("app.libraryReadOnly.tokens") });
        return true;
      }
      return false;
    },
    [t, openPath],
  );
}

/**
 * A write the team refused because of your role (the server's `read only: your role in the team is commenter…`) is not
 * a failure to report in red: it is the warning of the board, which says what the role allows and who can change it.
 * Returns whether it showed that warning, so the caller skips its own toast.
 */
export function useReadOnlyNotice() {
  const { t } = useTranslation();
  const linkedCopy = useLinkedCopyNotice();
  return useCallback(
    (error: unknown): boolean => {
      if (linkedCopy(error)) return true;
      const text = errorText(error);
      if (!text.startsWith("read only")) return false;
      const role = /\bviewer\b/.test(text) ? "viewer" : "commenter";
      const description = text.includes("agents of this instance") ? t("app.shell.readOnly.agents", { role: t(`app.shell.readOnly.role.${role}`) }) : t(`app.shell.readOnly.${role}`);
      showStatusToast({ status: "warning", id: READ_ONLY_TOAST_ID, title: t("app.shell.readOnly.title"), description });
      return true;
    },
    [t, linkedCopy],
  );
}

/** The message a failed action shows: the connection text when offline (and, when the request had already left, that it may have been applied), else the server's own words (or a generic line). */
export function useFailureText() {
  const { t } = useTranslation();
  return useCallback(
    (error: unknown) => {
      // A screen may hold only the text of the rejection (a panel's `onError(message)`): "interrupted" and "offline" are the messages of the two connection errors.
      const text = errorText(error);
      if (isInterruptedError(error) || text === INTERRUPTED_MESSAGE) return t("app.connection.interrupted");
      if (isOfflineError(error) || text === OFFLINE_MESSAGE) return t("app.connection.lost");
      return text.trim() || t("app.shell.actionFailed");
    },
    [t],
  );
}

/**
 * `apply(ops, label)` for the editor's regions: resolves `true` once the server acked and the page shows the version it
 * announced (a canvas preview let go on `true` then never shows the document from before the write), and when it did not
 * (offline or refused) tells the person with a toast and resolves `false`, so a caller only decides what to do on success.
 */
export function useApplyOps() {
  const { apply } = useLiveActions();
  const live = useLiveClient().store;
  const { t } = useTranslation();
  const failure = useFailureText();
  const readOnly = useReadOnlyNotice();
  return useCallback(
    async (ops: Op[], label: string): Promise<boolean> => {
      try {
        await untilShown(live, await apply(ops, label));
        return true;
      } catch (error) {
        if (readOnly(error)) return false;
        showStatusToast({ status: "danger", title: t("app.shell.actionFailedTitle"), description: failure(error) });
        return false;
      }
    },
    [apply, live, t, failure, readOnly],
  );
}
