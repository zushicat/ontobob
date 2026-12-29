import { describe, expect, it } from "vitest";
import {
  iriCollisions,
  pairingExtras,
  toTurtle,
} from "../../src/semantics/owl";
import { makePetsDoc } from "../domain/builders";
import { deepFreeze, fixture } from "./helpers";

const PREFIXES = [
  "@prefix ex:   <http://example.org/> .",
  "@prefix owl:  <http://www.w3.org/2002/07/owl#> .",
  "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
].join("\n");

describe("toTurtle snapshots", () => {
  it("serializes the minimal Drinks document exactly", () => {
    const doc = fixture({
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_pet", name: "Pet" },
        { id: "c_water", name: "Water" },
      ],
      properties: [{ id: "p_drinks", name: "drinks" }],
      connections: [
        {
          id: "pc_1",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_water",
        },
        {
          id: "pc_2",
          propertyId: "p_drinks",
          domainId: "c_pet",
          rangeId: "c_water",
        },
      ],
    });
    const expected = `${PREFIXES}

ex:Person a owl:Class .
ex:Pet a owl:Class .
ex:Water a owl:Class .

ex:drinks a owl:ObjectProperty ;
    rdfs:domain [ a owl:Class ; owl:unionOf ( ex:Person ex:Pet ) ] ;
    rdfs:range ex:Water .
`;
    expect(toTurtle(doc)).toBe(expected);
    expect(toTurtle(doc)).not.toContain("inferred");
    expect(toTurtle(doc)).not.toContain("Reasoner");
    expect(toTurtle(doc).endsWith("\n")).toBe(true);
    expect(toTurtle(doc).endsWith("\n\n")).toBe(false);
  });

  it("serializes the Pets fixture with links, inverses, types and facts", () => {
    const expected = `${PREFIXES}

ex:Dog a owl:Class ;
    rdfs:subClassOf ex:Pet .
ex:Person a owl:Class ;
    owl:disjointWith ex:Pet .
ex:Pet a owl:Class .
ex:Cat a owl:Class ;
    rdfs:subClassOf ex:Pet .

ex:owns a owl:ObjectProperty ;
    rdfs:domain ex:Person ;
    rdfs:range ex:Pet ;
    owl:inverseOf ex:isOwnedBy .
ex:isOwnedBy a owl:ObjectProperty ;
    rdfs:domain ex:Pet ;
    rdfs:range ex:Person .

ex:Tom a ex:Person ;
    ex:owns ex:Rex ;
    ex:owns ex:Felix .
ex:Rex a ex:Dog .
ex:Felix a ex:Cat .
ex:Pips a ex:Cat .
`;
    expect(toTurtle(makePetsDoc())).toBe(expected);
  });

  it("serializes the Data pipeline fixture with a transitive property", () => {
    const doc = fixture({
      classes: [
        { id: "c_1", name: "Asset" },
        { id: "c_2", name: "Table" },
        { id: "c_3", name: "Dashboard" },
      ],
      individuals: [
        { id: "i_raw", name: "raw_orders" },
        { id: "i_stg", name: "stg_orders" },
        { id: "i_fct", name: "fct_revenue" },
        { id: "i_exec", name: "exec_dashboard" },
      ],
      properties: [
        { id: "p_dep", name: "dependsOn", transitive: true },
      ],
      classLinks: [
        {
          id: "l_table",
          kind: "subclass",
          sourceId: "c_2",
          targetId: "c_1",
        },
        {
          id: "l_dash",
          kind: "subclass",
          sourceId: "c_3",
          targetId: "c_1",
        },
        {
          id: "l_disjoint",
          kind: "disjoint",
          sourceId: "c_2",
          targetId: "c_3",
        },
      ],
      memberships: [
        { id: "m_raw", individualId: "i_raw", classId: "c_2" },
        { id: "m_exec", individualId: "i_exec", classId: "c_3" },
      ],
      assertions: [
        {
          id: "a1",
          subjectId: "i_stg",
          propertyId: "p_dep",
          objectId: "i_raw",
        },
        {
          id: "a2",
          subjectId: "i_fct",
          propertyId: "p_dep",
          objectId: "i_stg",
        },
        {
          id: "a3",
          subjectId: "i_exec",
          propertyId: "p_dep",
          objectId: "i_fct",
        },
      ],
    });
    const expected = `${PREFIXES}

ex:Asset a owl:Class .
ex:Table a owl:Class ;
    rdfs:subClassOf ex:Asset ;
    owl:disjointWith ex:Dashboard .
ex:Dashboard a owl:Class ;
    rdfs:subClassOf ex:Asset .

ex:dependsOn a owl:ObjectProperty, owl:TransitiveProperty .

ex:raw_orders a ex:Table .
ex:stg_orders ex:dependsOn ex:raw_orders .
ex:fct_revenue ex:dependsOn ex:stg_orders .
ex:exec_dashboard a ex:Dashboard ;
    ex:dependsOn ex:fct_revenue .
`;
    expect(toTurtle(doc)).toBe(expected);
  });

  it("handles empty documents and single-section documents", () => {
    const empty = fixture({ classes: [] });
    expect(toTurtle(empty)).toBe(`${PREFIXES}\n`);
    const classesOnly = fixture({
      classes: [{ id: "c_a", name: "A" }],
    });
    expect(toTurtle(classesOnly)).toBe(
      `${PREFIXES}\n\nex:A a owl:Class .\n`,
    );
    const namedOnly = fixture({
      classes: [],
      individuals: [{ id: "i_x", name: "X" }],
    });
    expect(toTurtle(namedOnly)).toBe(
      `${PREFIXES}\n\nex:X a owl:NamedIndividual .\n`,
    );
  });
});

