import type {
  ClassId,
  ConnectionId,
  Document,
  IndividualId,
  LayerName,
  LayerVisibility,
  Point,
  PropertyId,
  RemovalTarget,
} from "../domain/types";
import { INITIAL_CAMERA, type Camera } from "../canvas/camera";
import exampleSample from "../samples/example.json";

export type Panel =
  | "file"
  | "properties"
  | "find"
  | "help"
  | "facts"
  | "reason"
  | "owl"
  | null;
export type PickRole = "connection.range" | "link.target";
export type DraftAnchor = Point;

export type EditorDraft =
  | { kind: "class"; id?: ClassId; at: Point; anchor?: DraftAnchor }
  | {
      kind: "individual";
      id?: IndividualId;
      classId?: ClassId;
      at: Point;
      anchor?: DraftAnchor;
    }
  | {
      kind: "connection";
      propertyId?: PropertyId;
      domainId?: ClassId;
      at: Point;
      anchor?: DraftAnchor;
    }
  | {
      kind: "property";
      propertyId: PropertyId;
      focusConnectionId?: ConnectionId;
      anchor?: DraftAnchor;
    }
  | {
      kind: "link";
      id?: string;
      sourceId?: ClassId;
      at: Point;
      anchor?: DraftAnchor;
    }
  | {
      kind: "membership";
      id?: string;
      individualId?: IndividualId;
      classId?: ClassId;
      anchor?: DraftAnchor;
    }
  | {
      kind: "fact";
      id?: string;
      subjectId?: IndividualId;
      anchor?: DraftAnchor;
    }
  | { kind: "remove"; target: RemovalTarget; anchor?: DraftAnchor }
  | { kind: "graphName"; anchor?: DraftAnchor };

export type SessionState = {
  selection: string | null;
  highlightNodeId: string | null;
  layers: LayerVisibility;
  camera: Camera;
  activePanel: Panel;
  draft: EditorDraft | null;
  draftDirty: boolean;
  picking: PickRole | null;
  pick: { role: PickRole; nodeId: string; seq: number } | null;
  reasonerOn: boolean;
  inferredFocus: string | null;
};

export type SessionAction =
  | { type: "select"; id: string | null }
  | { type: "setHighlight"; on: boolean }
  | { type: "setLayer"; layer: LayerName; visible: boolean }
  | { type: "showLayers"; layers: LayerName[] }
  | { type: "setCamera"; camera: Camera }
  | { type: "setPanel"; panel: Panel }
  | { type: "openDraft"; draft: EditorDraft }
  | { type: "setDraftDirty"; dirty: boolean }
  | { type: "closeDraft" }
  | { type: "startPicking"; role: PickRole }
  | { type: "pick"; nodeId: string }
  | { type: "cancelPicking" }
  | { type: "setReasonerOn"; on: boolean }
  | { type: "setInferredFocus"; key: string | null }
  | { type: "reset"; layers?: LayerVisibility };

export const initialSession: SessionState = {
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
};

/** The bundled Example's stable document id (src/samples/example.json). */
export const EXAMPLE_DOCUMENT_ID: string = exampleSample.id;

/** True for the bundled Example, including edited, renamed and re-imported copies. */
export function isExampleDocument(doc: Pick<Document, "id">): boolean {
  return doc.id === EXAMPLE_DOCUMENT_ID;
}

/** Layers a document opens with: both for the Example, Classes only otherwise. */
export function initialLayersFor(doc: Pick<Document, "id">): LayerVisibility {
  return { classes: true, individuals: isExampleDocument(doc) };
}

/** The initial session for a document (boot seed; also the reset target). */
export function initialSessionFor(doc: Pick<Document, "id">): SessionState {
  return { ...initialSession, layers: initialLayersFor(doc) };
}

export function sessionReducer(
  state: SessionState,
  action: SessionAction,
): SessionState {
  switch (action.type) {
    case "select":
      return {
        ...state,
        selection: action.id,
        inferredFocus: null,
        highlightNodeId:
          state.highlightNodeId === null
            ? null
            : (action.id ?? state.highlightNodeId),
      };
    case "setHighlight":
      return {
        ...state,
        highlightNodeId: action.on ? state.selection : null,
      };
    case "setLayer":
      return {
        ...state,
        layers: { ...state.layers, [action.layer]: action.visible },
      };
    case "showLayers": {
      const next = { ...state.layers };
      let changed = false;
      for (const layer of action.layers) {
        if (!next[layer]) {
          next[layer] = true;
          changed = true;
        }
      }
      return changed ? { ...state, layers: next } : state;
    }
    case "setCamera":
      return { ...state, camera: action.camera };
    case "setPanel":
      return { ...state, activePanel: action.panel };
    case "openDraft": {
      const keepSemantic =
        (action.draft.kind !== "class" || action.draft.id !== undefined) &&
        (state.activePanel === "reason" || state.activePanel === "owl");
      return {
        ...state,
        draft: action.draft,
        draftDirty: false,
        picking: null,
        pick: null,
        activePanel: keepSemantic ? state.activePanel : null,
      };
    }
    case "setDraftDirty":
      return { ...state, draftDirty: action.dirty };
    case "closeDraft":
      return {
        ...state,
        draft: null,
        draftDirty: false,
        picking: null,
        pick: null,
      };
    case "startPicking":
      return { ...state, picking: action.role };
    case "pick": {
      if (state.picking === null) return state;
      return {
        ...state,
        picking: null,
        pick: {
          role: state.picking,
          nodeId: action.nodeId,
          seq: (state.pick?.seq ?? 0) + 1,
        },
      };
    }
    case "cancelPicking":
      return { ...state, picking: null };
    case "setReasonerOn":
      return {
        ...state,
        reasonerOn: action.on,
        inferredFocus: action.on ? state.inferredFocus : null,
      };
    case "setInferredFocus":
      return { ...state, inferredFocus: action.key };
    case "reset":
      return {
        selection: null,
        highlightNodeId: null,
        layers: action.layers ?? initialSession.layers,
        camera: INITIAL_CAMERA,
        activePanel: null,
        draft: null,
        draftDirty: false,
        picking: null,
        pick: null,
        reasonerOn: false,
        inferredFocus: null,
      };
    default:
      return state;
  }
}
