import { describe, expect, it } from "vitest";
import { project } from "../../src/canvas/project";
import example from "../../src/samples/example.json";
import { validateDocument } from "../../src/domain/schema";
import { factsInIssue, reason } from "../../src/semantics/reasoner";
import type {
  Contradiction,
  ReasonerResult,
  TypeConstraint,
} from "../../src/semantics/reasoner";
import { addPropertyConnection } from "../../src/domain/commands";
import {
  makeDoc,
  makeDrinksDoc,
  makePetsDoc,
  seqEnv,
} from "../domain/builders";

const CLASSES_ONLY = { classes: true, individuals: false };
const INDIVIDUALS_ONLY = { classes: false, individuals: true };
const BOTH = { classes: true, individuals: true };
const NONE = { classes: false, individuals: false };

function fakeReasoner(): ReasonerResult {
  const constraint = (
    key: string,
    individualId: string,
    candidates: string[],
    side: "domain" | "range",
  ): [string, TypeConstraint] => [
    key,
    {
      key,
      individualId,
      propertyId: "p_drinks",
      side,
      candidates,
      from: "i_rex|p_drinks|i_aqua",
      because: "because",
    },
  ];
  const contradiction = (
    id: string,
    individualId: string,
    classes: string[],
  ): Contradiction => ({
    id,
    kind: "disjoint",
    individualId,
    classes,
    from: [],
    because: "because",
  });
  return {
    facts: new Map([
      ["i_rex|type|c_dog", { s: "i_rex", p: "type", o: "c_dog", inferred: false }],
      [
        "i_felix|type|c_cat",
        { s: "i_felix", p: "type", o: "c_cat", inferred: false },
      ],
      [
        "i_tom|type|c_person",
        { s: "i_tom", p: "type", o: "c_person", inferred: false },
      ],
      [
        "i_pips|type|c_pet",
        { s: "i_pips", p: "type", o: "c_pet", inferred: true },
      ],
      [
        "i_rex|p_is_owned_by|i_tom",
        { s: "i_rex", p: "p_is_owned_by", o: "i_tom", inferred: true },
      ],
      [
        "c_dog|subClassOf|c_cat",
        { s: "c_dog", p: "subClassOf", o: "c_cat", inferred: true },
      ],
      [
        "alias-key",
        { s: "i_tom", p: "type", o: "c_person", inferred: true },
      ],
    ]),
    constraints: new Map([
      constraint(
        "constraint:i_rex:p_drinks:domain:c_person,c_pet",
        "i_rex",
        ["c_person", "c_pet"],
        "domain",
      ),
      constraint(
        "constraint:i_felix:p_drinks:domain:c_cat,c_pet",
        "i_felix",
        ["c_cat", "c_pet"],
        "domain",
      ),
      constraint(
        "constraint:i_pips:p_drinks:range:c_pet",
        "i_pips",
        ["c_pet"],
        "range",
      ),
    ]),
    contradictions: [
      contradiction("disjoint:i_rex:c_dog|c_person", "i_rex", [
        "c_dog",
        "c_person",
      ]),
      contradiction("disjoint:i_tom:c_dog|c_person", "i_tom", [
        "c_dog",
        "c_person",
      ]),
    ],
  };
}

