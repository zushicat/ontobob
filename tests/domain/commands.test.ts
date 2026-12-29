import { describe, expect, it } from "vitest";
import {
  DomainError,
  addAssertion,
  addClass,
  addClassLink,
  addIndividual,
  addMembership,
  addPropertyConnection,
  clearDomainClass,
  clearRangeClass,
  createClassLink,
  createConnection,
  createEmptyDocument,
  moveNode,
  remove,
  removeAssertion,
  removeClass,
  removeClassLink,
  removeConnection,
  removeIndividual,
  removeMembership,
  removeProperty,
  removePropertyConnection,
  renameDocument,
  renameEntity,
  setInverse,
  setTransitive,
  swapPropertyConnection,
  updateAssertion,
  updateClassLink,
  updateMembership,
  updateProperty,
  updatePropertyConnection,
} from "../../src/domain/commands";
import { freeSpot } from "../../src/domain/placement";
import { validateDocument } from "../../src/domain/schema";
import type { Document } from "../../src/domain/types";
import {
  makeDoc,
  makeDrinksDoc,
  makePetsDoc,
  seqEnv,
} from "./builders";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function expectDomainError(
  run: () => unknown,
  code?: string,
  message?: string,
): DomainError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    const domainError = error as DomainError;
    if (code !== undefined) expect(domainError.code).toBe(code);
    if (message !== undefined) expect(domainError.message).toBe(message);
    return domainError;
  }
  throw new Error("Expected a DomainError");
}

function buildDrinksData() {
  let doc = makeDrinksDoc();
  const env = seqEnv("i");
  let result = addIndividual(
    doc,
    { name: "Tom", at: { x: -440, y: 250 }, classId: "c_person" },
    env,
  ); // i_1, i_2
  const tomId = result.focus as string;
  doc = result.doc;
  result = addIndividual(doc, { name: "Aqua", at: { x: 200, y: 250 } }, env);
  const aquaId = result.focus as string; // i_3
  doc = result.doc;
  result = addAssertion(
    doc,
    { subjectId: tomId, propertyId: "p_drinks", objectId: aquaId },
    env,
  ); // i_4
  doc = result.doc;
  return { doc, tomId, aquaId };
}

function withZeroConnectionProperty(
  base: Document,
  name: string,
  prefix: string,
) {
  const env = seqEnv(prefix);
  const created = createConnection(
    base,
    {
      property: { kind: "new", name },
      domainId: "c_pet",
      range: { kind: "existing", id: "c_person" },
    },
    env,
  );
  const propertyId = created.focus
    ? (created.doc.propertyConnections.find((c) => c.id === created.focus)
        ?.propertyId as string)
    : "";
  const connectionId = created.focus as string;
  return {
    doc: removeConnection(created.doc, { connectionId }).doc,
    propertyId,
  };
}

describe("createEmptyDocument", () => {
  it("creates a valid empty v5 document with injected IDs", () => {
    const doc = createEmptyDocument(seqEnv("doc"));
    expect(doc).toEqual({
      schemaVersion: 5,
      id: "doc_1",
      name: "Untitled",
      classes: [],
      individuals: [],
      properties: [],
      propertyConnections: [],
      classLinks: [],
      memberships: [],
      assertions: [],
      positions: [],
    });
    expect(validateDocument(doc)).toBe(doc);
  });

  it("works with the default random ID environment", () => {
    const doc = createEmptyDocument();
    expect(doc.schemaVersion).toBe(5);
    expect(typeof doc.id).toBe("string");
    expect(doc.id.length).toBeGreaterThan(0);
    expect(validateDocument(doc)).toBe(doc);
  });
});

describe("addClass and addIndividual", () => {
  it("adds a class with cleaned name, free position and focus", () => {
    const base = deepFreeze(makeDoc());
    const env = seqEnv("x");
    const result = addClass(
      base,
      { name: "  Person  ", at: { x: 0, y: 0 } },
      env,
    );
    expect(result.focus).toBe("x_1");
    expect(result.reveal).toEqual(["classes"]);
    expect(result.doc.classes).toEqual([{ id: "x_1", name: "Person" }]);
    expect(result.doc.positions).toEqual([
      { nodeId: "x_1", x: 0, y: 0 },
    ]);
    expect(base.classes).toEqual([]);
    expect(validateDocument(result.doc)).toBe(result.doc);

    const second = addClass(
      result.doc,
      { name: "Pet", at: { x: 0, y: 0 } },
      env,
    );
    expect(second.doc.positions[1]).toEqual({
      nodeId: "x_2",
      x: 0,
      y: 145,
    });
  });

  it("rejects duplicate, empty and reserved-class naming correctly", () => {
    const base = addClass(
      makeDoc(),
      { name: "Person", at: { x: 0, y: 0 } },
      seqEnv("x"),
    ).doc;
    expectDomainError(
      () => addClass(base, { name: "Person", at: { x: 100, y: 0 } }),
      "duplicate-name",
      "Person already exists",
    );
    expectDomainError(
      () => addClass(base, { name: "   ", at: { x: 100, y: 0 } }),
      "invalid-input",
      "Enter a name",
    );
    const reservedClass = addClass(base, {
      name: "type",
      at: { x: 400, y: 0 },
    });
    expect(reservedClass.doc.classes.at(-1)?.name).toBe("type");
  });

  it("adds individuals with and without an atomic membership", () => {
    let doc = addClass(
      makeDoc(),
      { name: "Person", at: { x: 0, y: 0 } },
      seqEnv("c"),
    ).doc;
    const env = seqEnv("i");
    const plain = addIndividual(
      doc,
      { name: "Tom", at: { x: 0, y: 200 } },
      env,
    );
    expect(plain.focus).toBe("i_1");
    expect(plain.reveal).toEqual(["individuals"]);
    expect(plain.doc.individuals).toEqual([{ id: "i_1", name: "Tom" }]);
    expect(plain.doc.memberships).toEqual([]);
    expect(plain.doc.positions.at(-1)).toEqual({
      nodeId: "i_1",
      x: 0,
      y: 200,
    });
    doc = plain.doc;

    const typed = addIndividual(
      doc,
      { name: "Rex", at: { x: 0, y: 200 }, classId: "c_1" },
      env,
    );
    expect(typed.focus).toBe("i_2");
    expect(typed.reveal).toEqual(["individuals"]);
    expect(typed.doc.individuals.at(-1)).toEqual({
      id: "i_2",
      name: "Rex",
    });
    expect(typed.doc.memberships).toEqual([
      { id: "i_3", individualId: "i_2", classId: "c_1" },
    ]);
    // Colliding placement slots avoid each other.
    expect(typed.doc.positions[2]).toEqual({
      nodeId: "i_2",
      x: 0,
      y: 345,
    });

    expectDomainError(
      () =>
        addIndividual(doc, {
          name: "Ghost",
          at: { x: 0, y: 400 },
          classId: "c_missing",
        }),
      "not-found",
    );
    expectDomainError(
      () => addIndividual(doc, { name: "Person", at: { x: 0, y: 400 } }),
      "duplicate-name",
      "Person already exists",
    );
  });
});

