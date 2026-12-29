import { describe, expect, it } from "vitest";
import {
  addAssertion,
  addClass,
  addClassLink,
  addIndividual,
  addMembership,
  addPropertyConnection,
  createConnection,
  updatePropertyConnection,
} from "../../src/domain/commands";
import {
  classRecord,
  completeConnectionsOf,
  connectionKey,
  connectionSummary,
  connectionsOf,
  domainClasses,
  factsOfProperty,
  individualRecord,
  knownTypes,
  matchingConnections,
  nameOf,
  propertyConnectionSummaries,
  propertyRecord,
  rangeClasses,
  typeClosure,
} from "../../src/domain/queries";
import { makeDoc, makeDrinksDoc, makePetsDoc, seqEnv } from "./builders";

const points = [
  { nodeId: "c_a", x: 0, y: 0 },
  { nodeId: "c_b", x: 300, y: 0 },
  { nodeId: "c_c", x: 600, y: 0 },
];

describe("record lookups", () => {
  it("finds records by ID and resolves names across kinds", () => {
    const pets = makePetsDoc();
    expect(classRecord(pets, "c_dog")).toEqual({ id: "c_dog", name: "Dog" });
    expect(classRecord(pets, "i_tom")).toBeUndefined();
    expect(individualRecord(pets, "i_tom")).toEqual({
      id: "i_tom",
      name: "Tom",
    });
    expect(propertyRecord(pets, "p_owns")?.name).toBe("owns");
    expect(nameOf(pets, "c_dog")).toBe("Dog");
    expect(nameOf(pets, "i_tom")).toBe("Tom");
    expect(nameOf(pets, "p_owns")).toBe("owns");
    expect(nameOf(pets, "m_tom_person")).toBeUndefined();
    expect(nameOf(pets, "missing")).toBeUndefined();
  });
});

describe("connection sets and summaries", () => {
  function buildConnections() {
    let doc = makeDoc({
      classes: [
        { id: "c_a", name: "A" },
        { id: "c_b", name: "B" },
        { id: "c_c", name: "C" },
      ],
      positions: points,
    });
    const env = seqEnv("n");
    let result = createConnection(
      doc,
      {
        property: { kind: "new", name: "rel" },
        domainId: "c_a",
        range: { kind: "existing", id: "c_b" },
      },
      env,
    );
    doc = result.doc;
    result = addPropertyConnection(
      doc,
      { propertyId: "n_1", domainId: "c_a", rangeId: "c_c" },
      env,
    );
    doc = result.doc;
    result = addPropertyConnection(
      doc,
      { propertyId: "n_1", domainId: "c_b" },
      env,
    );
    doc = result.doc;
    result = addPropertyConnection(
      doc,
      { propertyId: "n_1", rangeId: "c_b" },
      env,
    );
    return { doc: result.doc, propertyId: "n_1" };
  }

  it("lists connections, complete connections and union class sets in order", () => {
    const { doc, propertyId } = buildConnections();
    expect(connectionsOf(doc, propertyId).map((c) => c.id)).toEqual([
      "n_2",
      "n_3",
      "n_4",
      "n_5",
    ]);
    expect(completeConnectionsOf(doc, propertyId).map((c) => c.id)).toEqual([
      "n_2",
      "n_3",
    ]);
    expect(domainClasses(doc, propertyId)).toEqual(["c_a", "c_b"]);
    expect(rangeClasses(doc, propertyId)).toEqual(["c_b", "c_c"]);
    expect(
      propertyConnectionSummaries(doc, propertyId),
    ).toEqual(["A → B", "A → C"]);
    expect(connectionSummary(doc, connectionsOf(doc, propertyId)[2])).toBe(
      "B → No class",
    );
    expect(connectionSummary(doc, connectionsOf(doc, propertyId)[3])).toBe(
      "No class → B",
    );
  });

  it("returns no summaries for a property with only partial connections", () => {
    let doc = makeDrinksDoc();
    const env = seqEnv("p");
    const result = createConnection(
      doc,
      {
        property: { kind: "new", name: "partialOnly" },
        domainId: "c_person",
        range: { kind: "existing", id: "c_water" },
      },
      env,
    );
    doc = result.doc;
    const propertyId = "p_1";
    const connectionId = result.focus as string;
    doc = updatePropertyConnection(doc, connectionId, { rangeId: null }).doc;
    expect(propertyConnectionSummaries(doc, propertyId)).toEqual([]);
    expect(completeConnectionsOf(doc, propertyId)).toEqual([]);
    expect(connectionsOf(doc, propertyId)).toHaveLength(1);
    expect(domainClasses(doc, propertyId)).toEqual(["c_person"]);
    expect(rangeClasses(doc, propertyId)).toEqual([]);
  });

  it("keys connections by property, domain and range with nulls for missing sides", () => {
    expect(
      connectionKey({
        propertyId: "p",
        domainId: "a",
        rangeId: "b",
      }),
    ).toBe('["p","a","b"]');
    expect(connectionKey({ propertyId: "p", domainId: "a" })).toBe(
      '["p","a",null]',
    );
    expect(connectionKey({ propertyId: "p", rangeId: "b" })).toBe(
      '["p",null,"b"]',
    );
  });
});

