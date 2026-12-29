import { describe, expect, it } from "vitest";
import {
  MemoryLocalStore,
  RevisionConflictError,
} from "../../src/storage/local";
import { makeDoc } from "../domain/builders";

function setup() {
  let n = 0;
  let tick = 0;
  const store = new MemoryLocalStore({
    newRevision: () => `rev_${++n}`,
    now: () => `2026-01-01T00:00:0${tick++}.000Z`,
  });
  return store;
}

const doc = (name: string) => ({ ...makeDoc(), name });

describe("MemoryLocalStore", () => {
  it("starts empty with no previous save", async () => {
    const store = setup();
    await expect(store.boot()).resolves.toBeNull();
    await expect(store.readPrevious()).resolves.toBeNull();
  });

  it("saves the first document without a previous snapshot", async () => {
    const store = setup();
    const first = doc("First");
    const revision = await store.save(first, {
      expectedRevision: undefined,
    });
    expect(revision).toBe("rev_1");
    const active = await store.boot();
    expect(active).toEqual({
      doc: first,
      revision: "rev_1",
      savedAt: "2026-01-01T00:00:00.000Z",
    });
    await expect(store.readPrevious()).resolves.toBeNull();
  });

  it("moves the previous active into previous and returns new revisions", async () => {
    const store = setup();
    const first = doc("First");
    const second = doc("Second");
    const r1 = await store.save(first);
    expect(r1).toBe("rev_1");
    const r2 = await store.save(second, {
      expectedRevision: r1,
    });
    expect(r2).toBe("rev_2");
    const previous = await store.readPrevious();
    expect(previous).toEqual({
      doc: first,
      revision: r1,
      savedAt: "2026-01-01T00:00:00.000Z",
    });
    const active = await store.boot();
    expect(active).toEqual({
      doc: second,
      revision: r2,
      savedAt: "2026-01-01T00:00:01.000Z",
    });
  });

  it("leaves the previous slot untouched with preservePrevious", async () => {
    const store = setup();
    const first = doc("First");
    const second = doc("Second");
    const third = doc("Third");
    const r1 = await store.save(first);
    const r2 = await store.save(second, { expectedRevision: r1 });
    const before = await store.readPrevious();
    const r3 = await store.save(third, {
      expectedRevision: r2,
      preservePrevious: true,
    });
    expect(r3).toBe("rev_3");
    expect(await store.readPrevious()).toEqual(before);
    expect((await store.boot())?.doc).toEqual(third);
  });

  it("rejects stale expected revisions and leaves records unchanged", async () => {
    const store = setup();
    const first = doc("First");
    const r1 = await store.save(first);
    const second = doc("Second");
    await expect(
      store.save(second, { expectedRevision: "stale" }),
    ).rejects.toBeInstanceOf(RevisionConflictError);
    expect(await store.boot()).toMatchObject({
      doc: first,
      revision: r1,
    });
    expect(await store.readPrevious()).toBeNull();

    await expect(
      store.save(second, { expectedRevision: "stale" }),
    ).rejects.toThrow("Graph changed in another tab");
    await expect(
      store.save(second, { expectedRevision: r1 }),
    ).resolves.toBe("rev_2");
  });

  it("rejects an expected revision when no active record exists", async () => {
    const store = setup();
    await expect(
      store.save(doc("A"), { expectedRevision: "rev_9" }),
    ).rejects.toBeInstanceOf(RevisionConflictError);
    await expect(store.boot()).resolves.toBeNull();
  });
});