describe("renameEntity, renameDocument and moveNode", () => {
  it("renames classes, individuals and properties without touching references", () => {
    const pets = makePetsDoc();
    const renamedClass = renameEntity(pets, "c_dog", "  Hound  ");
    expect(renamedClass.focus).toBe("c_dog");
    expect(renamedClass.doc.classes.find((c) => c.id === "c_dog")?.name).toBe(
      "Hound",
    );
    expect(renamedClass.doc.classLinks).toEqual(pets.classLinks);
    expect(renamedClass.doc.memberships).toEqual(pets.memberships);
    expect(renamedClass.doc.assertions).toEqual(pets.assertions);

    const renamedIndividual = renameEntity(pets, "i_tom", "Tomás");
    expect(renamedIndividual.focus).toBe("i_tom");
    expect(
      renamedIndividual.doc.individuals.find((i) => i.id === "i_tom")?.name,
    ).toBe("Tomás");
    expect(renamedIndividual.doc.memberships).toEqual(pets.memberships);

    const renamedProperty = renameEntity(pets, "p_owns", "hasPet");
    expect(renamedProperty.focus).toBe("p_owns");
    expect(
      renamedProperty.doc.properties.find((p) => p.id === "p_owns")?.name,
    ).toBe("hasPet");
    expect(renamedProperty.doc.assertions).toEqual(pets.assertions);
    expect(renamedProperty.doc.propertyConnections).toEqual(
      pets.propertyConnections,
    );
    expect(renamedProperty.doc.properties.find((p) => p.id === "p_is_owned_by"))
      .toEqual(pets.properties[1]);
  });

  it("rejects duplicate, reserved, empty and missing rename targets", () => {
    const pets = makePetsDoc();
    expectDomainError(
      () => renameEntity(pets, "c_dog", "Person"),
      "duplicate-name",
      "Person already exists",
    );
    expectDomainError(
      () => renameEntity(pets, "p_owns", "type"),
      "reserved-name",
    );
    expectDomainError(
      () => renameEntity(pets, "c_dog", "   "),
      "invalid-input",
      "Enter a name",
    );
    expectDomainError(() => renameEntity(pets, "missing", "X"), "not-found");
    expect(renameEntity(pets, "c_dog", "Hound").doc.classes[0].name).toBe(
      "Hound",
    );
    const same = renameEntity(pets, "c_dog", "Dog");
    expect(same.doc).toBe(pets);
  });

  it("renames and validates the document name", () => {
    const base = makeDoc({ name: "Old" });
    const renamed = renameDocument(base, "  New Graph  ");
    expect(renamed.doc.name).toBe("New Graph");
    expect(renamed.focus).toBeUndefined();
    expect(renamed.doc.id).toBe(base.id);
    expect(validateDocument(renamed.doc)).toBe(renamed.doc);
    expect(renameDocument(renamed.doc, "New Graph").doc).toBe(renamed.doc);
    expectDomainError(
      () => renameDocument(base, "   "),
      "invalid-input",
      "Enter a name",
    );
  });

  it("moves only the selected class or individual position", () => {
    const base = deepFreeze(makePetsDoc());
    const movedClass = moveNode(base, "c_dog", { x: 10, y: 20 });
    expect(movedClass.focus).toBe("c_dog");
    expect(
      movedClass.doc.positions.find((p) => p.nodeId === "c_dog"),
    ).toEqual({ nodeId: "c_dog", x: 10, y: 20 });
    expect(
      movedClass.doc.positions.find((p) => p.nodeId === "i_tom"),
    ).toEqual(base.positions[4]);
    expect(movedClass.doc.classes).toEqual(base.classes);

    const movedIndividual = moveNode(movedClass.doc, "i_tom", {
      x: 30,
      y: 40,
    });
    expect(movedIndividual.focus).toBe("i_tom");
    expect(
      movedIndividual.doc.positions.find((p) => p.nodeId === "i_tom"),
    ).toEqual({ nodeId: "i_tom", x: 30, y: 40 });

    expectDomainError(
      () => moveNode(base, "p_owns", { x: 0, y: 0 }),
      "not-found",
    );
    expectDomainError(() => moveNode(base, "missing", { x: 0, y: 0 }), "not-found");
    expect(moveNode(base, "c_dog", { x: 380, y: 275 }).doc).toBe(base);
  });
});

