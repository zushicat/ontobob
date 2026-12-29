import type { Document } from "../domain/types";

export type StoredEntry = {
  doc: unknown;
  revision: string;
  savedAt: string;
};

export type SaveOptions = {
  expectedRevision?: string;
  preservePrevious?: boolean;
};

export interface LocalStore {
  boot(): Promise<StoredEntry | null>;
  readPrevious(): Promise<StoredEntry | null>;
  save(doc: Document, options?: SaveOptions): Promise<string>;
}

export class RevisionConflictError extends Error {
  constructor(message = "Graph changed in another tab") {
    super(message);
    this.name = "RevisionConflictError";
  }
}

type StoreOptions = {
  newRevision?: () => string;
  now?: () => string;
};

const defaultRevision = () => crypto.randomUUID();
const defaultNow = () => new Date().toISOString();

export class MemoryLocalStore implements LocalStore {
  private readonly newRevision: () => string;
  private readonly now: () => string;
  private active: StoredEntry | null = null;
  private previous: StoredEntry | null = null;

  constructor(
    options: StoreOptions & {
      dbName?: string;
      factory?: IDBFactory;
    } = {},
  ) {
    this.newRevision = options.newRevision ?? defaultRevision;
    this.now = options.now ?? defaultNow;
  }

  async boot(): Promise<StoredEntry | null> {
    return this.active;
  }

  async readPrevious(): Promise<StoredEntry | null> {
    return this.previous;
  }

  async save(
    doc: Document,
    options: SaveOptions = {},
  ): Promise<string> {
    const old = this.active;
    if (old) {
      if (options.expectedRevision !== old.revision) {
        throw new RevisionConflictError("Graph changed in another tab");
      }
    } else if (options.expectedRevision !== undefined) {
      throw new RevisionConflictError("Graph changed in another tab");
    }
    if (old && !options.preservePrevious) {
      this.previous = old;
    }
    const revision = this.newRevision();
    this.active = {
      doc,
      revision,
      savedAt: this.now(),
    };
    return revision;
  }
}

export class IndexedDbLocalStore implements LocalStore {
  private readonly dbName: string;
  private readonly newRevision: () => string;
  private readonly now: () => string;
  private readonly factory: IDBFactory | undefined;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(options?: {
    dbName?: string;
    newRevision?: () => string;
    now?: () => string;
    factory?: IDBFactory;
  }) {
    this.dbName = options?.dbName ?? "ontobob5";
    this.newRevision = options?.newRevision ?? defaultRevision;
    this.now = options?.now ?? defaultNow;
    this.factory = options?.factory ?? globalThis.indexedDB;
  }

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    if (!this.factory) {
      return Promise.reject(new Error("IndexedDB is unavailable"));
    }
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = this.factory!.open(this.dbName, 1);
      } catch (error) {
        reject(error);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("graphs")) {
          db.createObjectStore("graphs");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("Could not open local storage"));
      request.onblocked = () =>
        reject(new Error("Local storage is blocked"));
    });
    this.dbPromise.catch(() => {
      this.dbPromise = null;
    });
    return this.dbPromise;
  }

  private readKey(key: string): Promise<StoredEntry | null> {
    return this.open().then(
      (db) =>
        new Promise<StoredEntry | null>((resolve, reject) => {
          const tx = db.transaction("graphs", "readonly");
          const store = tx.objectStore("graphs");
          const request = store.get(key);
          let settled = false;
          const fail = (error: unknown) => {
            if (settled) return;
            settled = true;
            reject(
              error instanceof Error
                ? error
                : new Error("Could not read local storage"),
            );
          };
          request.onsuccess = () => {
            if (settled) return;
            settled = true;
            resolve((request.result as StoredEntry | undefined) ?? null);
          };
          request.onerror = () =>
            fail(request.error ?? new Error("Could not read local storage"));
          tx.onabort = () =>
            fail(tx.error ?? new Error("Could not read local storage"));
          tx.onerror = () =>
            fail(tx.error ?? new Error("Could not read local storage"));
        }),
    );
  }

  async boot(): Promise<StoredEntry | null> {
    return this.readKey("active");
  }

  async readPrevious(): Promise<StoredEntry | null> {
    return this.readKey("previous");
  }

  async save(
    doc: Document,
    options: SaveOptions = {},
  ): Promise<string> {
    const db = await this.open();
    return new Promise<string>((resolve, reject) => {
      const tx = db.transaction("graphs", "readwrite");
      const store = tx.objectStore("graphs");
      const getRequest = store.get("active");
      let settled = false;
      let conflict: RevisionConflictError | null = null;
      let writtenRevision: string | null = null;

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      const failWithDefault = () => {
        if (settled) return;
        if (conflict) {
          fail(conflict);
        } else {
          fail(
            tx.error instanceof Error
              ? tx.error
              : new Error("Could not save graph"),
          );
        }
      };

      tx.oncomplete = () => {
        if (settled) return;
        if (conflict) {
          fail(conflict);
          return;
        }
        if (writtenRevision === null) {
          fail(new Error("Could not save graph"));
          return;
        }
        settled = true;
        resolve(writtenRevision);
      };
      tx.onerror = () => failWithDefault();
      tx.onabort = () => failWithDefault();

      getRequest.onerror = () => {
        const error =
          getRequest.error ?? new Error("Could not read saved graph");
        conflict = null;
        fail(error);
        try {
          tx.abort();
        } catch {
          // Transaction already finished.
        }
      };
      getRequest.onsuccess = () => {
        const old = getRequest.result as StoredEntry | undefined;
        if (old) {
          if (options.expectedRevision !== old.revision) {
            conflict = new RevisionConflictError(
              "Graph changed in another tab",
            );
          }
        } else if (options.expectedRevision !== undefined) {
          conflict = new RevisionConflictError(
            "Graph changed in another tab",
          );
        }
        if (conflict) {
          try {
            tx.abort();
          } catch {
            fail(conflict);
          }
          return;
        }
        try {
          if (old && !options.preservePrevious) {
            store.put(old, "previous");
          }
          const revision = this.newRevision();
          const entry: StoredEntry = {
            doc,
            revision,
            savedAt: this.now(),
          };
          store.put(entry, "active");
          writtenRevision = revision;
        } catch (error) {
          fail(error);
          try {
            tx.abort();
          } catch {
            // Transaction already finished.
          }
        }
      };
    });
  }
}