describe("factsOfProperty", () => {
  it("returns assertions for the property in document order", () => {
    const pets = makePetsDoc();
    expect(factsOfProperty(pets, "p_owns").map((a) => a.id)).toEqual([
      "a_tom_owns_rex",
      "a_tom_owns_felix",
    ]);
    expect(factsOfProperty(pets, "p_is_owned_by")).toEqual([]);
  });
});

describe("type closure", () => {
  it("follows subclass chains with multiple parents and shared nodes", () => {
    let doc = makeDoc({
      classes: [
        { id: "c_a", name: "A" },
        { id: "c_b", name: "B" },
        { id: "c_c", name: "C" },
        { id: "c_d", name: "D" },
        { id: "c_e", name: "E" },
      ],
      positions: [
        ...points,
        { nodeId: "c_d", x: 0, y: 200 },
        { nodeId: "c_e", x: 300, y: 200 },
      ],
    });
    const env = seqEnv("l");
    doc = addClassLink(
      doc,
      { kind: "subclass", sourceId: "c_a", targetId: "c_b" },
      env,
    ).doc;
    doc = addClassLink(
      doc,
      { kind: "subclass", sourceId: "c_b", targetId: "c_c" },
      env,
    ).doc;
    doc = addClassLink(
      doc,
      { kind: "subclass", sourceId: "c_a", targetId: "c_d" },
      env,
    ).doc;
    doc = addClassLink(
      doc,
      { kind: "subclass", sourceId: "c_c", targetId: "c_e" },
      env,
    ).doc;

    const closure = typeClosure(doc, "c_a");
    expect([...closure]).toEqual([
      "c_a",
      "c_b",
      "c_d",
      "c_c",
      "c_e",
    ]);
    expect([...typeClosure(doc, "c_c")]).toEqual(["c_c", "c_e"]);
    expect([...typeClosure(doc, "c_e")]).toEqual(["c_e"]);
    expect([...typeClosure(doc, "missing")]).toEqual(["missing"]);
  });

  it("does not follow disjoint links or inherited links backwards", () => {
    let doc = makeDoc({
      classes: [
        { id: "c_a", name: "A" },
        { id: "c_b", name: "B" },
      ],
      positions: [
        { nodeId: "c_a", x: 0, y: 0 },
        { nodeId: "c_b", x: 300, y: 0 },
      ],
    });
    doc = addClassLink(
      doc,
      { kind: "subclass", sourceId: "c_b", targetId: "c_a" },
      seqEnv("l"),
    ).doc;
    doc = addClassLink(
      doc,
      { kind: "disjoint", sourceId: "c_a", targetId: "c_b" },
      seqEnv("d"),
    ).doc;
    expect([...typeClosure(doc, "c_a")]).toEqual(["c_a"]);
    expect([...typeClosure(doc, "c_b")]).toEqual(["c_b", "c_a"]);
  });
});

