import { describe, expect, it } from "vitest";
import { bootPersistence } from "../../src/app/persistence";
import type { Document } from "../../src/domain/types";
import {
  MemoryLocalStore,
  type LocalStore,
  type StoredEntry,
} from "../../src/storage/local";
import { makePetsDoc, seqEnv } from "../domain/builders";

const doc = (name: string): Document => ({
  ...makePetsDoc(),
  id: `doc_${name.toLowerCase()}`,
  name,
});

describe("bootPersistence", () => {
  it("creates and persists an empty document on a fresh store", async () => {
    const store = new MemoryLocalStore({
      newRevision: () => "rev_boot",
      now: () => "2026-01-01T00:00:00.000Z",
    });
    const boot = await bootPersistence({
      store,
      env: seqEnv("id"),
    });
    expect(boot.persistenceEnabled).toBe(true);
    expect(boot.store).toBe(store);
    expect(boot.revision).toBe("rev_boot");
    expect(boot.failure).toBeUndefined();
    expect(boot.initialDoc).toMatchObject({
      schemaVersion: 5,
      name: "Untitled",
      classes: [],
      individuals: [],
      properties: [],
    });
    const active = await store.boot();
    expect(active).toEqual({
      doc: boot.initialDoc,
      revision: "rev_boot",
      savedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(await store.readPrevious()).toBeNull();
  });

  it("loads a valid active document with its revision", async () => {
    const store = new MemoryLocalStore({
      newRevision: () => "rev_valid",
    });
    const saved = doc("Pets");
    const revision = await store.save(saved);
    const boot = await bootPersistence({ store });
    expect(boot.persistenceEnabled).toBe(true);
    expect(boot.store).toBe(store);
    expect(boot.initialDoc).toBe(saved);
    expect(boot.revision).toBe(revision);
    expect(boot.failure).toBeUndefined();
  });

  it("keeps a corrupt active untouched and disables persistence", async () => {
    const store = new MemoryLocalStore({
      newRevision: () => "rev_corrupt",
    });
    const corrupt = { schemaVersion: 5, broken: true } as unknown as Document;
    const revision = await store.save(corrupt);
    const boot = await bootPersistence({
      store,
      env: seqEnv("id"),
    });
    expect(boot.persistenceEnabled).toBe(false);
    expect(boot.store).toBe(store);
    expect(boot.initialDoc.name).toBe("Untitled");
    expect(boot.initialDoc.classes).toEqual([]);
    expect(boot.revision).toBe(revision);
    expect(boot.failure).toBe(
      "Saved data is unreadable. Recover the previous save or import a file before editing.",
    );
    const after = await store.boot();
    expect(after?.doc).toBe(corrupt);
    expect(after?.revision).toBe(revision);
    expect(await store.readPrevious()).toBeNull();
  });

  it("falls back to memory mode when the store cannot be opened", async () => {
    const failing: LocalStore = {
      async boot(): Promise<StoredEntry | null> {
        throw new Error("open failed");
      },
      async readPrevious(): Promise<StoredEntry | null> {
        return null;
      },
      async save(): Promise<string> {
        throw new Error("unavailable");
      },
    };
    const boot = await bootPersistence({ store: failing });
    expect(boot.persistenceEnabled).toBe(false);
    expect(boot.store).toBeNull();
    expect(boot.initialDoc.name).toBe("Untitled");
    expect(boot.failure).toBe(
      "Local data unavailable. Check recovery or export before editing.",
    );
  });

  it("falls back to memory mode when the empty document cannot be saved", async () => {
    const failing: LocalStore = {
      async boot(): Promise<StoredEntry | null> {
        return null;
      },
      async readPrevious(): Promise<StoredEntry | null> {
        return null;
      },
      async save(): Promise<string> {
        throw new Error("quota exceeded");
      },
    };
    const boot = await bootPersistence({ store: failing });
    expect(boot.persistenceEnabled).toBe(false);
    expect(boot.store).toBeNull();
    expect(boot.initialDoc.name).toBe("Untitled");
    expect(boot.failure).toBe(
      "Local data unavailable. Export to keep changes.",
    );
  });
});
