import { describe, expect, it } from "vitest";
import { INITIAL_CAMERA } from "../../src/canvas/camera";
import {
  EXAMPLE_DOCUMENT_ID,
  initialLayersFor,
  initialSession,
  initialSessionFor,
  isExampleDocument,
  sessionReducer,
  type SessionState,
} from "../../src/app/sessionReducer";
import example from "../../src/samples/example.json";

const draft = {
  kind: "class" as const,
  at: { x: 10, y: 20 },
};

describe("sessionReducer", () => {
  it("has the documented initial values", () => {
    expect(initialSession).toEqual({
      selection: null,
      highlightNodeId: null,
      layers: { classes: true, individuals: false },
      camera: INITIAL_CAMERA,
      activePanel: null,
      draft: null,
      draftDirty: false,
      picking: null,
      pick: null,
      reasonerOn: false,
      inferredFocus: null,
    });
  });

  it("identifies the bundled Example by its document id, not by its name", () => {
    expect(isExampleDocument(example)).toBe(true);
    const renamed = { ...example, name: "Renamed" };
    expect(isExampleDocument(renamed)).toBe(true);
    expect(isExampleDocument({ id: "doc_other" })).toBe(false);
    expect(EXAMPLE_DOCUMENT_ID).toBe("2a87bb9d-b8d6-4067-8979-3241360964af");
  });

  it("starts the Example session with both layers and others with Classes only", () => {
    const exampleSession = initialSessionFor(example);
    expect(exampleSession.layers).toEqual({ classes: true, individuals: true });
    expect(exampleSession).toEqual({
      ...initialSession,
      layers: { classes: true, individuals: true },
    });
    expect(initialSessionFor({ id: "doc_other" })).toEqual(initialSession);
    expect(initialLayersFor(example)).toEqual({ classes: true, individuals: true });
    expect(initialLayersFor({ id: "doc_other" })).toEqual({
      classes: true,
      individuals: false,
    });
  });

  it("resets to the layers handed in for the incoming document", () => {
    let state: SessionState = {
      ...initialSession,
      selection: "c_person",
      layers: { classes: false, individuals: false },
      camera: { x: 10, y: 20, z: 2 },
    };
    state = sessionReducer(state, {
      type: "reset",
      layers: { classes: true, individuals: true },
    });
    expect(state).toEqual({
      ...initialSession,
      layers: { classes: true, individuals: true },
    });
  });

  it("opens, dirties and closes a draft", () => {
    let state: SessionState = {
      ...initialSession,
      selection: "node_1",
      activePanel: "find",
      picking: "connection.range",
      pick: { role: "connection.range", nodeId: "n1", seq: 1 },
    };
    state = sessionReducer(state, { type: "openDraft", draft });
    expect(state.draft).toBe(draft);
    expect(state.draftDirty).toBe(false);
    expect(state.activePanel).toBeNull();
    expect(state.picking).toBeNull();
    expect(state.pick).toBeNull();
    expect(state.selection).toBe("node_1");

    state = sessionReducer(state, { type: "setDraftDirty", dirty: true });
    expect(state.draftDirty).toBe(true);

    state = sessionReducer(state, { type: "closeDraft" });
    expect(state.draft).toBeNull();
    expect(state.draftDirty).toBe(false);
    expect(state.picking).toBeNull();
    expect(state.pick).toBeNull();
  });

  it("clears a semantic panel when a new-class draft opens", () => {
    for (const panel of ["reason", "owl"] as const) {
      const state = sessionReducer(
        { ...initialSession, activePanel: panel },
        { type: "openDraft", draft: { kind: "class", at: { x: 10, y: 20 } } },
      );
      expect(state.activePanel).toBeNull();
      expect(state.draft).toEqual({
        kind: "class",
        at: { x: 10, y: 20 },
      });
      expect(state.draftDirty).toBe(false);
    }
  });

  it("keeps a semantic panel when an edit-class draft opens", () => {
    for (const panel of ["reason", "owl"] as const) {
      const state = sessionReducer(
        { ...initialSession, activePanel: panel },
        {
          type: "openDraft",
          draft: { kind: "class", id: "c1", at: { x: 10, y: 20 } },
        },
      );
      expect(state.activePanel).toBe(panel);
      expect(state.draftDirty).toBe(false);
    }
  });

  it("keeps the old truth table for other draft kinds", () => {
    const state = sessionReducer(
      { ...initialSession, activePanel: "owl" },
      { type: "openDraft", draft: { kind: "individual", at: { x: 0, y: 0 } } },
    );
    expect(state.activePanel).toBe("owl");
    expect(state.draft?.kind).toBe("individual");

    const fromPanel = sessionReducer(
      { ...initialSession, activePanel: "properties" },
      { type: "openDraft", draft: { kind: "individual", at: { x: 0, y: 0 } } },
    );
    expect(fromPanel.activePanel).toBeNull();
  });

  it("tracks picking role and sequence numbers", () => {
    let state = sessionReducer(initialSession, {
      type: "startPicking",
      role: "connection.range",
    });
    expect(state.picking).toBe("connection.range");
    state = sessionReducer(state, { type: "pick", nodeId: "c_water" });
    expect(state.picking).toBeNull();
    expect(state.pick).toEqual({
      role: "connection.range",
      nodeId: "c_water",
      seq: 1,
    });

    state = sessionReducer(state, {
      type: "startPicking",
      role: "link.target",
    });
    state = sessionReducer(state, { type: "pick", nodeId: "c_pet" });
    expect(state.pick).toEqual({
      role: "link.target",
      nodeId: "c_pet",
      seq: 2,
    });

    state = sessionReducer(state, {
      type: "startPicking",
      role: "connection.range",
    });
    state = sessionReducer(state, { type: "cancelPicking" });
    expect(state.picking).toBeNull();
    expect(state.pick?.nodeId).toBe("c_pet");
  });

  it("selects and clears inferred focus", () => {
    let state = sessionReducer(initialSession, {
      type: "setInferredFocus",
      key: "i_tom|p_owns|i_rex",
    });
    expect(state.inferredFocus).toBe("i_tom|p_owns|i_rex");
    state = sessionReducer(state, { type: "select", id: "c_person" });
    expect(state.selection).toBe("c_person");
    expect(state.inferredFocus).toBeNull();

    let pickingState = sessionReducer(state, {
      type: "startPicking",
      role: "link.target",
    });
    pickingState = sessionReducer(pickingState, {
      type: "select",
      id: "c_pet",
    });
    expect(pickingState.selection).toBe("c_pet");
    expect(pickingState.picking).toBe("link.target");
  });

  it("toggles layers independently and allows both hidden", () => {
    let state = sessionReducer(initialSession, {
      type: "setLayer",
      layer: "individuals",
      visible: true,
    });
    expect(state.layers).toEqual({ classes: true, individuals: true });
    state = sessionReducer(state, {
      type: "setLayer",
      layer: "classes",
      visible: false,
    });
    expect(state.layers).toEqual({ classes: false, individuals: true });
    state = sessionReducer(state, {
      type: "setLayer",
      layer: "individuals",
      visible: false,
    });
    expect(state.layers).toEqual({ classes: false, individuals: false });
    state = sessionReducer(state, {
      type: "setLayer",
      layer: "classes",
      visible: true,
    });
    expect(state.layers).toEqual({ classes: true, individuals: false });
  });

  it("showLayers only turns listed layers on and leaves others unchanged", () => {
    let state = sessionReducer(initialSession, {
      type: "setLayer",
      layer: "classes",
      visible: false,
    });
    state = sessionReducer(state, {
      type: "showLayers",
      layers: ["individuals"],
    });
    expect(state.layers).toEqual({ classes: false, individuals: true });

    const withClasses = sessionReducer(state, {
      type: "showLayers",
      layers: ["classes", "classes"],
    });
    expect(withClasses.layers).toEqual({ classes: true, individuals: true });

    const alreadyOn = sessionReducer(withClasses, {
      type: "showLayers",
      layers: ["classes", "individuals"],
    });
    expect(alreadyOn.layers).toEqual({ classes: true, individuals: true });

    const unchanged = sessionReducer(alreadyOn, {
      type: "showLayers",
      layers: [],
    });
    expect(unchanged.layers).toEqual({ classes: true, individuals: true });
  });

  it("updates camera and panel", () => {
    let state = sessionReducer(initialSession, {
      type: "setCamera",
      camera: { x: 10, y: -20, z: 1.5 },
    });
    expect(state.camera).toEqual({ x: 10, y: -20, z: 1.5 });
    state = sessionReducer(state, { type: "setPanel", panel: "reason" });
    expect(state.activePanel).toBe("reason");
    state = sessionReducer(state, { type: "setPanel", panel: "facts" });
    expect(state.activePanel).toBe("facts");
  });

  it("clears inferred focus when reasoning is turned off", () => {
    let state = sessionReducer(initialSession, {
      type: "setInferredFocus",
      key: "key",
    });
    state = sessionReducer(state, { type: "setReasonerOn", on: true });
    expect(state.reasonerOn).toBe(true);
    expect(state.inferredFocus).toBe("key");
    state = sessionReducer(state, { type: "setReasonerOn", on: false });
    expect(state.reasonerOn).toBe(false);
    expect(state.inferredFocus).toBeNull();
  });

  it("turns the highlight on for the selected node and off again", () => {
    let state = sessionReducer(initialSession, {
      type: "setHighlight",
      on: true,
    });
    expect(state.highlightNodeId).toBeNull();

    state = sessionReducer(initialSession, {
      type: "select",
      id: "c_person",
    });
    expect(state.highlightNodeId).toBeNull();
    state = sessionReducer(state, { type: "setHighlight", on: true });
    expect(state.highlightNodeId).toBe("c_person");

    state = sessionReducer(state, { type: "setHighlight", on: false });
    expect(state.highlightNodeId).toBeNull();
    expect(state.selection).toBe("c_person");
  });

  it("moves the highlight with a node selection and keeps it when selection is cleared", () => {
    let state = sessionReducer(initialSession, {
      type: "select",
      id: "c_person",
    });
    state = sessionReducer(state, { type: "setHighlight", on: true });
    state = sessionReducer(state, { type: "select", id: "c_pet" });
    expect(state.selection).toBe("c_pet");
    expect(state.highlightNodeId).toBe("c_pet");

    state = sessionReducer(state, { type: "select", id: null });
    expect(state.selection).toBeNull();
    expect(state.highlightNodeId).toBe("c_pet");
  });

  it("leaves the highlight anchor alone on unrelated session actions", () => {
    let state = sessionReducer(initialSession, {
      type: "select",
      id: "c_person",
    });
    state = sessionReducer(state, { type: "setHighlight", on: true });
    state = sessionReducer(state, { type: "setPanel", panel: "help" });
    state = sessionReducer(state, {
      type: "setLayer",
      layer: "individuals",
      visible: true,
    });
    state = sessionReducer(state, {
      type: "setCamera",
      camera: { x: 1, y: 2, z: 3 },
    });
    state = sessionReducer(state, {
      type: "setInferredFocus",
      key: "inferred-key",
    });
    expect(state.highlightNodeId).toBe("c_person");
    expect(state.selection).toBe("c_person");
  });

  it("resets every session field and restores default layers", () => {
    let state: SessionState = {
      selection: "c_person",
      highlightNodeId: "c_person",
      layers: { classes: false, individuals: true },
      camera: { x: 10, y: 20, z: 2 },
      activePanel: "reason",
      draft,
      draftDirty: true,
      picking: "connection.range",
      pick: { role: "connection.range", nodeId: "n1", seq: 4 },
      reasonerOn: true,
      inferredFocus: "key",
    };
    state = sessionReducer(state, { type: "reset" });
    expect(state).toEqual(initialSession);
    expect(state.layers).toEqual({ classes: true, individuals: false });
    expect(state.camera).toBe(INITIAL_CAMERA);
  });
});
