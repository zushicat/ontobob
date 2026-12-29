import { describe, expect, it } from "vitest";
import {
  cleanName,
  iriLocalName,
  isReservedPropertyName,
  RESERVED_PROPERTY_NAMES,
} from "../../src/domain/names";

describe("cleanName", () => {
  it("trims whitespace and normalizes to NFC", () => {
    expect(cleanName("  drinks  ")).toBe("drinks");
    expect(cleanName(" Cafe\u0301 ")).toBe("Café");
    expect(cleanName("\t Person \n")).toBe("Person");
  });

  it("keeps an empty result empty so callers can reject it", () => {
    expect(cleanName("   ")).toBe("");
  });
});

describe("reserved property names", () => {
  it("lists type, subClassOf and disjointWith", () => {
    expect(RESERVED_PROPERTY_NAMES).toEqual([
      "type",
      "subClassOf",
      "disjointWith",
    ]);
    expect(isReservedPropertyName("type")).toBe(true);
    expect(isReservedPropertyName("subClassOf")).toBe(true);
    expect(isReservedPropertyName("disjointWith")).toBe(true);
    expect(isReservedPropertyName("Type")).toBe(false);
    expect(isReservedPropertyName("drinks")).toBe(false);
  });
});

describe("iriLocalName", () => {
  it("keeps ASCII names intact", () => {
    expect(iriLocalName("Person")).toBe("Person");
    expect(iriLocalName("drinks")).toBe("drinks");
    expect(iriLocalName("snake_case")).toBe("snake_case");
  });

  it("replaces runs of non-name characters with a single underscore", () => {
    expect(iriLocalName("Data pipeline")).toBe("Data_pipeline");
    expect(iriLocalName("Person → Pet")).toBe("Person_Pet");
    expect(iriLocalName("foo--bar")).toBe("foo_bar");
    expect(iriLocalName("A/B")).toBe("A_B");
  });

  it("trims surrounding underscores and falls back to _", () => {
    expect(iriLocalName(" spaced!! name ")).toBe("spaced_name");
    expect(iriLocalName("---")).toBe("_");
    expect(iriLocalName("")).toBe("_");
    expect(iriLocalName("  !!  ")).toBe("_");
  });
});
