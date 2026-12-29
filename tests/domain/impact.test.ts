import { describe, expect, it } from "vitest";
import {
  addAssertion,
  addIndividual,
  addMembership,
  addPropertyConnection,
  createConnection,
  setInverse,
} from "../../src/domain/commands";
import { DomainError } from "../../src/domain/errors";
import { planRemoval } from "../../src/domain/impact";
import { validateDocument } from "../../src/domain/schema";
import type { Document, RemovalTarget } from "../../src/domain/types";
import {
  makeDrinksDoc,
  makePetsDoc,
  seqEnv,
} from "./builders";

function expectDomainError(run: () => unknown, code: string, message: string) {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(code);
    expect((error as DomainError).message).toBe(message);
    return;
  }
  throw new Error("Expected a DomainError");
}

function expectPlan(
  doc: Document,
  target: RemovalTarget,
  texts: string[],
  kinds: string[],
) {
  const snapshot = structuredClone(doc);
  const plan = planRemoval(doc, target);
  expect(doc).toEqual(snapshot);
  expect(validateDocument(plan.next)).toBe(plan.next);
  expect(plan.items.map((item) => item.text)).toEqual(texts);
  expect(plan.items.map((item) => item.kind)).toEqual(kinds);
  return plan;
}

function buildFullDrinksDoc() {
  let doc = makeDrinksDoc();
  const env = seqEnv("x");
  let result = addIndividual(
    doc,
    { name: "Tom", at: { x: -440, y: 250 }, classId: "c_person" },
    env,
  ); // x_1 individual, x_2 membership
  const tomId = result.focus as string;
  doc = result.doc;
  result = addIndividual(
    doc,
    { name: "Aqua", at: { x: 200, y: 250 } },
    env,
  ); // x_3 individual (untyped)
  const aquaId = result.focus as string;
  doc = result.doc;
  result = addAssertion(
    doc,
    { subjectId: tomId, propertyId: "p_drinks", objectId: aquaId },
    env,
  ); // x_4 assertion
  doc = result.doc;
  result = createConnection(
    doc,
    {
      property: { kind: "new", name: "isDrunkBy" },
      domainId: "c_pet",
      range: { kind: "existing", id: "c_person" },
    },
    env,
  ); // x_5 property, x_6 connection
  doc = result.doc;
  doc = setInverse(doc, "p_drinks", "x_5").doc;
  return {
    doc,
    tomId,
    aquaId,
    factId: "x_4",
    isDrunkById: "x_5",
    isDrunkByConnectionId: "x_6",
  };
}

describe("planRemoval: classes", () => {
  it("deletes Water from Drinks, keeping the property and dropping both connections", () => {
    const drinks = makeDrinksDoc();
    const plan = expectPlan(
      drinks,
      { kind: "class", id: "c_water" },
      [
        "Remove connection Person → drinks → Water",
        "Remove connection Pet → drinks → Water",
        'Property "drinks" remains without class connections',
      ],
      ["connection", "connection", "keptProperty"],
    );
    expect(plan.next.classes.map((c) => c.id)).toEqual([
      "c_person",
      "c_pet",
    ]);
    expect(plan.next.properties).toEqual(drinks.properties);
    expect(plan.next.propertyConnections).toEqual([]);
    expect(plan.next.positions.map((p) => p.nodeId)).toEqual([
      "c_person",
      "c_pet",
    ]);
    expect(plan.next.assertions).toEqual(drinks.assertions);
  });

  it("removes memberships to the class and notes newly untyped individuals", () => {
    let doc = makeDrinksDoc();
    const added = addIndividual(
      doc,
      { name: "Aqua", at: { x: 200, y: 250 }, classId: "c_water" },
      seqEnv("q"),
    );
    // q_1 individual, q_2 membership
    doc = added.doc;
    const plan = expectPlan(
      doc,
      { kind: "class", id: "c_water" },
      [
        "Remove connection Person → drinks → Water",
        "Remove connection Pet → drinks → Water",
        "Remove membership Aqua → Water",
        "Aqua will have no class",
        'Property "drinks" remains without class connections',
      ],
      [
        "connection",
        "connection",
        "membership",
        "untyped",
        "keptProperty",
      ],
    );
    expect(plan.next.individuals.map((i) => i.name)).toEqual(["Aqua"]);
    expect(plan.next.memberships).toEqual([]);
    expect(plan.next.positions.some((p) => p.nodeId === "q_1")).toBe(true);
    expect(plan.next.positions.some((p) => p.nodeId === "c_water")).toBe(
      false,
    );
  });

  it("deletes Pet from Pets with links removed, facts kept and properties kept", () => {
    const pets = makePetsDoc();
    const plan = expectPlan(
      pets,
      { kind: "class", id: "c_pet" },
      [
        "Remove connection Person → owns → Pet",
        "Remove connection Pet → isOwnedBy → Person",
        "Remove subclass Dog → Pet",
        "Remove subclass Cat → Pet",
        "Remove disjoint Person ↔ Pet",
        'Property "owns" remains without class connections',
        'Property "isOwnedBy" remains without class connections',
      ],
      [
        "connection",
        "connection",
        "classLink",
        "classLink",
        "classLink",
        "keptProperty",
        "keptProperty",
      ],
    );
    expect(plan.next.classes.map((c) => c.id)).toEqual([
      "c_dog",
      "c_person",
      "c_cat",
    ]);
    expect(plan.next.classLinks).toEqual([]);
    expect(plan.next.properties).toEqual(pets.properties);
    expect(plan.next.propertyConnections).toEqual([]);
    expect(plan.next.assertions).toEqual(pets.assertions);
    expect(plan.next.individuals).toEqual(pets.individuals);
    expect(plan.next.memberships).toEqual(pets.memberships);
    expect(plan.next.positions).toHaveLength(7);
    expect(plan.next.positions.some((p) => p.nodeId === "c_pet")).toBe(
      false,
    );
  });
});

