import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { EditorHeaderLibrary } from "@/components/frontends/editor-header";
import { LibraryPublishDialog } from "@/components/frontends/library-publish";
import { libraryChangeCount, toLibraryChanges } from "@/adapters/libraries";
import { errorText } from "@/data/api";
import { useLive } from "@/data/live";
import { useLibrary, useLibraryActions, useLibraryFollow, useLibraryPublishPreview } from "@/data/queries/libraries";
import { showStatusToast } from "@/lib/notify";
import { useEditorActions } from "../editor-store";

/**
 * For `header.tsx`: when the document in view is a library (ADR 0007), the badge, the changes since its last
 * version and "Publish version", and the dialog that publishes it. `library` is `null` in a workspace.
 */
export function useLibraryHeader() {
  const { t } = useTranslation();
  const docId = useLive((s) => s.doc?.id ?? null);
  const { data: info } = useLibrary(docId);
  const libraryId = info ? info.id : null;
  useLibraryFollow(libraryId);
  const { setLibrary } = useEditorActions();
  useEffect(() => setLibrary(libraryId !== null), [setLibrary, libraryId]);
  const preview = useLibraryPublishPreview(libraryId);
  const actions = useLibraryActions();
  const [open, setOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const { refetch } = preview;
  const onPublish = useCallback(() => {
    setError(undefined);
    setOpen(true);
    void refetch();
  }, [refetch]);
  const changes = preview.data ? libraryChangeCount(preview.data.publish.summary) : null;
  const version = info?.version ?? 0;
  const library = useMemo<EditorHeaderLibrary | null>(() => (libraryId === null ? null : { version, changes, onPublish }), [libraryId, version, changes, onPublish]);

  const name = info?.name ?? "";
  const publish = useCallback(
    (notes: string) => {
      if (libraryId === null) return;
      setPublishing(true);
      setError(undefined);
      actions
        .publish(libraryId, notes)
        .then((out) => {
          setOpen(false);
          showStatusToast({ status: "success", title: t("app.libraryPublished", { version: out.version, name }) });
        })
        .catch((e: unknown) => setError(errorText(e) || t("app.overview.loadFailed")))
        .finally(() => setPublishing(false));
    },
    [libraryId, actions, name, t],
  );

  const list = useMemo(() => (preview.data ? toLibraryChanges(preview.data.publish.summary) : []), [preview.data]);
  const dialog =
    libraryId === null ? null : (
      <LibraryPublishDialog
        open={open}
        onOpenChange={setOpen}
        libraryName={name}
        version={preview.data?.publish.version ?? version + 1}
        changes={list}
        ready={preview.data?.ready ?? true}
        loadedBy={info?.loadedBy ?? 0}
        loading={preview.isPending}
        loadError={preview.isError ? errorText(preview.error) || t("app.overview.loadFailed") : undefined}
        error={error}
        publishing={publishing}
        onPublish={publish}
      />
    );
  return { library, dialog };
}
