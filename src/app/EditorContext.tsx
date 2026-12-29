import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ConfirmDialog } from "../components/shell/ConfirmDialog";
import { Toast, type ToastTone } from "../components/shell/Toast";
import type { CommandResult, Document } from "../domain/types";
import {
  editorReducer,
  initialEditorState,
  type EditorState,
} from "./editorReducer";
import {
  initialLayersFor,
  initialSessionFor,
  sessionReducer,
  type EditorDraft,
  type SessionAction,
  type SessionState,
} from "./sessionReducer";

export type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
};

export type EditorContextValue = {
  doc: Document;
  session: SessionState;
  run: (
    command: (doc: Document) => CommandResult,
    options?: { keepDraft?: boolean },
  ) => CommandResult;
  updateSession: (action: SessionAction) => void;
  reset: (doc: Document) => void;
  notify: (message: string, tone?: ToastTone) => void;
  openDraft: (draft: EditorDraft) => Promise<boolean>;
  requestCloseDraft: () => Promise<void>;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
};

const EditorContext = createContext<EditorContextValue | null>(null);

export function EditorProvider({
  initialDoc,
  children,
}: {
  initialDoc: Document;
  children: ReactNode;
}) {
  const [editor, dispatchEditor] = useReducer(
    editorReducer,
    initialDoc,
    initialEditorState,
  );
  const [session, dispatchSession] = useReducer(
    sessionReducer,
    initialDoc,
    initialSessionFor,
  );
  const editorRef = useRef<EditorState>(editor);
  editorRef.current = editor;
  const sessionRef = useRef<SessionState>(session);
  sessionRef.current = session;

  const dispatchSessionWithRef = useCallback((action: SessionAction) => {
    sessionRef.current = sessionReducer(sessionRef.current, action);
    dispatchSession(action);
  }, []);

  const [toast, setToast] = useState<{
    id: number;
    message: string;
    tone: ToastTone;
  } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const toastSeq = useRef(0);

  const clearToastTimer = useCallback(() => {
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastTone = "info") => {
      clearToastTimer();
      toastSeq.current += 1;
      setToast({ id: toastSeq.current, message, tone });
      toastTimer.current = window.setTimeout(() => {
        setToast(null);
        toastTimer.current = null;
      }, 4500);
    },
    [clearToastTimer],
  );

  useEffect(() => clearToastTimer, [clearToastTimer]);

  const dismissToast = useCallback(() => {
    clearToastTimer();
    setToast(null);
  }, [clearToastTimer]);

  const [confirmOptions, setConfirmOptions] = useState<ConfirmOptions | null>(
    null,
  );
  const confirmResolver = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    if (confirmResolver.current !== null) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      confirmResolver.current = resolve;
      setConfirmOptions(options);
    });
  }, []);

  const resolveConfirm = useCallback((value: boolean) => {
    const resolver = confirmResolver.current;
    confirmResolver.current = null;
    setConfirmOptions(null);
    resolver?.(value);
  }, []);

  const run = useCallback(
    (
      command: (doc: Document) => CommandResult,
      options?: { keepDraft?: boolean },
    ): CommandResult => {
      const current = editorRef.current;
      const result = command(current.present);
      if (
        result.doc === current.present ||
        JSON.stringify(result.doc) === JSON.stringify(current.present)
      ) {
        if (!options?.keepDraft) {
          dispatchSessionWithRef({ type: "closeDraft" });
        }
        return result;
      }

      dispatchEditor({ type: "commit", doc: result.doc });
      editorRef.current = editorReducer(current, {
        type: "commit",
        doc: result.doc,
      });

      if (result.focus !== undefined) {
        dispatchSessionWithRef({ type: "select", id: result.focus });
      }
      if (result.reveal && result.reveal.length > 0) {
        dispatchSessionWithRef({ type: "showLayers", layers: result.reveal });
      }
      if (!options?.keepDraft) {
        dispatchSessionWithRef({ type: "closeDraft" });
      }
      return result;
    },
    [dispatchSessionWithRef],
  );

  const updateSession = dispatchSessionWithRef;

  const reset = useCallback(
    (doc: Document) => {
      editorRef.current = initialEditorState(doc);
      dispatchEditor({ type: "reset", doc });
      dispatchSessionWithRef({
        type: "reset",
        layers: initialLayersFor(doc),
      });
    },
    [dispatchSessionWithRef],
  );

  const openDraft = useCallback(
    async (draft: EditorDraft): Promise<boolean> => {
      const current = sessionRef.current;
      if (current.draft && current.draftDirty) {
        const accepted = await confirm({
          title: "Discard unsaved changes?",
          message: "Your edits to this form will be lost.",
          confirmLabel: "Discard",
          danger: true,
        });
        if (!accepted) return false;
      }
      dispatchSessionWithRef({ type: "openDraft", draft });
      return true;
    },
    [confirm, dispatchSessionWithRef],
  );

  const requestCloseDraft = useCallback(async (): Promise<void> => {
    const current = sessionRef.current;
    if (!current.draft) return;
    if (current.draftDirty) {
      const accepted = await confirm({
        title: "Discard unsaved changes?",
        message: "Your edits to this form will be lost.",
        confirmLabel: "Discard",
        danger: true,
      });
      if (!accepted) return;
    }
    dispatchSessionWithRef({ type: "closeDraft" });
  }, [confirm, dispatchSessionWithRef]);

  const value = useMemo<EditorContextValue>(
    () => ({
      doc: editor.present,
      session,
      run,
      updateSession,
      reset,
      notify,
      openDraft,
      requestCloseDraft,
      confirm,
    }),
    [
      editor.present,
      session,
      run,
      updateSession,
      reset,
      notify,
      openDraft,
      requestCloseDraft,
      confirm,
    ],
  );

  return (
    <EditorContext.Provider value={value}>
      {children}
      <Toast
        message={toast?.message ?? null}
        tone={toast?.tone}
        onDismiss={dismissToast}
      />
      {confirmOptions ? (
        <ConfirmDialog
          title={confirmOptions.title}
          confirmLabel={confirmOptions.confirmLabel}
          cancelLabel={confirmOptions.cancelLabel}
          danger={confirmOptions.danger}
          onConfirm={() => resolveConfirm(true)}
          onCancel={() => resolveConfirm(false)}
        >
          {confirmOptions.message ? <p>{confirmOptions.message}</p> : null}
        </ConfirmDialog>
      ) : null}
    </EditorContext.Provider>
  );
}

export function useEditor(): EditorContextValue {
  const context = useContext(EditorContext);
  if (!context) {
    throw new Error("useEditor must be used within an EditorProvider");
  }
  return context;
}