describe("property shapes", () => {
  const baseClasses = [
    { id: "c_1", name: "Person" },
    { id: "c_2", name: "Pet" },
    { id: "c_3", name: "Water" },
    { id: "c_4", name: "Milk" },
  ];

  it("serializes direct, union-domain, union-range and both-union shapes", () => {
    const doc = fixture({
      classes: baseClasses,
      properties: [
        { id: "p_direct", name: "direct" },
        { id: "p_dom", name: "domOnly" },
        { id: "p_rng", name: "rngOnly" },
        { id: "p_both", name: "both" },
        { id: "p_none", name: "none" },
      ],
      connections: [
        {
          id: "pc_direct",
          propertyId: "p_direct",
          domainId: "c_1",
          rangeId: "c_3",
        },
        { id: "pc_d1", propertyId: "p_dom", domainId: "c_1" },
        { id: "pc_d2", propertyId: "p_dom", domainId: "c_2" },
        { id: "pc_r1", propertyId: "p_rng", rangeId: "c_3" },
        { id: "pc_r2", propertyId: "p_rng", rangeId: "c_4" },
        {
          id: "pc_b1",
          propertyId: "p_both",
          domainId: "c_1",
          rangeId: "c_3",
        },
        {
          id: "pc_b2",
          propertyId: "p_both",
          domainId: "c_2",
          rangeId: "c_4",
        },
      ],
    });
    const turtle = toTurtle(doc);
    expect(turtle).toContain(
      `ex:direct a owl:ObjectProperty ;\n    rdfs:domain ex:Person ;\n    rdfs:range ex:Water .`,
    );
    expect(turtle).toContain(
      `ex:domOnly a owl:ObjectProperty ;\n    rdfs:domain [ a owl:Class ; owl:unionOf ( ex:Person ex:Pet ) ] .`,
    );
    expect(turtle).toContain(
      `ex:rngOnly a owl:ObjectProperty ;\n    rdfs:range [ a owl:Class ; owl:unionOf ( ex:Water ex:Milk ) ] .`,
    );
    expect(turtle).toContain(
      `ex:both a owl:ObjectProperty ;\n    rdfs:domain [ a owl:Class ; owl:unionOf ( ex:Person ex:Pet ) ] ;\n    rdfs:range [ a owl:Class ; owl:unionOf ( ex:Water ex:Milk ) ] .`,
    );
    expect(turtle).toContain(
      "ex:none a owl:ObjectProperty .",
    );
    expect(turtle).not.toContain("owl:unionOf ( ex:Person ex:Pet ) ] ;\n    rdfs:range ex:Water .\n\nex:domOnly");
  });

  it("emits inverse once on the earlier property", () => {
    const doc = fixture({
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_pet", name: "Pet" },
      ],
      properties: [
        { id: "p_a", name: "forward", inverseOfId: "p_b" },
        { id: "p_b", name: "backward", inverseOfId: "p_a" },
      ],
    });
    const turtle = toTurtle(doc);
    expect(turtle.match(/owl:inverseOf/g)).toHaveLength(1);
    expect(turtle).toContain(
      "ex:forward a owl:ObjectProperty ;\n    owl:inverseOf ex:backward .",
    );
    expect(turtle).toContain(
      "ex:backward a owl:ObjectProperty .",
    );
  });

  it("keeps subclass predicates before disjoint predicates in link order", () => {
    const doc = fixture({
      classes: [
        { id: "c_a", name: "A" },
        { id: "c_b", name: "B" },
        { id: "c_c", name: "C" },
        { id: "c_d", name: "D" },
        { id: "c_e", name: "E" },
      ],
      classLinks: [
        { id: "l_1", kind: "subclass", sourceId: "c_a", targetId: "c_b" },
        { id: "l_2", kind: "disjoint", sourceId: "c_a", targetId: "c_c" },
        { id: "l_3", kind: "subclass", sourceId: "c_a", targetId: "c_d" },
        { id: "l_4", kind: "disjoint", sourceId: "c_a", targetId: "c_e" },
      ],
    });
    expect(toTurtle(doc)).toContain(
      `ex:A a owl:Class ;
    rdfs:subClassOf ex:B ;
    rdfs:subClassOf ex:D ;
    owl:disjointWith ex:C ;
    owl:disjointWith ex:E .`,
    );
  });

  it("handles typed, untyped, multi-typed and asserted individuals", () => {
    const doc = fixture({
      classes: [
        { id: "c_cat", name: "Cat" },
        { id: "c_pet", name: "Pet" },
      ],
      individuals: [
        { id: "i_tom", name: "Tom" },
        { id: "i_aqua", name: "Aqua" },
        { id: "i_bob", name: "Bob" },
        { id: "i_both", name: "Both" },
      ],
      properties: [{ id: "p_drinks", name: "drinks" }],
      memberships: [
        { id: "m_both_cat", individualId: "i_both", classId: "c_cat" },
        { id: "m_both_pet", individualId: "i_both", classId: "c_pet" },
      ],
      assertions: [
        {
          id: "a_tom",
          subjectId: "i_tom",
          propertyId: "p_drinks",
          objectId: "i_aqua",
        },
        {
          id: "a_bob",
          subjectId: "i_bob",
          propertyId: "p_drinks",
          objectId: "i_tom",
        },
      ],
    });
    const turtle = toTurtle(doc);
    expect(turtle).toContain("ex:Tom ex:drinks ex:Aqua .");
    expect(turtle).toContain("ex:Aqua a owl:NamedIndividual .");
    expect(turtle).toContain("ex:Bob ex:drinks ex:Tom .");
    expect(turtle).toContain("ex:Both a ex:Cat, ex:Pet .");
    expect(turtle).not.toContain("ex:Tom a owl:NamedIndividual");
  });
});

