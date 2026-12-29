import { describe, expect, it } from "vitest";
import { validateDocument } from "../../src/domain/schema";
import {
  ImportError,
  countDocument,
  decodeDocument,
} from "../../src/storage/codec";
import drinksSample from "../fixtures/v5-drinks.json";
import v3Pets from "../fixtures/v3-pets.json";
import v4Pets from "../fixtures/v4-pets.json";

const fresh = <T,>(value: T): T =>
  JSON.parse(JSON.stringify(value)) as T;

const seq = (prefix = "id") => {
  let n = 0;
  return { newId: () => `${prefix}_${++n}` };
};

function captureImportError(fn: () => unknown): ImportError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ImportError);
    return error as ImportError;
  }
  throw new Error("Expected ImportError");
}

describe("decodeDocument", () => {
  it("decodes a valid v5 document with exact counts", () => {
    const result = decodeDocument(fresh(drinksSample));
    expect(result.source).toBe("v5");
    expect(result.warnings).toEqual([]);
    expect(result.doc).toEqual(drinksSample);
    expect(result.counts).toEqual({
      classes: 3,
      individuals: 3,
      properties: 1,
      connections: 2,
      facts: 4,
    });
    expect(validateDocument(result.doc)).toBe(result.doc);
    expect(
      decodeDocument(JSON.parse(JSON.stringify(drinksSample))).doc,
    ).toEqual(drinksSample);
  });

  it("counts classes, individuals, properties, connections and facts", () => {
    const counts = countDocument(drinksSample as never);
    expect(counts).toEqual({
      classes: 3,
      individuals: 3,
      properties: 1,
      connections: 2,
      facts: 4,
    });
    const pets = decodeDocument(
      JSON.parse(JSON.stringify(drinksSample)),
    ).doc;
    expect(countDocument(pets).facts).toBe(
      pets.classLinks.length +
        pets.memberships.length +
        pets.assertions.length,
    );
  });

  it("wraps invalid v5 validation errors with paths preserved", () => {
    const duplicate = fresh(drinksSample);
    duplicate.classes[1].name = duplicate.classes[0].name;
    const error = captureImportError(() =>
      decodeDocument(duplicate),
    );
    expect(
      error.issues.some(
        (issue) =>
          issue.path.includes("classes[1].name") &&
          issue.message.includes("already exists"),
      ),
    ).toBe(true);
    expect(error.message).toContain("classes[1].name");

    const badRef = fresh(drinksSample);
    badRef.memberships.push({
      id: "m_bad",
      individualId: "i_missing",
      classId: "c_person",
    });
    const referenceError = captureImportError(() =>
      decodeDocument(badRef),
    );
    expect(
      referenceError.issues.some(
        (issue) =>
          issue.code === "reference" &&
          issue.path.includes("memberships[2]"),
      ),
    ).toBe(true);
  });

  it("rejects unsupported versions, garbage and non-objects", () => {
    const future = captureImportError(() =>
      decodeDocument({ schemaVersion: 6 }),
    );
    expect(future.issues[0]).toMatchObject({
      path: "schemaVersion",
      message: "Unsupported graph version",
    });
    const garbage = captureImportError(() =>
      decodeDocument({ hello: "world" }),
    );
    expect(garbage.issues[0].message).toBe("Unknown graph format");
    for (const value of [null, [], "text", 42]) {
      const error = captureImportError(() =>
        decodeDocument(value),
      );
      expect(error.issues[0]).toMatchObject({
        path: "document",
        message: "Expected graph JSON",
      });
    }
  });

  it("dispatches v4 and v3 inputs to legacy conversion with deterministic IDs", () => {
    const v4 = decodeDocument(fresh(v4Pets), {
      newId: seq("conn").newId,
    });
    expect(v4.source).toBe("v4");
    expect(v4.warnings).toContain(
      "Normalized inverse link: owns ↔ isOwnedBy",
    );
    expect(v4.counts).toEqual({
      classes: 4,
      individuals: 4,
      properties: 2,
      connections: 2,
      facts: 9,
    });
    expect(v4.doc.propertyConnections[0].id).toBe("conn_1");

    const v3 = decodeDocument(fresh(v3Pets), {
      newId: seq("id").newId,
    });
    expect(v3.source).toBe("v3");
    expect(v3.warnings).toContain(
      "Normalized inverse link: isOwnedBy ↔ owns",
    );
    expect(v3.counts).toEqual({
      classes: 4,
      individuals: 4,
      properties: 2,
      connections: 2,
      facts: 9,
    });
    expect(validateDocument(v3.doc)).toBe(v3.doc);
  });
});