describe("createConnection", () => {
  it("follows the shared-property worked example exactly", () => {
    const base = deepFreeze(
      makeDoc({
        classes: [
          { id: "c_person", name: "Person" },
          { id: "c_water", name: "Water" },
        ],
        positions: [
          { nodeId: "c_person", x: -470, y: -150 },
          { nodeId: "c_water", x: 170, y: -35 },
        ],
      }),
    );
    const env = seqEnv("n");
    const first = createConnection(
      base,
      {
        property: { kind: "new", name: "drinks" },
        domainId: "c_person",
        range: { kind: "existing", id: "c_water" },
      },
      env,
    );
    expect(first.doc.properties).toEqual([{ id: "n_1", name: "drinks" }]);
    expect(first.doc.propertyConnections).toEqual([
      {
        id: "n_2",
        propertyId: "n_1",
        domainId: "c_person",
        rangeId: "c_water",
      },
    ]);
    expect(first.focus).toBe("n_2");
    expect(first.reveal).toEqual(["classes"]);
    expect(validateDocument(first.doc)).toBe(first.doc);
    expect(base.properties).toEqual([]);

    expectDomainError(
      () =>
        createConnection(
          first.doc,
          {
            property: { kind: "new", name: "drinks" },
            domainId: "c_person",
            range: { kind: "existing", id: "c_water" },
          },
          env,
        ),
      "duplicate-name",
      "drinks already exists",
    );

    const withPet = addClass(
      first.doc,
      { name: "Pet", at: { x: -470, y: 80 } },
      seqEnv("c"),
    ).doc;
    const second = createConnection(
      withPet,
      {
        property: { kind: "existing", id: "n_1" },
        domainId: "c_1",
        range: { kind: "existing", id: "c_water" },
      },
      env,
    );
    expect(second.focus).toBe("n_3");
    expect(second.reveal).toEqual(["classes"]);
    expect(second.doc.properties).toEqual([{ id: "n_1", name: "drinks" }]);
    expect(second.doc.propertyConnections.map((c) => c.id)).toEqual([
      "n_2",
      "n_3",
    ]);
    expect(second.doc.propertyConnections[1]).toEqual({
      id: "n_3",
      propertyId: "n_1",
      domainId: "c_1",
      rangeId: "c_water",
    });
    expect(validateDocument(second.doc)).toBe(second.doc);
  });

  it("creates and places a new target class atomically", () => {
    const drinks = deepFreeze(makeDrinksDoc());
    const at = { x: -440, y: -170 };
    const result = createConnection(
      drinks,
      {
        property: { kind: "existing", id: "p_drinks" },
        domainId: "c_water",
        range: { kind: "new", name: "Milk", at },
      },
      seqEnv("n"),
    );
    expect(result.focus).toBe("n_2");
    expect(result.reveal).toEqual(["classes"]);
    expect(result.doc.classes.at(-1)).toEqual({ id: "n_1", name: "Milk" });
    const position = result.doc.positions.find((p) => p.nodeId === "n_1");
    expect(position).toEqual({
      nodeId: "n_1",
      ...freeSpot(drinks.positions, at),
    });
    for (const occupied of drinks.positions) {
      expect(
        Math.abs(occupied.x - (position?.x ?? 0)) < 280 &&
          Math.abs(occupied.y - (position?.y ?? 0)) < 115,
      ).toBe(false);
    }
    expect(result.doc.propertyConnections.at(-1)).toEqual({
      id: "n_2",
      propertyId: "p_drinks",
      domainId: "c_water",
      rangeId: "n_1",
    });
    expect(validateDocument(result.doc)).toBe(result.doc);
    expect(drinks.classes).toHaveLength(3);
  });

  it("creates a new property, new target class and connection together", () => {
    const base = makeDoc({
      classes: [{ id: "c_person", name: "Person" }],
      positions: [{ nodeId: "c_person", x: 0, y: 0 }],
    });
    const at = { x: 200, y: -50 };
    const result = createConnection(
      base,
      {
        property: { kind: "new", name: "drinks" },
        domainId: "c_person",
        range: { kind: "new", name: "Water", at },
      },
      seqEnv("n"),
    );
    expect(result.doc.properties).toEqual([
      { id: "n_1", name: "drinks" },
    ]);
    expect(result.doc.classes.at(-1)).toEqual({ id: "n_2", name: "Water" });
    expect(result.doc.positions.at(-1)).toEqual({
      nodeId: "n_2",
      ...freeSpot(base.positions, at),
    });
    expect(result.doc.propertyConnections).toEqual([
      {
        id: "n_3",
        propertyId: "n_1",
        domainId: "c_person",
        rangeId: "n_2",
      },
    ]);
    expect(result.focus).toBe("n_3");
    expect(result.reveal).toEqual(["classes"]);
  });

  it("rejects duplicates and invalid choices without changing the document", () => {
    const drinks = deepFreeze(makeDrinksDoc());
    expectDomainError(
      () =>
        createConnection(drinks, {
          property: { kind: "existing", id: "p_drinks" },
          domainId: "c_person",
          range: { kind: "existing", id: "c_water" },
        }),
      "duplicate",
      "This connection already exists",
    );
    expectDomainError(
      () =>
        createConnection(drinks, {
          property: { kind: "existing", id: "p_missing" },
          domainId: "c_person",
          range: { kind: "existing", id: "c_water" },
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        createConnection(drinks, {
          property: { kind: "existing", id: "p_drinks" },
          domainId: "c_missing",
          range: { kind: "existing", id: "c_water" },
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        createConnection(drinks, {
          property: { kind: "existing", id: "p_drinks" },
          domainId: "c_person",
          range: { kind: "existing", id: "c_missing" },
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        createConnection(drinks, {
          property: { kind: "new", name: "type" },
          domainId: "c_person",
          range: { kind: "existing", id: "c_water" },
        }),
      "reserved-name",
    );
    expectDomainError(
      () =>
        createConnection(drinks, {
          property: { kind: "new", name: "   " },
          domainId: "c_person",
          range: { kind: "existing", id: "c_water" },
        }),
      "invalid-input",
      "Enter a name",
    );
    expectDomainError(
      () =>
        createConnection(drinks, {
          property: { kind: "existing", id: "p_drinks" },
          domainId: "c_person",
          range: { kind: "new", name: "Water", at: { x: 0, y: 0 } },
        }),
      "duplicate-name",
      "Water already exists",
    );
    expectDomainError(
      () =>
        createConnection(drinks, {
          property: { kind: "new", name: "Milk" },
          domainId: "c_person",
          range: { kind: "new", name: "Milk", at: { x: 0, y: 0 } },
        }),
      "duplicate-name",
      "Milk already exists",
    );
    expect(drinks).toEqual(makeDrinksDoc());
  });
});

describe("updateProperty", () => {
  it("renames, sets rules and keeps connections and facts untouched", () => {
    const { doc } = buildDrinksData();
    const frozen = deepFreeze(structuredClone(doc));
    const connections = [
      { id: "pc_person_water", domainId: "c_person", rangeId: "c_water" },
      { id: "pc_pet_water", domainId: "c_pet", rangeId: "c_water" },
    ];
    const result = updateProperty(
      frozen,
      {
        propertyId: "p_drinks",
        name: "consumes",
        transitive: true,
        connections,
        focusConnectionId: "pc_pet_water",
      },
      seqEnv("p"),
    );
    expect(result.focus).toBe("pc_pet_water");
    expect(result.doc.properties).toEqual([
      { id: "p_drinks", name: "consumes", transitive: true },
    ]);
    expect(result.doc.propertyConnections).toEqual(doc.propertyConnections);
    expect(result.doc.assertions).toEqual(doc.assertions);
    expect(result.doc.individuals).toEqual(doc.individuals);
    expect(result.doc.memberships).toEqual(doc.memberships);
    expect(frozen).toEqual(doc);

    const noop = updateProperty(result.doc, {
      propertyId: "p_drinks",
      name: "consumes",
      transitive: true,
      connections,
    });
    expect(noop.doc).toBe(result.doc);

    const cleared = updateProperty(result.doc, {
      propertyId: "p_drinks",
      name: "consumes",
      transitive: false,
      connections,
    });
    expect(cleared.doc.properties[0]).toEqual({
      id: "p_drinks",
      name: "consumes",
    });
    expect("transitive" in cleared.doc.properties[0]).toBe(false);
  });

  it("adds, swaps, reorders and removes connection rows with correct focus", () => {
    const { doc } = buildDrinksData();
    const env = seqEnv("p");
    const updated = updateProperty(
      doc,
      {
        propertyId: "p_drinks",
        name: "drinks",
        transitive: false,
        connections: [
          { id: "pc_person_water", domainId: "c_person", rangeId: "c_water" },
          { id: "pc_pet_water", domainId: "c_water", rangeId: "c_pet" },
          { domainId: "c_pet", rangeId: "c_water" },
        ],
      },
      env,
    );
    expect(updated.doc.propertyConnections).toEqual([
      {
        id: "pc_person_water",
        propertyId: "p_drinks",
        domainId: "c_person",
        rangeId: "c_water",
      },
      {
        id: "pc_pet_water",
        propertyId: "p_drinks",
        domainId: "c_water",
        rangeId: "c_pet",
      },
      {
        id: "p_1",
        propertyId: "p_drinks",
        domainId: "c_pet",
        rangeId: "c_water",
      },
    ]);
    expect(updated.focus).toBe("pc_person_water");
    expect(updated.reveal).toEqual(["classes"]);
    expect(updated.doc.assertions).toEqual(doc.assertions);

    const partial = updateProperty(
      doc,
      {
        propertyId: "p_drinks",
        name: "drinks",
        transitive: false,
        connections: [
          { id: "pc_person_water", domainId: "c_person" },
          { id: "pc_pet_water", domainId: "c_pet", rangeId: "c_water" },
        ],
        focusConnectionId: "pc_person_water",
      },
      seqEnv("q"),
    );
    expect(partial.focus).toBe("pc_pet_water");
    expect(partial.doc.propertyConnections[0]).toEqual({
      id: "pc_person_water",
      propertyId: "p_drinks",
      domainId: "c_person",
    });
    expect("rangeId" in (partial.doc.propertyConnections[0] ?? {})).toBe(
      false,
    );

    const completeFocus = updateProperty(
      doc,
      {
        propertyId: "p_drinks",
        name: "drinks",
        transitive: false,
        connections: [
          { id: "pc_person_water", domainId: "c_person" },
          { id: "pc_pet_water", domainId: "c_pet", rangeId: "c_water" },
        ],
        focusConnectionId: "pc_pet_water",
      },
    );
    expect(completeFocus.focus).toBe("pc_pet_water");

    const partialOnly = updateProperty(doc, {
      propertyId: "p_drinks",
      name: "drinks",
      transitive: false,
      connections: [{ id: "pc_person_water", domainId: "c_person" }],
    });
    expect(partialOnly.focus).toBeUndefined();
    expect(partialOnly.doc.propertyConnections).toHaveLength(1);

    const empty = updateProperty(doc, {
      propertyId: "p_drinks",
      name: "drinks",
      transitive: false,
      connections: [],
    });
    expect(empty.focus).toBeUndefined();
    expect(empty.doc.properties).toHaveLength(1);
    expect(empty.doc.propertyConnections).toEqual([]);
    expect(empty.doc.assertions).toEqual(doc.assertions);
  });

  it("rejects invalid property edits before changing anything", () => {
    const { doc } = buildDrinksData();
    const withSecond = createConnection(
      doc,
      {
        property: { kind: "new", name: "isDrunkBy" },
        domainId: "c_pet",
        range: { kind: "existing", id: "c_person" },
      },
      seqEnv("y"),
    ).doc; // y_1 property, y_2 connection

    const goodRows = [
      { id: "pc_person_water", domainId: "c_person", rangeId: "c_water" },
      { id: "pc_pet_water", domainId: "c_pet", rangeId: "c_water" },
    ];
    const edit = (overrides: Record<string, unknown>) =>
      updateProperty(
        withSecond,
        {
          propertyId: "p_drinks",
          name: "drinks",
          transitive: false,
          connections: goodRows,
          ...overrides,
        } as never,
        seqEnv("z"),
      );

    expectDomainError(
      () =>
        edit({
          connections: [
            { domainId: "c_person", rangeId: "c_water" },
            { domainId: "c_person", rangeId: "c_water" },
          ],
        }),
      "duplicate",
      "This connection already exists",
    );
    expectDomainError(
      () =>
        edit({
          connections: [
            {
              id: "pc_person_water",
              domainId: "c_person",
              rangeId: "c_water",
            },
            {
              id: "pc_person_water",
              domainId: "c_pet",
              rangeId: "c_water",
            },
          ],
        }),
      "duplicate",
      "This connection already exists",
    );
    expectDomainError(
      () => edit({ connections: [{ domainId: "c_person" }, {}] }),
      "invalid-input",
    );
    expectDomainError(
      () =>
        edit({
          connections: [{ domainId: "c_missing", rangeId: "c_water" }],
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        edit({
          connections: [
            { id: "y_2", domainId: "c_person", rangeId: "c_water" },
          ],
        }),
      "invalid-input",
      "That connection belongs to another property",
    );
    expectDomainError(
      () =>
        edit({
          connections: [
            { id: "missing", domainId: "c_person", rangeId: "c_water" },
          ],
        }),
      "not-found",
    );
    expectDomainError(() => edit({ name: "type" }), "reserved-name");
    expectDomainError(
      () => edit({ name: "Person" }),
      "duplicate-name",
      "Person already exists",
    );
    expectDomainError(
      () => edit({ inverseOfId: "p_drinks" }),
      "invalid-input",
      "A property cannot be its own inverse",
    );
    expectDomainError(
      () => edit({ inverseOfId: "missing" }),
      "not-found",
    );
    expect(withSecond.propertyConnections).toHaveLength(3);
    expect(withSecond.properties).toHaveLength(2);
  });

  it("manages symmetric inverse links and clears old partners", () => {
    const baseDoc = makeDrinksDoc();
    const p2 = withZeroConnectionProperty(baseDoc, "isDrunkBy", "y");
    const p3 = withZeroConnectionProperty(p2.doc, "ownedBy", "w");
    const base = p3.doc;
    const rows = [
      { id: "pc_person_water", domainId: "c_person", rangeId: "c_water" },
      { id: "pc_pet_water", domainId: "c_pet", rangeId: "c_water" },
    ];

    const linkedByUpdate = updateProperty(base, {
      propertyId: "p_drinks",
      name: "drinks",
      transitive: false,
      inverseOfId: p2.propertyId,
      connections: rows,
    });
    expect(
      linkedByUpdate.doc.properties.find((p) => p.id === "p_drinks")
        ?.inverseOfId,
    ).toBe(p2.propertyId);
    expect(
      linkedByUpdate.doc.properties.find((p) => p.id === p2.propertyId)
        ?.inverseOfId,
    ).toBe("p_drinks");
    expect(
      linkedByUpdate.doc.properties.find((p) => p.id === p3.propertyId)
        ?.inverseOfId,
    ).toBeUndefined();
    expect(linkedByUpdate.doc.propertyConnections).toEqual(
      base.propertyConnections,
    );

    const linked = setInverse(base, "p_drinks", p2.propertyId);
    expect(linked.focus).toBeUndefined();
    expect(linked.doc.properties).toEqual(linkedByUpdate.doc.properties);
    expect(linked.doc.propertyConnections).toEqual(base.propertyConnections);

    const cleared = setInverse(linked.doc, "p_drinks", null);
    expect(
      cleared.doc.properties.find((p) => p.id === "p_drinks")?.inverseOfId,
    ).toBeUndefined();
    expect(
      cleared.doc.properties.find((p) => p.id === p2.propertyId)?.inverseOfId,
    ).toBeUndefined();
    expect("inverseOfId" in cleared.doc.properties[0]).toBe(false);
    expect(
      "inverseOfId" in
        cleared.doc.properties.find((p) => p.id === p2.propertyId)!,
    ).toBe(false);

    expectDomainError(
      () => setInverse(base, "p_drinks", "p_drinks"),
      "invalid-input",
      "A property cannot be its own inverse",
    );
    expectDomainError(() => setInverse(base, "p_drinks", "missing"), "not-found");
    expectDomainError(
      () => setInverse(linked.doc, p3.propertyId, p2.propertyId),
      "already-inverse",
    );
    expectDomainError(
      () =>
        updateProperty(linked.doc, {
          propertyId: p3.propertyId,
          name: "ownedBy",
          transitive: false,
          inverseOfId: p2.propertyId,
          connections: [],
        }),
      "already-inverse",
    );

    const switched = updateProperty(linked.doc, {
      propertyId: "p_drinks",
      name: "drinks",
      transitive: false,
      inverseOfId: p3.propertyId,
      connections: rows,
    });
    expect(
      switched.doc.properties.find((p) => p.id === "p_drinks")?.inverseOfId,
    ).toBe(p3.propertyId);
    expect(
      switched.doc.properties.find((p) => p.id === p3.propertyId)?.inverseOfId,
    ).toBe("p_drinks");
    expect(
      switched.doc.properties.find((p) => p.id === p2.propertyId)?.inverseOfId,
    ).toBeUndefined();

    const clearedByUpdate = updateProperty(linked.doc, {
      propertyId: "p_drinks",
      name: "drinks",
      transitive: false,
      connections: rows,
    });
    expect(
      clearedByUpdate.doc.properties.find((p) => p.id === "p_drinks")
        ?.inverseOfId,
    ).toBeUndefined();
    expect(
      clearedByUpdate.doc.properties.find((p) => p.id === p2.propertyId)
        ?.inverseOfId,
    ).toBeUndefined();
  });

  it("sets and clears transitive with no-op detection", () => {
    const base = makeDrinksDoc();
    const set = setTransitive(base, "p_drinks", true);
    expect(set.focus).toBeUndefined();
    expect(set.doc.properties[0].transitive).toBe(true);
    expect(validateDocument(set.doc)).toBe(set.doc);
    const same = setTransitive(set.doc, "p_drinks", true);
    expect(same.doc).toBe(set.doc);
    const cleared = setTransitive(same.doc, "p_drinks", false);
    expect("transitive" in cleared.doc.properties[0]).toBe(false);
    expectDomainError(
      () => setTransitive(base, "missing", true),
      "not-found",
    );
  });
});

describe("addPropertyConnection, updatePropertyConnection and swap", () => {
  it("appends partial and complete connections with new IDs", () => {
    const baseDoc = makeDrinksDoc();
    const p2 = withZeroConnectionProperty(baseDoc, "isDrunkBy", "y");
    const env = seqEnv("a");
    const partial = addPropertyConnection(
      p2.doc,
      { propertyId: p2.propertyId, domainId: "c_person" },
      env,
    );
    expect(partial.focus).toBe("a_1");
    expect(partial.reveal).toEqual(["classes"]);
    expect(partial.doc.propertyConnections.at(-1)).toEqual({
      id: "a_1",
      propertyId: p2.propertyId,
      domainId: "c_person",
    });
    const complete = addPropertyConnection(
      partial.doc,
      {
        propertyId: p2.propertyId,
        domainId: "c_person",
        rangeId: "c_water",
      },
      env,
    );
    expect(complete.focus).toBe("a_2");
    expect(complete.doc.propertyConnections.at(-1)).toEqual({
      id: "a_2",
      propertyId: p2.propertyId,
      domainId: "c_person",
      rangeId: "c_water",
    });
    expect(complete.reveal).toEqual(["classes"]);
    expect(validateDocument(complete.doc)).toBe(complete.doc);

    expectDomainError(
      () =>
        addPropertyConnection(complete.doc, {
          propertyId: p2.propertyId,
          domainId: "c_person",
          rangeId: "c_water",
        }),
      "duplicate",
      "This connection already exists",
    );
    expectDomainError(
      () =>
        addPropertyConnection(complete.doc, {
          propertyId: p2.propertyId,
        }),
      "invalid-input",
    );
    expectDomainError(
      () =>
        addPropertyConnection(complete.doc, {
          propertyId: "missing",
          domainId: "c_person",
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        addPropertyConnection(complete.doc, {
          propertyId: p2.propertyId,
          domainId: "c_missing",
        }),
      "not-found",
    );
  });

  it("patches one connection with null clearing and reference checks", () => {
    const drinks = makeDrinksDoc();
    const added = addClass(
      drinks,
      { name: "Milk", at: { x: 200, y: 150 } },
      seqEnv("c"),
    );
    const doc = added.doc;
    const milkId = added.focus as string;

    const renamed = updatePropertyConnection(
      doc,
      "pc_person_water",
      { rangeId: milkId },
    );
    expect(renamed.focus).toBe("pc_person_water");
    expect(renamed.reveal).toEqual(["classes"]);
    expect(renamed.doc.propertyConnections[0]).toEqual({
      id: "pc_person_water",
      propertyId: "p_drinks",
      domainId: "c_person",
      rangeId: milkId,
    });

    const omitted = updatePropertyConnection(
      renamed.doc,
      "pc_person_water",
      { domainId: "c_pet" },
    );
    expect(omitted.doc.propertyConnections[0]).toEqual({
      id: "pc_person_water",
      propertyId: "p_drinks",
      domainId: "c_pet",
      rangeId: milkId,
    });

    const partial = updatePropertyConnection(
      omitted.doc,
      "pc_person_water",
      { rangeId: null },
    );
    expect(partial.doc.propertyConnections[0]).toEqual({
      id: "pc_person_water",
      propertyId: "p_drinks",
      domainId: "c_pet",
    });
    expect("rangeId" in partial.doc.propertyConnections[0]).toBe(false);

    expectDomainError(
      () =>
        updatePropertyConnection(partial.doc, "pc_person_water", {
          domainId: null,
        }),
      "invalid-input",
    );
    expectDomainError(
      () =>
        updatePropertyConnection(partial.doc, "pc_person_water", {
          rangeId: "c_missing",
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        updatePropertyConnection(drinks, "pc_person_water", {
          rangeId: "c_water",
          domainId: "c_pet",
        }),
      "duplicate",
      "This connection already exists",
    );
    expectDomainError(
      () =>
        updatePropertyConnection(drinks, "missing", {
          rangeId: "c_water",
        }),
      "not-found",
    );
    const noop = updatePropertyConnection(drinks, "pc_person_water", {
      domainId: "c_person",
    });
    expect(noop.doc).toBe(drinks);
  });

  it("swaps endpoints, supports partial swaps and rejects duplicates", () => {
    const drinks = makeDrinksDoc();
    const swapped = swapPropertyConnection(drinks, "pc_person_water");
    expect(swapped.focus).toBe("pc_person_water");
    expect(swapped.reveal).toEqual(["classes"]);
    expect(swapped.doc.propertyConnections[0]).toEqual({
      id: "pc_person_water",
      propertyId: "p_drinks",
      domainId: "c_water",
      rangeId: "c_person",
    });
    expect(validateDocument(swapped.doc)).toBe(swapped.doc);

    const partial = addPropertyConnection(
      drinks,
      { propertyId: "p_drinks", domainId: "c_person" },
      seqEnv("a"),
    );
    const swappedPartial = swapPropertyConnection(
      partial.doc,
      "a_1",
    );
    expect(swappedPartial.doc.propertyConnections.at(-1)).toEqual({
      id: "a_1",
      propertyId: "p_drinks",
      rangeId: "c_person",
    });
    expect("domainId" in swappedPartial.doc.propertyConnections.at(-1)!).toBe(
      false,
    );

    const selfLoopDoc = addPropertyConnection(
      drinks,
      { propertyId: "p_drinks", domainId: "c_water", rangeId: "c_water" },
      seqEnv("loop"),
    ).doc;
    const loop = swapPropertyConnection(selfLoopDoc, "loop_1");
    expect(loop.doc).toBe(selfLoopDoc);

    const oppositeDoc = addPropertyConnection(
      drinks,
      {
        propertyId: "p_drinks",
        domainId: "c_water",
        rangeId: "c_person",
      },
      seqEnv("opp"),
    ).doc;
    const duplicateSwap = addPropertyConnection(
      oppositeDoc,
      {
        propertyId: "p_drinks",
        domainId: "c_person",
        rangeId: "c_person",
      },
      seqEnv("dup"),
    ).doc;
    // Swapping pc_person_water now gives Water → Person which already exists.
    expectDomainError(
      () => swapPropertyConnection(oppositeDoc, "pc_person_water"),
      "duplicate",
      "This connection already exists",
    );
    expect(duplicateSwap.propertyConnections).toHaveLength(4);
    expectDomainError(
      () => swapPropertyConnection(drinks, "missing"),
      "not-found",
    );
  });
});

describe("clearDomainClass and clearRangeClass", () => {
  function buildPartialFixture() {
    let doc = makeDoc({
      classes: [
        { id: "c_x", name: "X" },
        { id: "c_y", name: "Y" },
        { id: "c_z", name: "Z" },
      ],
      positions: [
        { nodeId: "c_x", x: 0, y: 0 },
        { nodeId: "c_y", x: 300, y: 0 },
        { nodeId: "c_z", x: 600, y: 0 },
      ],
    });
    const env = seqEnv("r");
    let result = createConnection(
      doc,
      {
        property: { kind: "new", name: "rel" },
        domainId: "c_x",
        range: { kind: "existing", id: "c_y" },
      },
      env,
    );
    doc = result.doc; // r_1 property, r_2 X→Y
    result = addPropertyConnection(
      doc,
      { propertyId: "r_1", domainId: "c_x" },
      env,
    );
    doc = result.doc; // r_3 X only
    result = addPropertyConnection(
      doc,
      { propertyId: "r_1", domainId: "c_z", rangeId: "c_y" },
      env,
    );
    doc = result.doc; // r_4 Z→Y
    const ienv = seqEnv("i");
    const one = addIndividual(
      doc,
      { name: "One", at: { x: 0, y: 200 } },
      ienv,
    );
    const two = addIndividual(
      one.doc,
      { name: "Two", at: { x: 300, y: 200 } },
      ienv,
    );
    const fact = addAssertion(
      two.doc,
      {
        subjectId: one.focus as string,
        propertyId: "r_1",
        objectId: two.focus as string,
      },
      ienv,
    );
    return fact.doc;
  }

  it("clears matching domain sides, drops empty rows and keeps facts", () => {
    const doc = buildPartialFixture();
    const cleared = clearDomainClass(doc, "r_1", "c_x");
    expect(cleared.focus).toBeUndefined();
    expect(cleared.doc.propertyConnections).toEqual([
      {
        id: "r_2",
        propertyId: "r_1",
        rangeId: "c_y",
      },
      {
        id: "r_4",
        propertyId: "r_1",
        domainId: "c_z",
        rangeId: "c_y",
      },
    ]);
    expect(cleared.doc.properties).toEqual(doc.properties);
    expect(cleared.doc.assertions).toEqual(doc.assertions);
    expect(validateDocument(cleared.doc)).toBe(cleared.doc);
    expect(doc.propertyConnections).toHaveLength(3);
  });

  it("clears matching range sides and drops connections with no domain left", () => {
    let doc = makeDoc({
      classes: [
        { id: "c_x", name: "X" },
        { id: "c_y", name: "Y" },
        { id: "c_z", name: "Z" },
      ],
      positions: [
        { nodeId: "c_x", x: 0, y: 0 },
        { nodeId: "c_y", x: 300, y: 0 },
        { nodeId: "c_z", x: 600, y: 0 },
      ],
    });
    const env = seqEnv("r");
    let result = createConnection(
      doc,
      {
        property: { kind: "new", name: "rel" },
        domainId: "c_x",
        range: { kind: "existing", id: "c_y" },
      },
      env,
    );
    doc = result.doc; // r_1 property, r_2 X→Y
    result = addPropertyConnection(
      doc,
      { propertyId: "r_1", rangeId: "c_y" },
      env,
    );
    doc = result.doc; // r_3 Y only (range only)
    result = addPropertyConnection(
      doc,
      { propertyId: "r_1", domainId: "c_x", rangeId: "c_z" },
      env,
    );
    doc = result.doc; // r_4 X→Z
    const cleared = clearRangeClass(doc, "r_1", "c_y");
    expect(cleared.focus).toBeUndefined();
    expect(cleared.doc.propertyConnections).toEqual([
      {
        id: "r_2",
        propertyId: "r_1",
        domainId: "c_x",
      },
      {
        id: "r_4",
        propertyId: "r_1",
        domainId: "c_x",
        rangeId: "c_z",
      },
    ]);
    expect(cleared.doc.properties).toEqual(doc.properties);
    expect(validateDocument(cleared.doc)).toBe(cleared.doc);
    expectDomainError(
      () => clearDomainClass(doc, "missing", "c_x"),
      "not-found",
    );
    expectDomainError(
      () => clearRangeClass(doc, "missing", "c_y"),
      "not-found",
    );
  });
});

describe("class links", () => {
  const base = () =>
    makeDoc({
      classes: [
        { id: "c_a", name: "A" },
        { id: "c_b", name: "B" },
        { id: "c_c", name: "C" },
      ],
      positions: [
        { nodeId: "c_a", x: 0, y: 0 },
        { nodeId: "c_b", x: 300, y: 0 },
        { nodeId: "c_c", x: 600, y: 0 },
      ],
    });

  it("creates a new target class and link atomically with placement", () => {
    const doc = deepFreeze(base());
    const at = { x: 0, y: 0 };
    const result = createClassLink(
      doc,
      {
        kind: "subclass",
        sourceId: "c_a",
        target: { kind: "new", name: "D", at },
      },
      seqEnv("l"),
    );
    expect(result.doc.classes.at(-1)).toEqual({ id: "l_1", name: "D" });
    expect(result.doc.positions.at(-1)).toEqual({
      nodeId: "l_1",
      ...freeSpot(doc.positions, at),
    });
    expect(result.doc.classLinks).toEqual([
      {
        id: "l_2",
        kind: "subclass",
        sourceId: "c_a",
        targetId: "l_1",
      },
    ]);
    expect(result.focus).toBe("l_2");
    expect(result.reveal).toEqual(["classes"]);
    expect(validateDocument(result.doc)).toBe(result.doc);
    expect(doc.classes).toHaveLength(3);
  });

  it("canonicalizes disjoint links and rejects duplicates, self links and cycles", () => {
    const doc = base();
    const canonical = addClassLink(
      doc,
      { kind: "disjoint", sourceId: "c_c", targetId: "c_a" },
      seqEnv("l"),
    );
    expect(canonical.doc.classLinks).toEqual([
      {
        id: "l_1",
        kind: "disjoint",
        sourceId: "c_a",
        targetId: "c_c",
      },
    ]);
    expect(canonical.focus).toBe("l_1");
    expect(canonical.reveal).toEqual(["classes"]);
    expectDomainError(
      () =>
        addClassLink(canonical.doc, {
          kind: "disjoint",
          sourceId: "c_c",
          targetId: "c_a",
        }),
      "duplicate",
      "This disjoint link already exists",
    );

    const subclass = addClassLink(
      doc,
      { kind: "subclass", sourceId: "c_a", targetId: "c_b" },
      seqEnv("l"),
    );
    expect(subclass.reveal).toEqual(["classes"]);
    expectDomainError(
      () =>
        addClassLink(subclass.doc, {
          kind: "subclass",
          sourceId: "c_a",
          targetId: "c_b",
        }),
      "duplicate",
      "This subclass link already exists",
    );
    expectDomainError(
      () =>
        addClassLink(doc, {
          kind: "subclass",
          sourceId: "c_a",
          targetId: "c_a",
        }),
      "invalid-input",
      "This creates a subclass cycle",
    );
    expectDomainError(
      () =>
        addClassLink(doc, {
          kind: "disjoint",
          sourceId: "c_a",
          targetId: "c_a",
        }),
      "invalid-input",
      "A class link needs two different classes",
    );

    const chain = addClassLink(
      subclass.doc,
      { kind: "subclass", sourceId: "c_b", targetId: "c_c" },
      seqEnv("m"),
    );
    expect(chain.reveal).toEqual(["classes"]);
    expectDomainError(
      () =>
        addClassLink(chain.doc, {
          kind: "subclass",
          sourceId: "c_c",
          targetId: "c_a",
        }),
      "invalid-input",
      "This creates a subclass cycle",
    );
    expectDomainError(
      () =>
        addClassLink(doc, {
          kind: "subclass",
          sourceId: "c_missing",
          targetId: "c_b",
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        createClassLink(doc, {
          kind: "subclass",
          sourceId: "c_a",
          target: { kind: "new", name: "A", at: { x: 0, y: 0 } },
        }),
      "duplicate-name",
      "A already exists",
    );
  });

  it("updates links with canonical order, duplicate and cycle rejection", () => {
    let doc = base();
    let result = addClassLink(
      doc,
      { kind: "subclass", sourceId: "c_a", targetId: "c_b" },
      seqEnv("l"),
    );
    doc = result.doc;
    const linkId = result.focus as string;
    const updated = updateClassLink(doc, linkId, {
      kind: "disjoint",
      sourceId: "c_b",
      targetId: "c_a",
    });
    expect(updated.focus).toBe(linkId);
    expect(updated.reveal).toEqual(["classes"]);
    expect(updated.doc.classLinks).toEqual([
      {
        id: linkId,
        kind: "disjoint",
        sourceId: "c_a",
        targetId: "c_b",
      },
    ]);
    expect(updateClassLink(updated.doc, linkId, {
      kind: "disjoint",
      sourceId: "c_a",
      targetId: "c_b",
    }).doc).toBe(updated.doc);
    expectDomainError(
      () =>
        updateClassLink(updated.doc, linkId, {
          kind: "subclass",
          sourceId: "c_a",
          targetId: "c_a",
        }),
      "invalid-input",
      "This creates a subclass cycle",
    );

    // Two subclass links; updating the second onto the first duplicates it.
    const two = addClassLink(
      doc,
      { kind: "subclass", sourceId: "c_b", targetId: "c_c" },
      seqEnv("k"),
    ).doc;
    expectDomainError(
      () =>
        updateClassLink(two, "k_1", {
          kind: "subclass",
          sourceId: "c_a",
          targetId: "c_b",
        }),
      "duplicate",
      "This subclass link already exists",
    );

    // Build B ⊆ C, C ⊆ A, D ⊆ A, then try updating D ⊆ A to A ⊆ B.
    let cycleDoc = makeDoc({
      classes: [
        { id: "c_a", name: "A" },
        { id: "c_b", name: "B" },
        { id: "c_c", name: "C" },
        { id: "c_d", name: "D" },
      ],
      positions: [
        { nodeId: "c_a", x: 0, y: 0 },
        { nodeId: "c_b", x: 300, y: 0 },
        { nodeId: "c_c", x: 600, y: 0 },
        { nodeId: "c_d", x: 0, y: 200 },
      ],
    });
    const cycleEnv = seqEnv("cy");
    for (const [source, target] of [
      ["c_b", "c_c"],
      ["c_c", "c_a"],
      ["c_d", "c_a"],
    ]) {
      result = addClassLink(
        cycleDoc,
        { kind: "subclass", sourceId: source, targetId: target },
        cycleEnv,
      );
      cycleDoc = result.doc;
    }
    const dLink = cycleDoc.classLinks.find(
      (l) => l.sourceId === "c_d",
    )?.id as string;
    expectDomainError(
      () =>
        updateClassLink(cycleDoc, dLink, {
          kind: "subclass",
          sourceId: "c_a",
          targetId: "c_b",
        }),
      "invalid-input",
      "This creates a subclass cycle",
    );
    expectDomainError(
      () =>
        updateClassLink(doc, "missing", {
          kind: "subclass",
          sourceId: "c_a",
          targetId: "c_b",
        }),
      "not-found",
    );
  });
});

describe("memberships and assertions", () => {
  it("adds and updates memberships with focus and validation", () => {
    const pets = makePetsDoc();
    const added = addMembership(
      pets,
      { individualId: "i_tom", classId: "c_pet" },
      seqEnv("m"),
    );
    expect(added.focus).toBe("m_1");
    expect(added.reveal).toEqual(["classes", "individuals"]);
    expect(added.doc.memberships.at(-1)).toEqual({
      id: "m_1",
      individualId: "i_tom",
      classId: "c_pet",
    });
    expect(validateDocument(added.doc)).toBe(added.doc);
    expectDomainError(
      () =>
        addMembership(added.doc, {
          individualId: "i_tom",
          classId: "c_pet",
        }),
      "duplicate",
      "This membership already exists",
    );
    expectDomainError(
      () =>
        addMembership(pets, {
          individualId: "missing",
          classId: "c_pet",
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        addMembership(pets, {
          individualId: "i_tom",
          classId: "missing",
        }),
      "not-found",
    );

    const updated = updateMembership(added.doc, "m_1", {
      individualId: "i_tom",
      classId: "c_dog",
    });
    expect(updated.focus).toBe("m_1");
    expect(updated.reveal).toEqual(["classes", "individuals"]);
    expect(updated.doc.memberships.at(-1)).toEqual({
      id: "m_1",
      individualId: "i_tom",
      classId: "c_dog",
    });

    const second = addMembership(
      updated.doc,
      { individualId: "i_tom", classId: "c_pet" },
      seqEnv("n"),
    );
    expectDomainError(
      () =>
        updateMembership(second.doc, "n_1", {
          individualId: "i_tom",
          classId: "c_dog",
        }),
      "duplicate",
      "This membership already exists",
    );
    expectDomainError(
      () =>
        updateMembership(second.doc, "missing", {
          individualId: "i_tom",
          classId: "c_person",
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        updateMembership(second.doc, "n_1", {
          individualId: "missing",
          classId: "c_person",
        }),
      "not-found",
    );
  });

  it("adds and updates assertions with focus and validation", () => {
    const pets = makePetsDoc();
    const added = addAssertion(
      pets,
      {
        subjectId: "i_tom",
        propertyId: "p_owns",
        objectId: "i_pips",
      },
      seqEnv("a"),
    );
    expect(added.focus).toBe("a_1");
    expect(added.reveal).toEqual(["individuals"]);
    expect(added.doc.assertions.at(-1)).toEqual({
      id: "a_1",
      subjectId: "i_tom",
      propertyId: "p_owns",
      objectId: "i_pips",
    });
    expect(validateDocument(added.doc)).toBe(added.doc);
    expectDomainError(
      () =>
        addAssertion(added.doc, {
          subjectId: "i_tom",
          propertyId: "p_owns",
          objectId: "i_pips",
        }),
      "duplicate",
      "This fact already exists",
    );
    expectDomainError(
      () =>
        addAssertion(pets, {
          subjectId: "missing",
          propertyId: "p_owns",
          objectId: "i_pips",
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        addAssertion(pets, {
          subjectId: "i_tom",
          propertyId: "missing",
          objectId: "i_pips",
        }),
      "not-found",
    );
    expectDomainError(
      () =>
        addAssertion(pets, {
          subjectId: "i_tom",
          propertyId: "p_owns",
          objectId: "missing",
        }),
      "not-found",
    );

    const updated = updateAssertion(added.doc, "a_1", {
      subjectId: "i_rex",
      propertyId: "p_is_owned_by",
      objectId: "i_tom",
    });
    expect(updated.focus).toBe("a_1");
    expect(updated.reveal).toEqual(["individuals"]);
    expect(updated.doc.assertions.at(-1)).toEqual({
      id: "a_1",
      subjectId: "i_rex",
      propertyId: "p_is_owned_by",
      objectId: "i_tom",
    });

    const second = addAssertion(
      updated.doc,
      {
        subjectId: "i_rex",
        propertyId: "p_owns",
        objectId: "i_felix",
      },
      seqEnv("b"),
    );
    expectDomainError(
      () =>
        updateAssertion(second.doc, "b_1", {
          subjectId: "i_rex",
          propertyId: "p_is_owned_by",
          objectId: "i_tom",
        }),
      "duplicate",
      "This fact already exists",
    );
    expectDomainError(
      () =>
        updateAssertion(second.doc, "missing", {
          subjectId: "i_rex",
          propertyId: "p_owns",
          objectId: "i_felix",
        }),
      "not-found",
    );
  });
});

describe("removal wrappers", () => {
  it("delegates each wrapper to planRemoval and validates the result", () => {
    const pets = makePetsDoc();
    const drinks = makeDrinksDoc();

    const removedClass = removeClass(pets, "c_dog");
    expect(removedClass.focus).toBeUndefined();
    expect(removedClass.doc.classes.some((c) => c.id === "c_dog")).toBe(false);
    expect(validateDocument(removedClass.doc)).toBe(removedClass.doc);
    expect(pets.classes).toHaveLength(4);

    const removedIndividual = removeIndividual(pets, "i_tom");
    expect(
      removedIndividual.doc.individuals.some((i) => i.id === "i_tom"),
    ).toBe(false);
    expect(validateDocument(removedIndividual.doc)).toBe(
      removedIndividual.doc,
    );

    const removedProperty = removeProperty(pets, "p_owns");
    expect(
      removedProperty.doc.properties.some((p) => p.id === "p_owns"),
    ).toBe(false);
    expect(validateDocument(removedProperty.doc)).toBe(removedProperty.doc);

    const removedConnection = removeConnection(drinks, {
      connectionId: "pc_pet_water",
    });
    expect(removedConnection.doc.propertyConnections).toHaveLength(1);
    expect(validateDocument(removedConnection.doc)).toBe(
      removedConnection.doc,
    );

    const aliasRemoved = removePropertyConnection(drinks, "pc_pet_water");
    expect(aliasRemoved.doc).toEqual(removedConnection.doc);

    expectDomainError(
      () =>
        removeConnection(drinks, {
          connectionId: "pc_person_water",
          alsoDeleteProperty: true,
        }),
      "invalid-removal",
      "Delete the property from the property editor, or remove this connection only.",
    );

    const removedLink = removeClassLink(pets, "l_dog_pet");
    expect(removedLink.doc.classLinks).toHaveLength(2);
    expect(validateDocument(removedLink.doc)).toBe(removedLink.doc);

    const removedMembership = removeMembership(pets, "m_tom_person");
    expect(removedMembership.doc.memberships).toHaveLength(3);
    expect(validateDocument(removedMembership.doc)).toBe(
      removedMembership.doc,
    );

    const removedAssertion = removeAssertion(pets, "a_tom_owns_rex");
    expect(removedAssertion.doc.assertions).toHaveLength(1);
    expect(validateDocument(removedAssertion.doc)).toBe(
      removedAssertion.doc,
    );

    expectDomainError(
      () => remove(drinks, { kind: "class", id: "missing" }),
      "not-found",
      "That item no longer exists.",
    );
    expectDomainError(
      () => removeClass(drinks, "missing"),
      "not-found",
      "That item no longer exists.",
    );
  });
});

describe("reveal hints", () => {
  it("omits hints on no-op and failed commands and copies hint arrays", () => {
    const drinks = makeDrinksDoc();
    const created = addClass(
      drinks,
      { name: "Orphan", at: { x: 0, y: 0 } },
      seqEnv("r"),
    );
    expect(created.reveal).toEqual(["classes"]);

    const linked = addClassLink(
      drinks,
      { kind: "disjoint", sourceId: "c_person", targetId: "c_pet" },
      seqEnv("d"),
    );
    expect(linked.reveal).toEqual(["classes"]);
    const unchanged = updateClassLink(linked.doc, linked.focus as string, {
      kind: "disjoint",
      sourceId: "c_person",
      targetId: "c_pet",
    });
    expect(unchanged.doc).toBe(linked.doc);
    expect(unchanged.reveal).toBeUndefined();

    const set = setTransitive(drinks, "p_drinks", true);
    expect(set.reveal).toBeUndefined();
    const same = setTransitive(set.doc, "p_drinks", true);
    expect(same.doc).toBe(set.doc);
    expect(same.reveal).toBeUndefined();

    expectDomainError(
      () =>
        addClass(
          drinks,
          { name: "Person", at: { x: 0, y: 0 } },
          seqEnv("x"),
        ),
      "duplicate-name",
    );

    const first = addClass(
      drinks,
      { name: "Fresh A", at: { x: 0, y: 0 } },
      seqEnv("a"),
    );
    const second = addClass(
      drinks,
      { name: "Fresh B", at: { x: 0, y: 0 } },
      seqEnv("b"),
    );
    expect(first.reveal).toEqual(["classes"]);
    expect(second.reveal).toEqual(["classes"]);
    expect(first.reveal).not.toBe(second.reveal);
    first.reveal?.push("individuals");
    expect(second.reveal).toEqual(["classes"]);
  });
});