describe("IRI collisions", () => {
  it("assigns suffixed local names and reports the collision group", () => {
    const doc = fixture({
      classes: [
        { id: "c_1", name: "Dog Cat" },
        { id: "c_2", name: "Dog_Cat" },
      ],
      individuals: [{ id: "i_1", name: "Dog-Cat" }],
    });
    expect(iriCollisions(doc)).toEqual([
      { localName: "Dog_Cat", names: ["Dog Cat", "Dog_Cat", "Dog-Cat"] },
    ]);
    const turtle = toTurtle(doc);
    expect(turtle).toContain("ex:Dog_Cat a owl:Class .");
    expect(turtle).toContain("ex:Dog_Cat_2 a owl:Class .");
    expect(turtle).toContain("ex:Dog_Cat_3 a owl:NamedIndividual .");
  });

  it("uses assigned names in links and property triples and falls back to _", () => {
    const doc = fixture({
      classes: [
        { id: "c_1", name: "Dog Cat" },
        { id: "c_2", name: "Dog_Cat" },
        { id: "c_3", name: "!!!" },
      ],
      classLinks: [
        { id: "l_1", kind: "subclass", sourceId: "c_1", targetId: "c_2" },
      ],
      properties: [{ id: "p_1", name: "Dog_Cat_" }],
      individuals: [{ id: "i_1", name: "Dog-Cat" }],
    });
    expect(iriCollisions(doc)).toEqual([
      {
        localName: "Dog_Cat",
        names: ["Dog Cat", "Dog_Cat", "Dog_Cat_", "Dog-Cat"],
      },
    ]);
    const turtle = toTurtle(doc);
    expect(turtle).toContain(
      "ex:Dog_Cat a owl:Class ;\n    rdfs:subClassOf ex:Dog_Cat_2 .",
    );
    expect(turtle).toContain("ex:Dog_Cat_3 a owl:ObjectProperty .");
    expect(turtle).toContain("ex:Dog_Cat_4 a owl:NamedIndividual .");
    expect(turtle).toContain("ex:_ a owl:Class .");
  });

  it("reports no collisions for distinct slugs and empty slug fallback", () => {
    const distinct = fixture({
      classes: [
        { id: "c_1", name: "Person" },
        { id: "c_2", name: "Pet" },
      ],
    });
    expect(iriCollisions(distinct)).toEqual([]);
    const punctuation = fixture({
      classes: [
        { id: "c_1", name: "!!!" },
        { id: "c_2", name: "???" },
      ],
    });
    expect(toTurtle(punctuation)).toContain("ex:_ a owl:Class .");
    expect(toTurtle(punctuation)).toContain("ex:__2 a owl:Class .");
    expect(iriCollisions(punctuation)).toEqual([
      { localName: "_", names: ["!!!", "???"] },
    ]);
  });
});