describe("project nodes and stated edges", () => {
  it("projects the Drinks fixture with one shared property across two connections", () => {
    const drinks = makeDrinksDoc();
    const { nodes, edges } = project(drinks, { layers: CLASSES_ONLY });
    expect(nodes.map((node) => node.id)).toEqual([
      "c_person",
      "c_pet",
      "c_water",
    ]);
    expect(nodes.map((node) => node.name)).toEqual([
      "Person",
      "Pet",
      "Water",
    ]);
    expect(nodes.every((node) => node.kind === "class")).toBe(true);
    expect(nodes[0]).toMatchObject({ x: -440, y: -170, w: 140, h: 44 });

    expect(edges).toHaveLength(2);
    for (const edge of edges) {
      expect(edge).toMatchObject({
        kind: "property",
        name: "drinks",
        propertyId: "p_drinks",
        editable: true,
        connectionId: edge.id,
      });
      expect(edge.transitive).toBeUndefined();
      expect(edge.inverseLabel).toBeUndefined();
    }
    const personEdge = edges.find((edge) => edge.id === "pc_person_water");
    expect(personEdge).toMatchObject({ a: "c_person", b: "c_water" });
    const petEdge = edges.find((edge) => edge.id === "pc_pet_water");
    expect(petEdge).toMatchObject({ a: "c_pet", b: "c_water" });

    const withPartial = addPropertyConnection(
      drinks,
      { propertyId: "p_drinks", domainId: "c_person" },
      seqEnv("partial"),
    );
    expect(
      project(withPartial.doc, { layers: CLASSES_ONLY }).edges,
    ).toHaveLength(2);
  });

  it("projects Pets with both layers and with classes only", () => {
    const pets = makePetsDoc();
    const on = project(pets, { layers: BOTH });
    expect(on.nodes).toHaveLength(8);
    expect(on.nodes.map((node) => node.id)).toEqual([
      "c_dog",
      "c_person",
      "c_pet",
      "c_cat",
      "i_tom",
      "i_rex",
      "i_felix",
      "i_pips",
    ]);
    expect(on.edges.filter((edge) => edge.kind === "property")).toHaveLength(
      2,
    );
    expect(on.edges.filter((edge) => edge.kind === "subclass")).toHaveLength(
      2,
    );
    expect(on.edges.filter((edge) => edge.kind === "disjoint")).toHaveLength(
      1,
    );
    expect(on.edges.filter((edge) => edge.kind === "membership")).toHaveLength(
      4,
    );
    expect(on.edges.filter((edge) => edge.kind === "assertion")).toHaveLength(
      2,
    );

    const owns = on.edges.find((edge) => edge.id === "pc_owns");
    expect(owns).toMatchObject({
      kind: "property",
      name: "owns",
      a: "c_person",
      b: "c_pet",
      propertyId: "p_owns",
      connectionId: "pc_owns",
      inverseLabel: "isOwnedBy",
      editable: true,
    });
    const ownedBy = on.edges.find((edge) => edge.id === "pc_is_owned_by");
    expect(ownedBy?.inverseLabel).toBe("owns");

    const disjoint = on.edges.find((edge) => edge.kind === "disjoint");
    expect(disjoint).toMatchObject({
      id: "l_pet_person",
      name: "disjoint with",
      a: "c_person",
      b: "c_pet",
      factKey: "c_person|disjointWith|c_pet",
      editable: true,
    });

    const subclass = on.edges.find((edge) => edge.id === "l_dog_pet");
    expect(subclass).toMatchObject({
      kind: "subclass",
      name: "subclass of",
      a: "c_dog",
      b: "c_pet",
      factKey: "c_dog|subClassOf|c_pet",
    });

    const assertion = on.edges.find((edge) => edge.id === "a_tom_owns_rex");
    expect(assertion).toMatchObject({
      kind: "assertion",
      name: "owns",
      a: "i_tom",
      b: "i_rex",
      factKey: "i_tom|p_owns|i_rex",
      editable: true,
    });

    const membership = on.edges.find((edge) => edge.id === "m_tom_person");
    expect(membership).toMatchObject({
      kind: "membership",
      name: "type",
      a: "i_tom",
      b: "c_person",
      factKey: "i_tom|type|c_person",
      editable: true,
    });

    expect(on.edges).toHaveLength(11);

    const off = project(pets, { layers: CLASSES_ONLY });
    expect(off.nodes).toEqual(
      on.nodes.filter((node) => node.kind === "class"),
    );
    expect(off.edges.map((edge) => edge.id)).toEqual([
      "pc_owns",
      "pc_is_owned_by",
      "l_dog_pet",
      "l_cat_pet",
      "l_pet_person",
    ]);
    expect(off.edges.every((edge) => edge.kind !== "membership")).toBe(true);
    expect(off.edges.every((edge) => edge.kind !== "assertion")).toBe(true);
  });

  it("projects individuals only and both-off combinations on Pets", () => {
    const pets = makePetsDoc();
    const only = project(pets, { layers: INDIVIDUALS_ONLY });
    expect(only.nodes.map((node) => node.id)).toEqual([
      "i_tom",
      "i_rex",
      "i_felix",
      "i_pips",
    ]);
    expect(only.nodes.every((node) => node.kind === "individual")).toBe(
      true,
    );
    expect(only.edges.map((edge) => edge.id)).toEqual([
      "a_tom_owns_rex",
      "a_tom_owns_felix",
    ]);
    expect(only.edges.every((edge) => edge.kind === "assertion")).toBe(
      true,
    );

    const none = project(pets, { layers: NONE });
    expect(none).toEqual({ nodes: [], edges: [] });
  });

  it("computes node widths and heights from the shared geometry contract", () => {
    const doc = makeDoc({
      classes: [
        { id: "c_short", name: "A" },
        { id: "c_mid", name: "Twelve chars" },
        { id: "c_long", name: "A class name that is far too long to fit" },
      ],
      individuals: [
        { id: "i_tom", name: "Tom" },
        { id: "i_long", name: "An individual name that is far too long to fit" },
      ],
      positions: [
        { nodeId: "c_short", x: 0, y: 0 },
        { nodeId: "c_mid", x: 300, y: 0 },
        { nodeId: "c_long", x: 600, y: 0 },
        { nodeId: "i_tom", x: 0, y: 200 },
        { nodeId: "i_long", x: 300, y: 200 },
      ],
    });
    const { nodes } = project(doc, { layers: BOTH });
    expect(nodes[0]).toMatchObject({ w: 140, h: 44 });
    expect(nodes[1]).toMatchObject({ w: 182, h: 44 });
    expect(nodes[2]).toMatchObject({ w: 248, h: 44 });
    const tom = nodes.find((node) => node.id === "i_tom");
    expect(tom).toMatchObject({ w: 112, h: 36 });
    const long = nodes.find((node) => node.id === "i_long");
    expect(long).toMatchObject({ w: 220, h: 36 });
  });

  it("throws when a visible node has no position but skips hidden ones", () => {
    const missingClass = makeDoc({
      classes: [{ id: "c_x", name: "X" }],
    });
    expect(() => project(missingClass, { layers: CLASSES_ONLY })).toThrow(
      "Missing position for c_x",
    );
    expect(project(missingClass, { layers: INDIVIDUALS_ONLY })).toEqual({
      nodes: [],
      edges: [],
    });

    const drinks = makeDrinksDoc();
    const missingIndividual = {
      ...structuredClone(drinks),
      individuals: [{ id: "i_x", name: "X" }],
    };
    expect(() =>
      project(missingIndividual, { layers: BOTH }),
    ).toThrow("Missing position for i_x");
    expect(
      project(missingIndividual, { layers: CLASSES_ONLY }).nodes,
    ).toHaveLength(3);
    expect(() =>
      project(missingIndividual, { layers: INDIVIDUALS_ONLY }),
    ).toThrow("Missing position for i_x");
  });
});

