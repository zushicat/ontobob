import type { Document } from "../domain/types";

export type EditorState = {
  present: Document;
};

export type EditorAction =
  | { type: "commit"; doc: Document }
  | { type: "reset"; doc: Document };

export function initialEditorState(doc: Document): EditorState {
  return { present: doc };
}

export function editorReducer(
  state: EditorState,
  action: EditorAction,
): EditorState {
  switch (action.type) {
    case "commit":
      if (action.doc === state.present) return state;
      return { present: action.doc };
    case "reset":
      return { present: action.doc };
    default:
      return state;
  }
}