describe("pairingExtras", () => {
  it("returns no extras for rectangular Drinks connections", () => {
    const doc = fixture({
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_pet", name: "Pet" },
        { id: "c_water", name: "Water" },
      ],
      properties: [{ id: "p_drinks", name: "drinks" }],
      connections: [
        {
          id: "pc_1",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_water",
        },
        {
          id: "pc_2",
          propertyId: "p_drinks",
          domainId: "c_pet",
          rangeId: "c_water",
        },
      ],
    });
    expect(pairingExtras(doc)).toEqual([]);
  });

  it("lists missing pairs in property, domain and range order", () => {
    const doc = fixture({
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_pet", name: "Pet" },
        { id: "c_water", name: "Water" },
        { id: "c_milk", name: "Milk" },
      ],
      properties: [{ id: "p_drinks", name: "drinks" }],
      connections: [
        {
          id: "pc_1",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_water",
        },
        {
          id: "pc_2",
          propertyId: "p_drinks",
          domainId: "c_pet",
          rangeId: "c_milk",
        },
      ],
    });
    expect(pairingExtras(doc)).toEqual([
      { propertyId: "p_drinks", domainId: "c_person", rangeId: "c_milk" },
      { propertyId: "p_drinks", domainId: "c_pet", rangeId: "c_water" },
    ]);
  });

  it("includes pairs created by partial connections and ignores missing sides", () => {
    const doc = fixture({
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_pet", name: "Pet" },
        { id: "c_water", name: "Water" },
      ],
      properties: [
        { id: "p_drinks", name: "drinks" },
        { id: "p_no_range", name: "actsOn" },
      ],
      connections: [
        {
          id: "pc_1",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_water",
        },
        { id: "pc_2", propertyId: "p_drinks", domainId: "c_pet" },
        { id: "pc_3", propertyId: "p_no_range", domainId: "c_person" },
        { id: "pc_4", propertyId: "p_no_range", domainId: "c_pet" },
      ],
    });
    expect(pairingExtras(doc)).toEqual([
      { propertyId: "p_drinks", domainId: "c_pet", rangeId: "c_water" },
    ]);
  });

  it("returns all extras in property order for several properties", () => {
    const doc = fixture({
      classes: [
        { id: "c_a", name: "A" },
        { id: "c_b", name: "B" },
        { id: "c_x", name: "X" },
        { id: "c_y", name: "Y" },
      ],
      properties: [
        { id: "p_1", name: "one" },
        { id: "p_2", name: "two" },
      ],
      connections: [
        { id: "pc_1", propertyId: "p_1", domainId: "c_a", rangeId: "c_x" },
        { id: "pc_2", propertyId: "p_1", domainId: "c_b", rangeId: "c_y" },
        { id: "pc_3", propertyId: "p_2", domainId: "c_a", rangeId: "c_x" },
        { id: "pc_4", propertyId: "p_2", domainId: "c_a", rangeId: "c_y" },
        { id: "pc_5", propertyId: "p_2", domainId: "c_b", rangeId: "c_x" },
      ],
    });
    expect(pairingExtras(doc)).toEqual([
      { propertyId: "p_1", domainId: "c_a", rangeId: "c_y" },
      { propertyId: "p_1", domainId: "c_b", rangeId: "c_x" },
      { propertyId: "p_2", domainId: "c_b", rangeId: "c_y" },
    ]);
  });
});

describe("determinism and purity", () => {
  it("does not mutate a deep-frozen document and serializes deterministically", () => {
    const doc = deepFreeze(makePetsDoc());
    const snapshot = JSON.stringify(doc);
    const first = toTurtle(doc);
    const second = toTurtle(doc);
    expect(second).toBe(first);
    expect(iriCollisions(doc)).toEqual([]);
    expect(pairingExtras(doc)).toEqual([]);
    expect(JSON.stringify(doc)).toBe(snapshot);
  });
});