describe("project inferred overlay and badges", () => {
  const pets = makePetsDoc();

  it("adds inferred edges and badges only when inferences are visible", () => {
    const reasoner = fakeReasoner();
    const on = project(pets, {
      layers: BOTH,
      reasoner,
      inferencesVisible: true,
    });
    expect(on.edges).toHaveLength(14);

    const inferredType = on.edges.find(
      (edge) => edge.id === "inferred:i_pips|type|c_pet",
    );
    expect(inferredType).toMatchObject({
      kind: "inferred-type",
      name: "is a",
      a: "i_pips",
      b: "c_pet",
      factKey: "i_pips|type|c_pet",
      editable: false,
    });

    const inferredAssertion = on.edges.find(
      (edge) => edge.id === "inferred:i_rex|p_is_owned_by|i_tom",
    );
    expect(inferredAssertion).toMatchObject({
      kind: "inferred-assertion",
      name: "isOwnedBy",
      a: "i_rex",
      b: "i_tom",
      propertyId: "p_is_owned_by",
      inverseLabel: "owns",
      editable: false,
    });

    const inferredSubclass = on.edges.find(
      (edge) => edge.id === "inferred:c_dog|subClassOf|c_cat",
    );
    expect(inferredSubclass).toMatchObject({
      kind: "inferred-subclass",
      name: "subclass of",
      a: "c_dog",
      b: "c_cat",
      editable: false,
    });
    // The defensive duplicate must not produce an inferred edge.
    expect(on.edges.some((edge) => edge.id === "inferred:alias-key")).toBe(
      false,
    );

    const rex = on.nodes.find((node) => node.id === "i_rex");
    expect(rex?.badges).toEqual(["contradiction", "constraint"]);
    const tom = on.nodes.find((node) => node.id === "i_tom");
    expect(tom?.badges).toEqual(["contradiction"]);
    const felix = on.nodes.find((node) => node.id === "i_felix");
    expect(felix?.badges).toBeUndefined();
    const pips = on.nodes.find((node) => node.id === "i_pips");
    expect(pips?.badges).toBeUndefined();
    expect(
      on.nodes.filter((node) => node.kind === "class").every(
        (node) => node.badges === undefined,
      ),
    ).toBe(true);
  });

  it("keeps class-level inferred edges with classes only", () => {
    const reasoner = fakeReasoner();
    const off = project(pets, {
      layers: CLASSES_ONLY,
      reasoner,
      inferencesVisible: true,
    });
    expect(off.edges.map((edge) => edge.id)).toEqual([
      "pc_owns",
      "pc_is_owned_by",
      "l_dog_pet",
      "l_cat_pet",
      "l_pet_person",
      "inferred:c_dog|subClassOf|c_cat",
    ]);
    expect(off.nodes.every((node) => node.badges === undefined)).toBe(true);
  });

  it("keeps individual-level inferred edges and badges with individuals only", () => {
    const reasoner = fakeReasoner();
    const only = project(pets, {
      layers: INDIVIDUALS_ONLY,
      reasoner,
      inferencesVisible: true,
    });
    expect(only.nodes.map((node) => node.id)).toEqual([
      "i_tom",
      "i_rex",
      "i_felix",
      "i_pips",
    ]);
    expect(only.edges.map((edge) => edge.id)).toEqual([
      "a_tom_owns_rex",
      "a_tom_owns_felix",
      "inferred:i_rex|p_is_owned_by|i_tom",
    ]);
    expect(
      only.edges.some((edge) => edge.kind === "inferred-type"),
    ).toBe(false);
    expect(
      only.edges.some((edge) => edge.kind === "inferred-subclass"),
    ).toBe(false);
    expect(
      only.edges.some((edge) => edge.kind === "inferred-assertion"),
    ).toBe(true);

    const rex = only.nodes.find((node) => node.id === "i_rex");
    expect(rex?.badges).toEqual(["contradiction", "constraint"]);
    const tom = only.nodes.find((node) => node.id === "i_tom");
    expect(tom?.badges).toEqual(["contradiction"]);
    const felix = only.nodes.find((node) => node.id === "i_felix");
    expect(felix?.badges).toBeUndefined();

    const none = project(pets, {
      layers: NONE,
      reasoner,
      inferencesVisible: true,
    });
    expect(none).toEqual({ nodes: [], edges: [] });
  });

  it("shows no inferred edges or badges when inferences are off or reasoner is absent", () => {
    const reasoner = fakeReasoner();
    const disabled = project(pets, {
      layers: BOTH,
      reasoner,
      inferencesVisible: false,
    });
    expect(disabled.edges).toHaveLength(11);
    expect(
      disabled.nodes.every((node) => node.badges === undefined),
    ).toBe(true);

    const noReasoner = project(pets, {
      layers: BOTH,
      inferencesVisible: true,
    });
    expect(noReasoner.edges).toHaveLength(11);
    expect(
      noReasoner.nodes.every((node) => node.badges === undefined),
    ).toBe(true);
  });

  it("marks only inferred edges whose facts take part in a contradiction", () => {
    const doc = validateDocument(example);
    const result = reason(doc);
    const issueKeys = factsInIssue(result);
    const on = project(doc, {
      layers: BOTH,
      reasoner: result,
      inferencesVisible: true,
    });

    const inferred = on.edges.filter((edge) => edge.kind.startsWith("inferred"));
    expect(inferred).toHaveLength(3);
    for (const edge of inferred) {
      expect(edge.hasIssue === true).toBe(issueKeys.has(edge.factKey!));
    }
    expect(inferred.filter((edge) => edge.hasIssue === true)).toHaveLength(2);

    const clean = inferred.find((edge) => edge.hasIssue !== true);
    expect(clean).toBeDefined();
    expect(
      Object.prototype.hasOwnProperty.call(clean, "hasIssue"),
    ).toBe(false);
    expect(
      on.edges
        .filter((edge) => !edge.kind.startsWith("inferred"))
        .every((edge) => edge.hasIssue === undefined),
    ).toBe(true);

    const off = project(doc, {
      layers: BOTH,
      reasoner: result,
      inferencesVisible: false,
    });
    expect(off.edges.every((edge) => edge.hasIssue === undefined)).toBe(true);

    const noReasoner = project(doc, {
      layers: BOTH,
      inferencesVisible: true,
    });
    expect(noReasoner.edges.every((edge) => edge.hasIssue === undefined)).toBe(true);
  });
});
