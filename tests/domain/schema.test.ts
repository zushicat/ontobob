import { describe, expect, it } from "vitest";
import {
  ValidationError,
  assertValid,
  validateDocument,
  validationIssues,
} from "../../src/domain/schema";
import type { Document } from "../../src/domain/types";
import { makeDoc, makeDrinksDoc, makePetsDoc } from "./builders";

const issueAt = (input: unknown, path: string) =>
  validationIssues(input).find((issue) => issue.path === path);

const clone = <T>(value: T): T => structuredClone(value);

describe("valid documents", () => {
  it("accepts an empty document and returns the same object", () => {
    const doc = makeDoc();
    expect(validationIssues(doc)).toEqual([]);
    expect(validateDocument(doc)).toBe(doc);
    expect(() => assertValid(doc)).not.toThrow();
  });

  it("accepts Drinks and Pets shaped documents", () => {
    const drinks = makeDrinksDoc();
    const pets = makePetsDoc();
    expect(validationIssues(drinks)).toEqual([]);
    expect(validationIssues(pets)).toEqual([]);
    expect(validateDocument(drinks)).toBe(drinks);
    expect(validateDocument(pets)).toBe(pets);
  });
});

describe("shape and schema version", () => {
  it("rejects non-object input with a document-level shape issue", () => {
    for (const input of [null, undefined, [], "doc", 3]) {
      const issues = validationIssues(input);
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ path: "document", code: "shape" });
    }
  });

  it("rejects an unsupported or missing schemaVersion", () => {
    const wrong = { ...makeDoc(), schemaVersion: 4 };
    expect(issueAt(wrong, "schemaVersion")).toMatchObject({ code: "schema" });
    const missing = clone(makeDoc()) as Record<string, unknown>;
    delete missing.schemaVersion;
    expect(issueAt(missing, "schemaVersion")).toMatchObject({
      code: "schema",
    });
  });

  it("rejects unknown document and record fields", () => {
    const extraDoc = { ...makeDoc(), savedAt: "now" };
    expect(issueAt(extraDoc, "savedAt")).toMatchObject({ code: "shape" });

    const extraRecord = makeDoc({
      classes: [{ id: "c_a", name: "A", extra: true } as never],
      positions: [{ nodeId: "c_a", x: 0, y: 0 }],
    });
    expect(issueAt(extraRecord, "classes[0].extra")).toMatchObject({
      code: "shape",
    });
  });

  it("rejects non-array collections and wrong field types", () => {
    const badCollection = { ...makeDoc(), classes: "nope" };
    expect(issueAt(badCollection, "classes")).toMatchObject({ code: "shape" });

    const badType = makeDoc({
      classes: [{ id: 7, name: "A" } as never],
      positions: [{ nodeId: "7", x: 0, y: 0 }],
    });
    expect(issueAt(badType, "classes[0].id")).toMatchObject({ code: "shape" });
  });

  it("requires a non-empty document id and name", () => {
    expect(issueAt(makeDoc({ id: "" }), "id")).toMatchObject({ code: "id" });
    expect(issueAt(makeDoc({ name: "   " }), "name")).toMatchObject({
      code: "name",
    });
  });
});

describe("ids", () => {
  it("rejects duplicate IDs across different collections", () => {
    const doc = makeDoc({
      classes: [{ id: "same", name: "A" }],
      properties: [{ id: "same", name: "p" }],
      positions: [{ nodeId: "same", x: 0, y: 0 }],
    });
    const issues = validationIssues(doc);
    expect(
      issues.some(
        (issue) => issue.path === "properties[0].id" && issue.code === "id",
      ),
    ).toBe(true);
  });

  it("rejects empty record IDs", () => {
    const doc = makeDoc({
      classes: [{ id: "", name: "A" }],
    });
    expect(issueAt(doc, "classes[0].id")).toMatchObject({ code: "id" });
  });
});

