import { describe, expect, it } from "vitest";
import {
  editorReducer,
  initialEditorState,
} from "../../src/app/editorReducer";
import { makeDoc } from "../domain/builders";

describe("editorReducer", () => {
  it("initializes with the present document only", () => {
    const doc = makeDoc();
    expect(initialEditorState(doc)).toEqual({ present: doc });
  });

  it("commits a new document and ignores same-reference commits", () => {
    const d0 = makeDoc({ id: "doc_0", name: "Graph 0" });
    const d1 = makeDoc({ id: "doc_1", name: "Graph 1" });
    const initial = initialEditorState(d0);
    expect(editorReducer(initial, { type: "commit", doc: d0 })).toBe(initial);
    const committed = editorReducer(initial, { type: "commit", doc: d1 });
    expect(committed).toEqual({ present: d1 });
    expect(Object.keys(committed)).toEqual(["present"]);
  });

  it("replaces the document on reset", () => {
    const d0 = makeDoc({ id: "doc_0" });
    const replacement = makeDoc({ id: "doc_1", name: "Replacement" });
    const next = editorReducer(initialEditorState(d0), {
      type: "reset",
      doc: replacement,
    });
    expect(next).toEqual({ present: replacement });
  });
});
