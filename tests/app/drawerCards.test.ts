import { describe, expect, it } from "vitest";
import {
  DRAWER_CARD_META,
  drawerCardOf,
  isNewClassDraft,
  type DrawerCard,
} from "../../src/app/drawerCards";
import type { EditorDraft } from "../../src/app/sessionReducer";

const at = { x: 0, y: 0 };
const newClassDraft: EditorDraft = { kind: "class", at };
const editClassDraft: EditorDraft = { kind: "class", id: "c1", at };
const panelCards = ["properties", "facts", "find", "reason", "owl"] as const;

describe("drawerCards", () => {
  it("maps the five panel cards to themselves", () => {
    for (const panel of panelCards) {
      expect(drawerCardOf(panel, null)).toBe(panel);
    }
  });

  it("maps help, file and null to no drawer card", () => {
    expect(drawerCardOf("help", null)).toBeNull();
    expect(drawerCardOf("file", null)).toBeNull();
    expect(drawerCardOf(null, null)).toBeNull();
  });

  it("shows the add-class drawer for a new-class draft", () => {
    expect(drawerCardOf(null, newClassDraft)).toBe("addClass");
    expect(drawerCardOf("reason", newClassDraft)).toBe("addClass");
  });

  it("lets the new-class draft win over a panel defensively", () => {
    for (const panel of panelCards) {
      expect(drawerCardOf(panel, newClassDraft)).toBe("addClass");
    }
  });

  it("recognises only a class draft without an id as a new class", () => {
    expect(isNewClassDraft(newClassDraft)).toBe(true);
    expect(isNewClassDraft(editClassDraft)).toBe(false);
    expect(isNewClassDraft(null)).toBe(false);
    expect(isNewClassDraft({ kind: "individual", at })).toBe(false);
    expect(isNewClassDraft({ kind: "property", propertyId: "p1" })).toBe(false);
    expect(isNewClassDraft({ kind: "graphName" })).toBe(false);
  });

  it("keeps the locked card metadata", () => {
    const cards = Object.keys(DRAWER_CARD_META) as DrawerCard[];
    expect(cards.sort()).toEqual(
      ["properties", "facts", "find", "reason", "owl", "addClass"].sort(),
    );
    expect(DRAWER_CARD_META.properties).toEqual({
      title: "Properties",
      id: "properties-drawer",
      wide: false,
    });
    expect(DRAWER_CARD_META.facts).toEqual({
      title: "Stated facts",
      id: "facts-drawer",
      wide: false,
    });
    expect(DRAWER_CARD_META.find).toEqual({
      title: "Find",
      id: "find-drawer",
      wide: false,
    });
    expect(DRAWER_CARD_META.reason).toEqual({
      title: "Reasoner",
      id: "reason-drawer",
      wide: false,
    });
    expect(DRAWER_CARD_META.owl).toEqual({
      title: "OWL",
      id: "owl-drawer",
      wide: true,
    });
    expect(DRAWER_CARD_META.addClass).toEqual({
      title: "Add class",
      id: "add-class-drawer",
      wide: false,
    });
    const ids = cards.map((card) => DRAWER_CARD_META[card].id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(cards.filter((card) => DRAWER_CARD_META[card].wide)).toEqual([
      "owl",
    ]);
    expect(cards.map((card) => DRAWER_CARD_META[card].title).sort()).toEqual(
      ["Add class", "Find", "OWL", "Properties", "Reasoner", "Stated facts"],
    );
  });
});
