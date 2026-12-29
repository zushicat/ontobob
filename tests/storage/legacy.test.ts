import { describe, expect, it } from "vitest";
import { validateDocument } from "../../src/domain/schema";
import {
  convertV3,
  convertV4,
} from "../../src/storage/legacy";
import { ImportError } from "../../src/storage/errors";
import v3PetsJson from "../fixtures/v3-pets.json";
import v3PipelineJson from "../fixtures/v3-data-pipeline.json";
import v4PetsJson from "../fixtures/v4-pets.json";

const fresh = <T,>(value: T): T =>
  JSON.parse(JSON.stringify(value)) as T;

const seq = (prefix = "id") => {
  let n = 0;
  return { newId: () => `${prefix}_${++n}` };
};

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function expectImportError(fn: () => unknown): ImportError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ImportError);
    return error as ImportError;
  }
  throw new Error("Expected ImportError");
}

describe("v3 conversion", () => {
  it("converts the v3 Pets fixture with all records and positions", () => {
    const raw = fresh(v3PetsJson);
    const before = JSON.stringify(raw);
    const env = seq("id");
    const { doc, warnings } = convertV3(deepFreeze(raw), {
      newId: env.newId,
    });
    expect(JSON.stringify(raw)).toBe(before);
    expect(validateDocument(doc)).toBe(doc);
    expect(doc.schemaVersion).toBe(5);
    expect(doc.id).toBe("id_1");
    expect(doc.name).toBe("Pets");

    expect(doc.classes.map((record) => record.name)).toEqual([
      "Dog",
      "Person",
      "Pet",
      "Cat",
    ]);
    expect(doc.individuals.map((record) => record.name)).toEqual([
      "Tom",
      "Rex",
      "Felix",
      "Pips",
    ]);
    expect(doc.properties.map((record) => record.name)).toEqual([
      "owns",
      "isOwnedBy",
    ]);
    expect(doc.properties.every((record) => record.inverseOfId !== undefined)).toBe(true);
    const owns = doc.properties.find((p) => p.name === "owns")!;
    const isOwnedBy = doc.properties.find(
      (p) => p.name === "isOwnedBy",
    )!;
    expect(owns.inverseOfId).toBe(isOwnedBy.id);
    expect(isOwnedBy.inverseOfId).toBe(owns.id);

    expect(doc.propertyConnections).toHaveLength(2);
    expect(doc.propertyConnections.map((c) => c.propertyId)).toEqual([
      owns.id,
      isOwnedBy.id,
    ]);
    expect(
      doc.propertyConnections.map((c) => [
        c.domainId,
        c.rangeId,
      ]),
    ).toEqual([
      [
        doc.classes.find((c) => c.name === "Person")!.id,
        doc.classes.find((c) => c.name === "Pet")!.id,
      ],
      [
        doc.classes.find((c) => c.name === "Pet")!.id,
        doc.classes.find((c) => c.name === "Person")!.id,
      ],
    ]);

    expect(doc.classLinks).toHaveLength(3);
    const linkSummary = doc.classLinks.map((link) => {
      const name = (id: string) =>
        doc.classes.find((c) => c.id === id)!.name;
      return `${link.kind}:${name(link.sourceId)}->${name(link.targetId)}`;
    });
    expect(linkSummary).toEqual([
      "subclass:Dog->Pet",
      "disjoint:Person->Pet",
      "subclass:Cat->Pet",
    ]);
    expect(doc.memberships).toHaveLength(4);
    expect(doc.assertions).toHaveLength(2);
    expect(doc.positions).toHaveLength(8);
    expect(new Set(doc.positions.map((p) => p.nodeId)).size).toBe(8);
    const byName = new Map([
      ...doc.classes.map((c) => [c.name, c.id] as const),
      ...doc.individuals.map((i) => [i.name, i.id] as const),
    ]);
    expect(
      doc.positions.find((p) => p.nodeId === byName.get("Dog")),
    ).toEqual({
      nodeId: byName.get("Dog"),
      x: 380.43521881103516,
      y: 274.53448486328125,
    });
    expect(
      doc.positions.find((p) => p.nodeId === byName.get("Pips")),
    ).toEqual({
      nodeId: byName.get("Pips"),
      x: 667.261474609375,
      y: 425.75148010253906,
    });
    expect(warnings).toContain(
      "Normalized inverse link: isOwnedBy ↔ owns",
    );
    expect(
      warnings.some((warning) =>
        warning.includes("Placed"),
      ),
    ).toBe(false);
    expect(new Set(doc.assertions.map((a) => a.id)).size).toBe(2);
  });

  it("converts the v3 Data pipeline fixture with a transitive property and no connections", () => {
    const env = seq("id");
    const { doc, warnings } = convertV3(fresh(v3PipelineJson), {
      newId: env.newId,
    });
    expect(validateDocument(doc)).toBe(doc);
    expect(doc.name).toBe("Data pipeline");
    expect(doc.classes.map((c) => c.name)).toEqual([
      "Asset",
      "Table",
      "Dashboard",
    ]);
    expect(doc.individuals.map((i) => i.name)).toEqual([
      "raw_orders",
      "stg_orders",
      "fct_revenue",
      "exec_dashboard",
    ]);
    expect(doc.properties).toHaveLength(1);
    expect(doc.properties[0].name).toBe("dependsOn");
    expect(doc.properties[0].transitive).toBe(true);
    expect(doc.properties[0].inverseOfId).toBeUndefined();
    expect(doc.propertyConnections).toEqual([]);
    expect(doc.classLinks).toHaveLength(3);
    expect(doc.memberships).toHaveLength(2);
    expect(doc.assertions).toHaveLength(3);
    expect(doc.positions).toHaveLength(7);
    expect(warnings.some((w) => w.includes("inverse"))).toBe(false);
    const table = doc.classes.find((c) => c.name === "Table")!;
    expect(
      doc.positions.find((p) => p.nodeId === table.id),
    ).toEqual({
      nodeId: table.id,
      x: 112.04197692871094,
      y: 167.0539093017578,
    });
  });

  it("auto-places missing nodes deterministically and warns about malformed positions", () => {
    const base = {
      name: "Positions",
      world: {
        classes: ["A", "B"],
        individuals: ["C"],
        properties: [],
        facts: [],
      },
    };
    const missing = convertV3(base, { newId: seq("id").newId });
    expect(missing.doc.positions.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [300, 0],
      [600, 0],
    ]);
    expect(
      missing.warnings.filter((w) => w.includes("Placed")),
    ).toHaveLength(3);
    expect(
      missing.warnings.filter((w) =>
        w.includes("no saved position"),
      ),
    ).toHaveLength(3);

    const malformed = convertV3(
      {
        ...base,
        positions: {
          A: [10, 20],
          Unknown: [1, 2],
          B: "bad",
        },
      },
      { newId: seq("id").newId },
    );
    expect(malformed.doc.positions).toHaveLength(3);
    expect(new Set(malformed.doc.positions.map((p) => p.nodeId)).size).toBe(
      3,
    );
    const posOf = (name: string) => {
      const id =
        malformed.doc.classes.find((c) => c.name === name)?.id ??
        malformed.doc.individuals.find((i) => i.name === name)?.id;
      return malformed.doc.positions.find((p) => p.nodeId === id);
    };
    expect(posOf("A")).toMatchObject({ x: 10, y: 20 });
    expect(posOf("B")).toMatchObject({ x: 300, y: 0 });
    expect(posOf("C")).toMatchObject({ x: 600, y: 0 });
    expect(malformed.warnings).toContain('Ignored position "Unknown"');
    expect(malformed.warnings).toContain('Ignored position "B"');
    expect(
      malformed.warnings.some((w) =>
        w.includes("Placed B automatically"),
      ),
    ).toBe(true);
    expect(
      malformed.warnings.some((w) =>
        w.includes("Placed C automatically"),
      ),
    ).toBe(true);

    const nonObject = convertV3(
      { ...base, positions: "not a map" },
      { newId: seq("id").newId },
    );
    expect(nonObject.doc.positions).toHaveLength(3);
    expect(nonObject.warnings).toContain(
      'Ignored position "positions"',
    );
    expect(
      nonObject.warnings.filter((w) => w.includes("Placed")),
    ).toHaveLength(3);
  });

  it("rejects unknown fields at every checked level", () => {
    const base = () => ({
      name: "T",
      world: {
        classes: ["A", "B"],
        individuals: ["I"],
        properties: [{ id: "p", domain: "A", range: "B" }],
        facts: [{ s: "I", p: "type", o: "A" }],
      },
    });
    const top = expectImportError(() =>
      convertV3({ ...base(), extra: true }),
    );
    expect(top.issues[0].path).toBe("extra");
    const world = expectImportError(() =>
      convertV3({
        ...base(),
        world: { ...base().world, extra: true },
      }),
    );
    expect(world.issues[0].path).toBe("world.extra");
    const property = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          properties: [{ id: "p", domain: "A", range: "B", foo: 1 }],
        },
      }),
    );
    expect(property.issues[0].path).toBe("world.properties[0].foo");
    const fact = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          facts: [{ s: "I", p: "type", o: "A", extra: 1 }],
        },
      }),
    );
    expect(fact.issues[0].path).toBe("world.facts[0].extra");
    const notArray = expectImportError(() =>
      convertV3({
        ...base(),
        world: { ...base().world, classes: "A" },
      }),
    );
    expect(notArray.issues[0].path).toBe("world.classes");
  });

  it("rejects duplicate names, reserved property names and bad references", () => {
    const base = () => ({
      name: "T",
      world: {
        classes: ["A", "B"],
        individuals: ["I"],
        properties: [{ id: "p", domain: "A", range: "B" }],
        facts: [{ s: "I", p: "type", o: "A" }],
      },
    });
    const duplicate = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          individuals: ["A"],
        },
      }),
    );
    expect(duplicate.issues[0].path).toBe("world.individuals[0]");
    expect(duplicate.issues[0].message).toContain("Duplicate name");

    for (const reserved of ["type", "subClassOf", "disjointWith"]) {
      const error = expectImportError(() =>
        convertV3({
          ...base(),
          world: {
            ...base().world,
            properties: [{ id: reserved }],
          },
        }),
      );
      expect(error.issues[0].path).toBe("world.properties[0].id");
    }

    const unknownDomain = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          properties: [{ id: "p", domain: "Nope", range: "B" }],
        },
      }),
    );
    expect(unknownDomain.issues[0].path).toBe(
      "world.properties[0].domain",
    );
    const unknownRange = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          properties: [{ id: "p", domain: "A", range: "Nope" }],
        },
      }),
    );
    expect(unknownRange.issues[0].path).toBe(
      "world.properties[0].range",
    );
    const unknownProperty = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          facts: [{ s: "I", p: "type", o: "A" }, { s: "I", p: "nope", o: "I" }],
        },
      }),
    );
    expect(unknownProperty.issues[0].path).toBe("world.facts[1].p");
    const unknownIndividualS = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          facts: [{ s: "Nope", p: "type", o: "A" }],
        },
      }),
    );
    expect(unknownIndividualS.issues[0].path).toBe("world.facts[0].s");
    const unknownClassO = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          facts: [{ s: "I", p: "type", o: "Nope" }],
        },
      }),
    );
    expect(unknownClassO.issues[0].path).toBe("world.facts[0].o");
    const unknownClassSubclass = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          facts: [{ s: "A", p: "subClassOf", o: "Nope" }],
        },
      }),
    );
    expect(unknownClassSubclass.issues[0].path).toBe(
      "world.facts[0].o",
    );
    const unknownAssertionObject = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          facts: [{ s: "I", p: "p", o: "Nope" }],
        },
      }),
    );
    expect(unknownAssertionObject.issues[0].path).toBe(
      "world.facts[0].o",
    );
  });

  it("rejects self-disjoint, self-inverse, conflicting inverses and non-boolean transitive", () => {
    const base = () => ({
      name: "T",
      world: {
        classes: ["A", "B"],
        individuals: ["I"],
        properties: [{ id: "p" }],
        facts: [] as Array<{ s: string; p: string; o: string }>,
      },
    });
    const selfDisjoint = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          facts: [{ s: "A", p: "disjointWith", o: "A" }],
        },
      }),
    );
    expect(selfDisjoint.issues[0].message).toBe(
      "A class cannot be disjoint with itself",
    );

    const selfInverse = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          properties: [{ id: "p", inverseOf: "p" }],
        },
      }),
    );
    expect(selfInverse.issues[0].path).toBe(
      "world.properties[0].inverseOf",
    );

    const conflicting = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          properties: [
            { id: "p", inverseOf: "q" },
            { id: "q", inverseOf: "r" },
            { id: "r" },
          ],
        },
      }),
    );
    expect(conflicting.issues[0].message).toContain(
      "Conflicting inverse links",
    );

    const nonBoolean = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          properties: [{ id: "p", transitive: "yes" }],
        },
      }),
    );
    expect(nonBoolean.issues[0].path).toBe(
      "world.properties[0].transitive",
    );

    const badInverse = expectImportError(() =>
      convertV3({
        ...base(),
        world: {
          ...base().world,
          properties: [{ id: "p", inverseOf: "missing" }],
        },
      }),
    );
    expect(badInverse.issues[0].path).toBe(
      "world.properties[0].inverseOf",
    );
  });

  it("dedupes facts and does not consume IDs for skipped duplicates", () => {
    const env = seq("id");
    const { doc, warnings } = convertV3(
      {
        name: "Dupes",
        positions: { A: [0, 0], B: [300, 0], I: [0, 200] },
        world: {
          classes: ["A", "B"],
          individuals: ["I"],
          properties: [{ id: "p" }],
          facts: [
            { s: "I", p: "type", o: "A" },
            { s: "I", p: "type", o: "A" },
            { s: "A", p: "subClassOf", o: "B" },
            { s: "A", p: "subClassOf", o: "B" },
            { s: "A", p: "disjointWith", o: "B" },
            { s: "B", p: "disjointWith", o: "A" },
            { s: "I", p: "p", o: "I" },
            { s: "I", p: "p", o: "I" },
          ],
        },
      },
      { newId: env.newId },
    );
    expect(doc.memberships).toHaveLength(1);
    expect(doc.memberships[0].id).toBe("id_6");
    expect(doc.classLinks).toHaveLength(2);
    expect(doc.classLinks.map((link) => link.id)).toEqual([
      "id_7",
      "id_8",
    ]);
    expect(doc.classLinks[1]).toMatchObject({
      kind: "disjoint",
      sourceId: doc.classes[0].id,
      targetId: doc.classes[1].id,
    });
    expect(doc.assertions).toHaveLength(1);
    expect(doc.assertions[0].id).toBe("id_9");
    expect(
      warnings.filter((w) => w.includes("Removed duplicate")),
    ).toHaveLength(4);
    expect(validateDocument(doc)).toBe(doc);
  });

  it("produces identical documents on repeated deterministic conversions", () => {
    const raw = deepFreeze(fresh(v3PetsJson));
    const first = convertV3(raw, { newId: seq("x").newId });
    const second = convertV3(raw, { newId: seq("x").newId });
    expect(second).toEqual(first);
  });
});