describe("names", () => {
  it("rejects a duplicate name across class and property", () => {
    const doc = makeDoc({
      classes: [{ id: "c_1", name: "Thing" }],
      properties: [{ id: "p_1", name: "Thing" }],
      positions: [{ nodeId: "c_1", x: 0, y: 0 }],
    });
    expect(issueAt(doc, "properties[0].name")).toMatchObject({
      code: "name",
      message: "Thing already exists",
    });
  });

  it("rejects untrimmed, unnormalized and empty names", () => {
    const doc = makeDoc({
      classes: [
        { id: "c_1", name: " A " },
        { id: "c_2", name: "" },
      ],
      positions: [
        { nodeId: "c_1", x: 0, y: 0 },
        { nodeId: "c_2", x: 300, y: 0 },
      ],
    });
    expect(issueAt(doc, "classes[0].name")).toMatchObject({ code: "name" });
    expect(issueAt(doc, "classes[1].name")).toMatchObject({
      code: "name",
      message: "Enter a name",
    });
  });

  it("rejects reserved property names but allows them on classes", () => {
    for (const name of ["type", "subClassOf", "disjointWith"]) {
      const doc = makeDoc({ properties: [{ id: "p_1", name }] });
      expect(issueAt(doc, "properties[0].name")).toMatchObject({
        code: "reserved",
      });
    }
    const classNamedType = makeDoc({
      classes: [{ id: "c_1", name: "type" }],
      positions: [{ nodeId: "c_1", x: 0, y: 0 }],
    });
    expect(validationIssues(classNamedType)).toEqual([]);
  });
});

describe("properties", () => {
  it("rejects asymmetric inverse links with one issue", () => {
    const doc = makeDoc({
      properties: [
        { id: "p_a", name: "a", inverseOfId: "p_b" },
        { id: "p_b", name: "b" },
      ],
    });
    const issues = validationIssues(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      path: "properties[0].inverseOfId",
      code: "inverse",
    });
  });

  it("rejects self-inverse and unknown inverse properties", () => {
    const self = makeDoc({
      properties: [{ id: "p_a", name: "a", inverseOfId: "p_a" }],
    });
    expect(issueAt(self, "properties[0].inverseOfId")).toMatchObject({
      code: "inverse",
    });

    const unknown = makeDoc({
      properties: [{ id: "p_a", name: "a", inverseOfId: "missing" }],
    });
    expect(issueAt(unknown, "properties[0].inverseOfId")).toMatchObject({
      code: "reference",
    });
  });

  it("accepts a symmetric inverse pair", () => {
    const doc = makeDoc({
      properties: [
        { id: "p_a", name: "a", inverseOfId: "p_b" },
        { id: "p_b", name: "b", inverseOfId: "p_a" },
      ],
    });
    expect(validationIssues(doc)).toEqual([]);
  });
});

describe("connections", () => {
  it("rejects duplicate complete and partial connections", () => {
    const doc = makeDrinksDoc();
    doc.propertyConnections.push({
      id: "pc_dupe",
      propertyId: "p_drinks",
      domainId: "c_person",
      rangeId: "c_water",
    });
    expect(issueAt(doc, "propertyConnections[2]")).toMatchObject({
      code: "duplicate",
    });

    const partial = makeDrinksDoc();
    partial.propertyConnections.push(
      {
        id: "pc_partial_1",
        propertyId: "p_drinks",
        domainId: "c_person",
      },
      {
        id: "pc_partial_2",
        propertyId: "p_drinks",
        domainId: "c_person",
      },
    );
    expect(issueAt(partial, "propertyConnections[3]")).toMatchObject({
      code: "duplicate",
    });
  });

  it("rejects a connection with neither side", () => {
    const doc = makeDrinksDoc();
    doc.propertyConnections.push({
      id: "pc_blank",
      propertyId: "p_drinks",
    });
    expect(issueAt(doc, "propertyConnections[2]")).toMatchObject({
      code: "connection",
    });
  });

  it("accepts a self-loop and a property with zero connections", () => {
    const doc = makeDrinksDoc();
    doc.propertyConnections.push({
      id: "pc_loop",
      propertyId: "p_drinks",
      domainId: "c_water",
      rangeId: "c_water",
    });
    doc.properties.push({ id: "p_empty", name: "empty" });
    expect(validationIssues(doc)).toEqual([]);
  });

  it("rejects unknown property and class references", () => {
    const doc = makeDrinksDoc();
    doc.propertyConnections = [
      {
        id: "pc_1",
        propertyId: "p_missing",
        domainId: "c_missing",
        rangeId: "c_water",
      },
    ];
    const issues = validationIssues(doc);
    expect(
      issues.find((issue) => issue.path === "propertyConnections[0].propertyId"),
    ).toMatchObject({ code: "reference" });
    expect(
      issues.find((issue) => issue.path === "propertyConnections[0].domainId"),
    ).toMatchObject({ code: "reference" });
  });
});