describe("planRemoval: properties and connections", () => {
  it("deletes a property with its connections, facts and inverse partner link", () => {
    const { doc } = buildFullDrinksDoc();
    const plan = expectPlan(
      doc,
      { kind: "property", id: "p_drinks" },
      [
        'Delete property "drinks"',
        "Remove connection Person → drinks → Water",
        "Remove connection Pet → drinks → Water",
        "Remove fact Tom drinks Aqua",
        "Clear inverse on isDrunkBy",
      ],
      ["property", "connection", "connection", "assertion", "inverse"],
    );
    expect(plan.next.properties.map((p) => p.id)).toEqual(["x_5"]);
    expect(plan.next.properties[0].inverseOfId).toBeUndefined();
    expect(plan.next.propertyConnections.map((c) => c.id)).toEqual(["x_6"]);
    expect(plan.next.assertions).toEqual([]);
    expect(plan.next.classes).toEqual(doc.classes);
    expect(plan.next.individuals).toEqual(doc.individuals);
    expect(plan.next.positions).toEqual(doc.positions);
  });

  it("removes one connection and keeps the property and facts", () => {
    const { doc } = buildFullDrinksDoc();
    const plan = expectPlan(
      doc,
      { kind: "connection", id: "pc_person_water" },
      ["Remove connection Person → drinks → Water"],
      ["connection"],
    );
    expect(plan.next.properties).toEqual(doc.properties);
    expect(plan.next.propertyConnections.map((c) => c.id)).toEqual([
      "pc_pet_water",
      "x_6",
    ]);
    expect(plan.next.assertions).toEqual(doc.assertions);
  });

  it("notes when the last connection is removed but the property stays", () => {
    const { doc } = buildFullDrinksDoc();
    const afterOne = planRemoval(doc, {
      kind: "connection",
      id: "pc_person_water",
    }).next;
    const plan = expectPlan(
      afterOne,
      { kind: "connection", id: "pc_pet_water" },
      [
        "Remove connection Pet → drinks → Water",
        'Property "drinks" remains without class connections',
      ],
      ["connection", "keptProperty"],
    );
    expect(plan.next.properties).toEqual(doc.properties);
    expect(plan.next.propertyConnections.map((c) => c.id)).toEqual(["x_6"]);
    expect(plan.next.assertions).toEqual(doc.assertions);
    expect(
      plan.next.properties.find((p) => p.id === "p_drinks")?.inverseOfId,
    ).toBe("x_5");
  });

  it("rejects alsoDeleteProperty unless it is the last connection", () => {
    const drinks = makeDrinksDoc();
    const snapshot = structuredClone(drinks);
    expectDomainError(
      () =>
        planRemoval(drinks, {
          kind: "connection",
          id: "pc_person_water",
          alsoDeleteProperty: true,
        }),
      "invalid-removal",
      "Delete the property from the property editor, or remove this connection only.",
    );
    expect(drinks).toEqual(snapshot);
  });

  it("delegates full property impact when the last connection is removed with the flag", () => {
    const { doc } = buildFullDrinksDoc();
    const afterOne = planRemoval(doc, {
      kind: "connection",
      id: "pc_person_water",
    }).next;
    const plan = expectPlan(
      afterOne,
      {
        kind: "connection",
        id: "pc_pet_water",
        alsoDeleteProperty: true,
      },
      [
        'Delete property "drinks"',
        "Remove connection Pet → drinks → Water",
        "Remove fact Tom drinks Aqua",
        "Clear inverse on isDrunkBy",
      ],
      ["property", "connection", "assertion", "inverse"],
    );
    const propertyPlan = planRemoval(afterOne, {
      kind: "property",
      id: "p_drinks",
    });
    expect(plan).toEqual(propertyPlan);
  });

  it("prints No class for missing connection sides", () => {
    let drinks = makeDrinksDoc();
    const added = addPropertyConnection(
      drinks,
      { propertyId: "p_drinks", domainId: "c_person" },
      seqEnv("partial"),
    );
    drinks = added.doc;
    const partialId = added.focus as string;
    const plan = expectPlan(
      drinks,
      { kind: "connection", id: partialId },
      ["Remove connection Person → drinks → No class"],
      ["connection"],
    );
    expect(plan.next.propertyConnections).toHaveLength(2);
  });
});