describe("v4 conversion", () => {
  it("converts the v4 fixture preserving IDs and normalizing one-sided inverses", () => {
    const raw = fresh(v4PetsJson);
    const before = JSON.stringify(raw);
    const env = seq("conn");
    const { doc, warnings } = convertV4(deepFreeze(raw), {
      newId: env.newId,
    });
    expect(JSON.stringify(raw)).toBe(before);
    expect(validateDocument(doc)).toBe(doc);
    expect(doc.id).toBe("doc_v4_pets");
    expect(doc.name).toBe("Pets");
    expect(doc.classes).toEqual(
      raw.classes as Array<{ id: string; name: string }>,
    );
    expect(doc.individuals).toEqual(
      raw.individuals as Array<{ id: string; name: string }>,
    );
    expect(doc.classLinks).toEqual(
      raw.classLinks as typeof doc.classLinks,
    );
    expect(doc.memberships).toEqual(
      raw.memberships as typeof doc.memberships,
    );
    expect(doc.assertions).toEqual(
      raw.assertions as typeof doc.assertions,
    );
    expect(doc.propertyConnections).toEqual([
      {
        id: "conn_1",
        propertyId: "p_owns",
        domainId: "c_person",
        rangeId: "c_pet",
      },
      {
        id: "conn_2",
        propertyId: "p_is_owned_by",
        domainId: "c_pet",
        rangeId: "c_person",
      },
    ]);
    expect(doc.properties).toEqual([
      {
        id: "p_owns",
        name: "owns",
        inverseOfId: "p_is_owned_by",
      },
      {
        id: "p_is_owned_by",
        name: "isOwnedBy",
        inverseOfId: "p_owns",
      },
    ]);
    expect(warnings).toContain(
      "Normalized inverse link: owns ↔ isOwnedBy",
    );
    expect(
      warnings.some((w) => w.includes("Placed")),
    ).toBe(false);
    expect(doc.positions).toHaveLength(8);
    expect(
      doc.positions.find((p) => p.nodeId === "c_dog"),
    ).toEqual({
      nodeId: "c_dog",
      x: 380.43521881103516,
      y: 274.53448486328125,
    });
    expect(convertV4(deepFreeze(raw), { newId: seq("conn").newId })).toEqual(
      { doc, warnings },
    );
  });

  it("canonicalizes disjoint links and dedupes links, memberships and assertions", () => {
    const env = seq("conn");
    const { doc, warnings } = convertV4(
      {
        schemaVersion: 4,
        id: "doc_dup",
        name: "Dupes",
        classes: [
          { id: "c_a", name: "A" },
          { id: "c_b", name: "B" },
        ],
        individuals: [{ id: "i_x", name: "X" }],
        properties: [
          {
            id: "p_a",
            name: "pa",
            domainId: "c_a",
          },
        ],
        classLinks: [
          {
            id: "cl_1",
            kind: "subclass",
            sourceId: "c_a",
            targetId: "c_b",
          },
          {
            id: "cl_2",
            kind: "subclass",
            sourceId: "c_a",
            targetId: "c_b",
          },
          {
            id: "cl_3",
            kind: "disjoint",
            sourceId: "c_b",
            targetId: "c_a",
          },
          {
            id: "cl_4",
            kind: "disjoint",
            sourceId: "c_a",
            targetId: "c_b",
          },
        ],
        memberships: [
          { id: "m_1", individualId: "i_x", classId: "c_a" },
          { id: "m_2", individualId: "i_x", classId: "c_a" },
        ],
        assertions: [
          {
            id: "a_1",
            subjectId: "i_x",
            propertyId: "p_a",
            objectId: "i_x",
          },
          {
            id: "a_2",
            subjectId: "i_x",
            propertyId: "p_a",
            objectId: "i_x",
          },
        ],
        positions: [
          { nodeId: "c_a", x: 0, y: 0 },
          { nodeId: "c_b", x: 300, y: 0 },
          { nodeId: "i_x", x: 0, y: 200 },
        ],
      },
      { newId: env.newId },
    );
    expect(validateDocument(doc)).toBe(doc);
    expect(doc.classLinks).toEqual([
      {
        id: "cl_1",
        kind: "subclass",
        sourceId: "c_a",
        targetId: "c_b",
      },
      {
        id: "cl_3",
        kind: "disjoint",
        sourceId: "c_a",
        targetId: "c_b",
      },
    ]);
    expect(doc.memberships).toHaveLength(1);
    expect(doc.memberships[0].id).toBe("m_1");
    expect(doc.assertions).toHaveLength(1);
    expect(doc.assertions[0].id).toBe("a_1");
    expect(doc.propertyConnections).toHaveLength(1);
    expect(doc.propertyConnections[0]).toMatchObject({
      id: "conn_1",
      propertyId: "p_a",
      domainId: "c_a",
    });
    expect(warnings).toEqual([
      'Property "pa" has an incomplete class connection',
      "Removed duplicate class link: subclass A → B",
      "Removed duplicate class link: disjoint A ↔ B",
      "Removed duplicate membership: X is A",
      "Removed duplicate assertion: X pa X",
    ]);
  });

  it("rejects unknown v4 fields and bad inverse requests", () => {
    const valid = () => fresh(v4PetsJson);
    const extra = expectImportError(() => {
      const input = valid();
      (input.properties[0] as Record<string, unknown>).extra = 1;
      return convertV4(input);
    });
    expect(extra.issues[0].path).toBe("properties[0].extra");

    const topExtra = expectImportError(() => {
      const input = valid() as Record<string, unknown>;
      input.propertyConnections = [];
      return convertV4(input);
    });
    expect(topExtra.issues[0].path).toBe("propertyConnections");

    const missingInverse = expectImportError(() => {
      const input = valid();
      input.properties[0].inverseOfId = "missing";
      return convertV4(input);
    });
    expect(missingInverse.issues[0].path).toBe(
      "properties[0].inverseOfId",
    );

    const selfInverse = expectImportError(() => {
      const input = valid();
      input.properties[1].inverseOfId = "p_is_owned_by";
      return convertV4(input);
    });
    expect(selfInverse.issues[0].path).toBe(
      "properties[1].inverseOfId",
    );

    const conflicting = expectImportError(() => {
      const input = valid() as {
        properties: Array<Record<string, unknown>>;
      };
      input.properties[1].inverseOfId = "p_owns";
      input.properties.push({
        id: "p_third",
        name: "third",
      });
      input.properties[0].inverseOfId = "p_third";
      return convertV4(input);
    });
    expect(conflicting.issues[0].message).toContain(
      "Conflicting inverse links",
    );

    const badKind = expectImportError(() => {
      const input = valid();
      input.classLinks[0].kind = "other";
      return convertV4(input);
    });
    expect(badKind.issues[0].path).toBe("classLinks[0].kind");
  });

  it("ignores malformed positions and auto-places nodes deterministically", () => {
    const { doc, warnings } = convertV4(
      {
        schemaVersion: 4,
        id: "doc_pos",
        name: "Positions",
        classes: [
          { id: "c_a", name: "A" },
          { id: "c_b", name: "B" },
        ],
        individuals: [{ id: "i_x", name: "X" }],
        properties: [],
        classLinks: [],
        memberships: [],
        assertions: [],
        positions: [
          { nodeId: "c_a", x: 10, y: 20 },
          { nodeId: "unknown", x: 1, y: 2 },
          { nodeId: "c_b", x: Number.NaN, y: 4 },
          "garbage",
          42,
        ],
      },
      { newId: seq("conn").newId },
    );
    expect(validateDocument(doc)).toBe(doc);
    const pos = (id: string) =>
      doc.positions.find((p) => p.nodeId === id);
    expect(pos("c_a")).toMatchObject({ x: 10, y: 20 });
    expect(pos("c_b")).toMatchObject({ x: 300, y: 0 });
    expect(pos("i_x")).toMatchObject({ x: 600, y: 0 });
    expect(doc.positions).toHaveLength(3);
    expect(
      warnings.filter((w) => w.startsWith("Ignored position")),
    ).toHaveLength(4);
    expect(
      warnings.some((w) => w.includes("Placed B automatically")),
    ).toBe(true);
    expect(
      warnings.some((w) => w.includes("Placed X automatically")),
    ).toBe(true);
  });
});