describe("class links", () => {
  const twoClasses = (links: Document["classLinks"]) =>
    makeDoc({
      classes: [
        { id: "c_a", name: "A" },
        { id: "c_b", name: "B" },
        { id: "c_c", name: "C" },
      ],
      classLinks: links,
      positions: [
        { nodeId: "c_a", x: 0, y: 0 },
        { nodeId: "c_b", x: 300, y: 0 },
        { nodeId: "c_c", x: 600, y: 0 },
      ],
    });

  it("rejects non-canonical disjoint order and duplicate reversed pairs", () => {
    const nonCanonical = twoClasses([
      {
        id: "l_1",
        kind: "disjoint",
        sourceId: "c_b",
        targetId: "c_a",
      },
    ]);
    expect(issueAt(nonCanonical, "classLinks[0]")).toMatchObject({
      code: "reference",
    });

    const duplicate = twoClasses([
      { id: "l_1", kind: "disjoint", sourceId: "c_a", targetId: "c_b" },
      { id: "l_2", kind: "disjoint", sourceId: "c_b", targetId: "c_a" },
    ]);
    const issues = validationIssues(duplicate);
    expect(issues.some((issue) => issue.code === "duplicate")).toBe(true);
  });

  it("rejects duplicate subclass links, self-subclassing and cycles", () => {
    const duplicate = twoClasses([
      { id: "l_1", kind: "subclass", sourceId: "c_a", targetId: "c_b" },
      { id: "l_2", kind: "subclass", sourceId: "c_a", targetId: "c_b" },
    ]);
    expect(issueAt(duplicate, "classLinks[1]")).toMatchObject({
      code: "duplicate",
    });

    const self = twoClasses([
      { id: "l_1", kind: "subclass", sourceId: "c_a", targetId: "c_a" },
    ]);
    expect(issueAt(self, "classLinks[0]")).toMatchObject({ code: "cycle" });

    const cycle = twoClasses([
      { id: "l_1", kind: "subclass", sourceId: "c_a", targetId: "c_b" },
      { id: "l_2", kind: "subclass", sourceId: "c_b", targetId: "c_c" },
      { id: "l_3", kind: "subclass", sourceId: "c_c", targetId: "c_a" },
    ]);
    const cycleIssues = validationIssues(cycle).filter(
      (issue) => issue.code === "cycle",
    );
    expect(cycleIssues.length).toBeGreaterThan(0);
    expect(cycleIssues[0].message).toBe("This creates a subclass cycle");
  });

  it("allows subclass and disjoint links on the same class pair", () => {
    const doc = twoClasses([
      { id: "l_1", kind: "subclass", sourceId: "c_a", targetId: "c_b" },
      { id: "l_2", kind: "disjoint", sourceId: "c_a", targetId: "c_b" },
    ]);
    expect(validationIssues(doc)).toEqual([]);
  });

  it("rejects unknown class references in links", () => {
    const doc = twoClasses([
      { id: "l_1", kind: "subclass", sourceId: "c_missing", targetId: "c_b" },
    ]);
    expect(issueAt(doc, "classLinks[0].sourceId")).toMatchObject({
      code: "reference",
    });
  });
});

