import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createEmptyDocument } from "../domain/commands";
import type { CommandEnv } from "../domain/ids";
import { validateDocument } from "../domain/schema";
import type { Document } from "../domain/types";
import {
  IndexedDbLocalStore,
  RevisionConflictError,
  type LocalStore,
  type StoredEntry,
} from "../storage/local";

export type BootResult = {
  initialDoc: Document;
  store: LocalStore | null;
  revision?: string;
  persistenceEnabled: boolean;
  failure?: string;
};

export async function bootPersistence(options?: {
  store?: LocalStore;
  env?: CommandEnv;
}): Promise<BootResult> {
  const emptyDoc = createEmptyDocument(options?.env);
  const store = options?.store ?? new IndexedDbLocalStore();

  let active: StoredEntry | null;
  try {
    active = await store.boot();
  } catch {
    return {
      initialDoc: emptyDoc,
      store: null,
      persistenceEnabled: false,
      failure:
        "Local data unavailable. Check recovery or export before editing.",
    };
  }

  if (active) {
    try {
      validateDocument(active.doc);
      return {
        initialDoc: active.doc as Document,
        store,
        revision: active.revision,
        persistenceEnabled: true,
      };
    } catch {
      return {
        initialDoc: emptyDoc,
        store,
        revision: active.revision,
        persistenceEnabled: false,
        failure:
          "Saved data is unreadable. Recover the previous save or import a file before editing.",
      };
    }
  }

  try {
    const revision = await store.save(emptyDoc, {
      expectedRevision: undefined,
    });
    return {
      initialDoc: emptyDoc,
      store,
      revision,
      persistenceEnabled: true,
    };
  } catch {
    return {
      initialDoc: emptyDoc,
      store: null,
      persistenceEnabled: false,
      failure: "Local data unavailable. Export to keep changes.",
    };
  }
}

export type SaveStatus =
  | "Saved locally"
  | "Saving…"
  | "Unsaved"
  | "Memory only";

export type PersistenceControls = {
  status: SaveStatus;
  store: LocalStore | null;
  flush(): Promise<boolean>;
  saveNow(): Promise<boolean>;
  replaceWith(
    doc: Document,
    options?: { preservePrevious?: boolean },
  ): Promise<boolean>;
  readPrevious(): Promise<StoredEntry | null>;
};

export function usePersistence(input: {
  doc: Document;
  store: LocalStore | null;
  enabled: boolean;
  initialRevision?: string;
  onError(message: string): void;
  onStatus?(status: SaveStatus): void;
}): PersistenceControls {
  const {
    doc,
    store,
    enabled,
    initialRevision,
    onError,
    onStatus,
  } = input;

  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  const initialStatus: SaveStatus =
    enabled && store ? "Saved locally" : "Memory only";
  const [status, setStatusState] = useState<SaveStatus>(initialStatus);
  const statusRef = useRef<SaveStatus>(initialStatus);
  const setStatus = useCallback((next: SaveStatus) => {
    if (statusRef.current === next) return;
    statusRef.current = next;
    setStatusState(next);
    onStatusRef.current?.(next);
  }, []);

  const storeRef = useRef(store);
  storeRef.current = store;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const latestDocRef = useRef<Document>(doc);
  latestDocRef.current = doc;
  const lastSavedDocRef = useRef<Document | null>(
    enabled && store ? doc : null,
  );
  const revisionRef = useRef<string | undefined>(initialRevision);
  const conflictRef = useRef(false);
  const runningRef = useRef<Promise<boolean> | null>(null);
  const timerRef = useRef<number | null>(null);

  const handleFailure = useCallback(
    (error: unknown) => {
      if (error instanceof RevisionConflictError) {
        conflictRef.current = true;
        setStatus("Unsaved");
        onErrorRef.current(
          "Changed in another tab. Export a copy before reloading.",
        );
      } else {
        setStatus("Unsaved");
        onErrorRef.current(
          "Local save failed. Export to keep changes.",
        );
      }
    },
    [setStatus],
  );

  const flush = useCallback(async (): Promise<boolean> => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (runningRef.current) return runningRef.current;
    if (!enabledRef.current || !storeRef.current) return false;
    if (conflictRef.current) return false;
    if (latestDocRef.current === lastSavedDocRef.current) {
      setStatus("Saved locally");
      return true;
    }

    const run = (async (): Promise<boolean> => {
      while (
        enabledRef.current &&
        storeRef.current &&
        !conflictRef.current &&
        latestDocRef.current !== lastSavedDocRef.current
      ) {
        const currentStore = storeRef.current;
        if (!currentStore) return false;
        const docToSave = latestDocRef.current;
        try {
          const revision = await currentStore.save(docToSave, {
            expectedRevision: revisionRef.current,
          });
          revisionRef.current = revision;
          lastSavedDocRef.current = docToSave;
        } catch (error) {
          handleFailure(error);
          return false;
        }
      }
      if (conflictRef.current) return false;
      if (!enabledRef.current || !storeRef.current) return false;
      if (latestDocRef.current === lastSavedDocRef.current) {
        setStatus("Saved locally");
        return true;
      }
      return false;
    })();

    runningRef.current = run;
    try {
      return await run;
    } finally {
      if (runningRef.current === run) runningRef.current = null;
    }
  }, [handleFailure, setStatus]);

  useEffect(() => {
    if (!enabled || !store || conflictRef.current) return;
    if (lastSavedDocRef.current === doc) {
      setStatus("Saved locally");
      return;
    }
    setStatus("Saving…");
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flush();
    }, 400);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [doc, enabled, store, flush, setStatus]);

  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    if (typeof document === "undefined") return;
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        void flushRef.current();
      }
    };
    const handlePageHide = () => {
      void flushRef.current();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      document.removeEventListener(
        "visibilitychange",
        handleVisibility,
      );
      window.removeEventListener("pagehide", handlePageHide);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const replaceWith = useCallback(
    async (
      candidate: Document,
      options?: { preservePrevious?: boolean },
    ): Promise<boolean> => {
      const currentStore = storeRef.current;
      if (!currentStore) return false;
      if (enabledRef.current) {
        const flushed = await flush();
        if (!flushed || conflictRef.current) return false;
      }
      try {
        const revision = await currentStore.save(candidate, {
          expectedRevision: revisionRef.current,
          preservePrevious: options?.preservePrevious === true,
        });
        revisionRef.current = revision;
        lastSavedDocRef.current = candidate;
        latestDocRef.current = candidate;
        conflictRef.current = false;
        setStatus("Saved locally");
        return true;
      } catch (error) {
        handleFailure(error);
        return false;
      }
    },
    [flush, handleFailure, setStatus],
  );

  const readPrevious = useCallback(async (): Promise<StoredEntry | null> => {
    if (!store) return null;
    return store.readPrevious();
  }, [store]);

  const pendingSave =
    enabled &&
    store !== null &&
    !conflictRef.current &&
    latestDocRef.current !== lastSavedDocRef.current;
  const displayStatus: SaveStatus =
    pendingSave && status === "Saved locally" ? "Saving…" : status;

  return useMemo<PersistenceControls>(
    () => ({
      status: displayStatus,
      store,
      flush,
      saveNow: flush,
      replaceWith,
      readPrevious,
    }),
    [displayStatus, store, flush, replaceWith, readPrevious],
  );
}