describe("knownTypes and matchingConnections", () => {
  function buildWorld() {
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
    ); // x_3 individual
    const aquaId = result.focus as string;
    doc = result.doc;
    doc = addMembership(
      doc,
      { individualId: aquaId, classId: "c_water" },
      env,
    ).doc; // x_4
    result = addClass(doc, { name: "Dog", at: { x: -100, y: 50 } }, env);
    const dogId = result.focus as string; // x_5
    doc = result.doc;
    doc = addClassLink(
      doc,
      { kind: "subclass", sourceId: dogId, targetId: "c_pet" },
      env,
    ).doc; // x_6 link
    result = addIndividual(
      doc,
      { name: "Buddy", at: { x: -100, y: 250 }, classId: dogId },
      env,
    ); // x_7 individual, x_8 membership
    const buddyId = result.focus as string;
    doc = result.doc;
    return { doc, tomId, aquaId, dogId, buddyId };
  }

  it("combines stated memberships with superclass closure", () => {
    const { doc, tomId, buddyId } = buildWorld();
    expect([...knownTypes(doc, tomId)]).toEqual(["c_person"]);
    expect([...knownTypes(doc, buddyId)]).toEqual(["x_5", "c_pet"]);
    expect([...knownTypes(doc, "x_3")]).toEqual(["c_water"]);
    expect(knownTypes(doc, "i_unknown").size).toBe(0);
  });

  it("matches complete connections using subclass types and ignores partials", () => {
    const { doc: base, tomId, aquaId, buddyId } = buildWorld();
    let doc = base;
    expect(
      matchingConnections(doc, {
        subjectId: tomId,
        propertyId: "p_drinks",
        objectId: aquaId,
      }).map((c) => c.id),
    ).toEqual(["pc_person_water"]);
    expect(
      matchingConnections(doc, {
        subjectId: buddyId,
        propertyId: "p_drinks",
        objectId: aquaId,
      }).map((c) => c.id),
    ).toEqual(["pc_pet_water"]);
    const untyped = addIndividual(
      doc,
      { name: "Nemo", at: { x: 500, y: 250 } },
      seqEnv("u"),
    );
    expect(
      matchingConnections(untyped.doc, {
        subjectId: untyped.focus as string,
        propertyId: "p_drinks",
        objectId: aquaId,
      }),
    ).toEqual([]);

    doc = addPropertyConnection(
      doc,
      { propertyId: "p_drinks", domainId: "c_person" },
      seqEnv("p"),
    ).doc;
    expect(
      matchingConnections(doc, {
        subjectId: tomId,
        propertyId: "p_drinks",
        objectId: aquaId,
      }).map((c) => c.id),
    ).toEqual(["pc_person_water"]);
  });

  it("returns every matching connection when the subject has several types", () => {
    let doc = makeDrinksDoc();
    const env = seqEnv("x");
    let result = addIndividual(
      doc,
      { name: "Both", at: { x: -440, y: 250 } },
      env,
    );
    const bothId = result.focus as string;
    doc = result.doc;
    doc = addMembership(
      doc,
      { individualId: bothId, classId: "c_person" },
      env,
    ).doc;
    doc = addMembership(
      doc,
      { individualId: bothId, classId: "c_pet" },
      env,
    ).doc;
    result = addIndividual(doc, { name: "Aqua", at: { x: 200, y: 250 } }, env);
    const aquaId = result.focus as string;
    doc = result.doc;
    doc = addMembership(
      doc,
      { individualId: aquaId, classId: "c_water" },
      env,
    ).doc;
    expect(
      matchingConnections(doc, {
        subjectId: bothId,
        propertyId: "p_drinks",
        objectId: aquaId,
      }).map((c) => c.id),
    ).toEqual(["pc_person_water", "pc_pet_water"]);
  });

  it("keeps facts filtering independent from type hints", () => {
    const pets = makePetsDoc();
    expect(factsOfProperty(pets, "p_owns")).toHaveLength(2);
    let doc = pets;
    doc = addAssertion(
      doc,
      {
        subjectId: "i_rex",
        propertyId: "p_owns",
        objectId: "i_felix",
      },
      seqEnv("a"),
    ).doc;
    expect(factsOfProperty(doc, "p_owns")).toHaveLength(3);
    expect(
      matchingConnections(doc, {
        subjectId: "i_rex",
        propertyId: "p_owns",
        objectId: "i_felix",
      }),
    ).toEqual([]);
  });
});
