import type { EditorDraft, Panel } from "./sessionReducer";

export type DrawerCard =
  | "properties"
  | "facts"
  | "find"
  | "reason"
  | "owl"
  | "addClass";

export type DrawerCardMeta = { title: string; id: string; wide: boolean };

export const DRAWER_CARD_META: Record<DrawerCard, DrawerCardMeta> = {
  properties: { title: "Properties", id: "properties-drawer", wide: false },
  facts: { title: "Stated facts", id: "facts-drawer", wide: false },
  find: { title: "Find", id: "find-drawer", wide: false },
  reason: { title: "Reasoner", id: "reason-drawer", wide: false },
  owl: { title: "OWL", id: "owl-drawer", wide: true },
  addClass: { title: "Add class", id: "add-class-drawer", wide: false },
};

export function isNewClassDraft(
  draft: EditorDraft | null,
): draft is Extract<EditorDraft, { kind: "class" }> {
  return draft?.kind === "class" && draft.id === undefined;
}

export function drawerCardOf(
  panel: Panel,
  draft: EditorDraft | null,
): DrawerCard | null {
  if (isNewClassDraft(draft)) return "addClass"; // wins while present
  switch (panel) {
    case "properties":
    case "facts":
    case "find":
    case "reason":
    case "owl":
      return panel;
    default:
      return null; // help, file, null
  }
}