describe("planRemoval: individuals, links, memberships and assertions", () => {
  it("removes an individual with its memberships and assertions on either side", () => {
    const pets = makePetsDoc();
    const plan = expectPlan(
      pets,
      { kind: "individual", id: "i_tom" },
      [
        "Remove membership Tom → Person",
        "Remove fact Tom owns Rex",
        "Remove fact Tom owns Felix",
      ],
      ["membership", "assertion", "assertion"],
    );
    expect(plan.next.individuals.map((i) => i.id)).toEqual([
      "i_rex",
      "i_felix",
      "i_pips",
    ]);
    expect(plan.next.positions.some((p) => p.nodeId === "i_tom")).toBe(false);
    expect(plan.next.memberships).toHaveLength(3);
    expect(plan.next.assertions).toEqual([]);
    expect(plan.next.classes).toEqual(pets.classes);
    expect(plan.next.properties).toEqual(pets.properties);
    expect(plan.next.classLinks).toEqual(pets.classLinks);
  });

  it("removes a class link only", () => {
    const pets = makePetsDoc();
    const subclassPlan = expectPlan(
      pets,
      { kind: "classLink", id: "l_dog_pet" },
      ["Remove subclass Dog → Pet"],
      ["classLink"],
    );
    expect(subclassPlan.next.classLinks.map((l) => l.id)).toEqual([
      "l_cat_pet",
      "l_pet_person",
    ]);
    const disjointPlan = expectPlan(
      pets,
      { kind: "classLink", id: "l_pet_person" },
      ["Remove disjoint Person ↔ Pet"],
      ["classLink"],
    );
    expect(disjointPlan.next.classLinks).toHaveLength(2);
  });

  it("removes a membership and notes an individual who becomes untyped", () => {
    const pets = makePetsDoc();
    const plan = expectPlan(
      pets,
      { kind: "membership", id: "m_tom_person" },
      ["Remove membership Tom → Person", "Tom will have no class"],
      ["membership", "untyped"],
    );
    expect(plan.next.individuals).toEqual(pets.individuals);
    expect(plan.next.memberships).toHaveLength(3);
    expect(plan.next.assertions).toEqual(pets.assertions);

    const stillTyped = addMembership(
      pets,
      { individualId: "i_tom", classId: "c_dog" },
      seqEnv("extra"),
    ).doc;
    expectPlan(
      stillTyped,
      { kind: "membership", id: "m_tom_person" },
      ["Remove membership Tom → Person"],
      ["membership"],
    );
  });

  it("removes an assertion only", () => {
    const pets = makePetsDoc();
    const plan = expectPlan(
      pets,
      { kind: "assertion", id: "a_tom_owns_rex" },
      ["Remove fact Tom owns Rex"],
      ["assertion"],
    );
    expect(plan.next.assertions.map((a) => a.id)).toEqual([
      "a_tom_owns_felix",
    ]);
    expect(plan.next.individuals).toEqual(pets.individuals);
    expect(plan.next.properties).toEqual(pets.properties);
  });

  it("throws for missing targets without touching the document", () => {
    const pets = makePetsDoc();
    const snapshot = structuredClone(pets);
    const targets: RemovalTarget[] = [
      { kind: "class", id: "missing" },
      { kind: "individual", id: "missing" },
      { kind: "property", id: "missing" },
      { kind: "connection", id: "missing" },
      { kind: "connection", id: "missing", alsoDeleteProperty: true },
      { kind: "classLink", id: "missing" },
      { kind: "membership", id: "missing" },
      { kind: "assertion", id: "missing" },
    ];
    for (const target of targets) {
      expectDomainError(
        () => planRemoval(pets, target),
        "not-found",
        "That item no longer exists.",
      );
    }
    expect(pets).toEqual(snapshot);
  });
});