describe("memberships and assertions", () => {
  const base = () =>
    makeDoc({
      classes: [{ id: "c_1", name: "C" }],
      individuals: [
        { id: "i_1", name: "Tom" },
        { id: "i_2", name: "Rex" },
      ],
      properties: [{ id: "p_1", name: "owns" }],
      positions: [
        { nodeId: "c_1", x: 0, y: 0 },
        { nodeId: "i_1", x: 0, y: 200 },
        { nodeId: "i_2", x: 300, y: 200 },
      ],
    });

  it("rejects duplicate membership and unknown references", () => {
    const doc = base();
    doc.memberships.push(
      { id: "m_1", individualId: "i_1", classId: "c_1" },
      { id: "m_2", individualId: "i_1", classId: "c_1" },
    );
    expect(issueAt(doc, "memberships[1]")).toMatchObject({
      code: "duplicate",
    });

    const unknown = base();
    unknown.memberships.push({
      id: "m_1",
      individualId: "i_missing",
      classId: "c_1",
    });
    expect(issueAt(unknown, "memberships[0].individualId")).toMatchObject({
      code: "reference",
    });
  });

  it("rejects duplicate assertions and unknown references", () => {
    const doc = base();
    doc.assertions.push(
      {
        id: "a_1",
        subjectId: "i_1",
        propertyId: "p_1",
        objectId: "i_2",
      },
      {
        id: "a_2",
        subjectId: "i_1",
        propertyId: "p_1",
        objectId: "i_2",
      },
    );
    expect(issueAt(doc, "assertions[1]")).toMatchObject({
      code: "duplicate",
    });

    const unknown = base();
    unknown.assertions.push({
      id: "a_1",
      subjectId: "i_1",
      propertyId: "p_missing",
      objectId: "i_missing",
    });
    const issues = validationIssues(unknown);
    expect(
      issues.find((issue) => issue.path === "assertions[0].propertyId"),
    ).toMatchObject({ code: "reference" });
    expect(
      issues.find((issue) => issue.path === "assertions[0].objectId"),
    ).toMatchObject({ code: "reference" });
  });
});

describe("positions", () => {
  it("rejects missing, extra, duplicate and non-finite positions", () => {
    const missing = makeDrinksDoc();
    missing.positions = missing.positions.filter(
      (position) => position.nodeId !== "c_person",
    );
    const missingIssue = validationIssues(missing).find(
      (issue) => issue.code === "position",
    );
    expect(missingIssue).toMatchObject({ path: "positions" });
    expect(missingIssue?.message).toContain("Person");

    const extra = makeDrinksDoc();
    extra.positions.push({ nodeId: "p_drinks", x: 0, y: 0 });
    expect(issueAt(extra, `positions[3].nodeId`)).toMatchObject({
      code: "position",
    });

    const duplicate = makeDrinksDoc();
    duplicate.positions.push({ nodeId: "c_person", x: 10, y: 10 });
    expect(issueAt(duplicate, `positions[3].nodeId`)).toMatchObject({
      code: "position",
    });

    const nonFinite = makeDrinksDoc();
    nonFinite.positions[0].x = Number.NaN;
    nonFinite.positions[1].y = Number.POSITIVE_INFINITY;
    const issues = validationIssues(nonFinite);
    expect(issueAt(nonFinite, "positions[0].x")).toMatchObject({
      code: "position",
    });
    expect(issueAt(nonFinite, "positions[1].y")).toMatchObject({
      code: "position",
    });
    expect(issues.length).toBe(2);
  });
});

describe("ValidationError", () => {
  it("throws with structured issues and assertValid narrows", () => {
    const bad: unknown = { ...makeDoc(), schemaVersion: 4 };
    try {
      validateDocument(bad);
      throw new Error("expected validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      const validationError = error as ValidationError;
      expect(validationError.issues).toEqual(validationIssues(bad));
      expect(validationError.issues[0]).toMatchObject({
        path: "schemaVersion",
        code: "schema",
      });
    }
    expect(() => assertValid(bad)).toThrow(ValidationError);
    expect(() => assertValid(makeDrinksDoc())).not.toThrow();
  });
});
