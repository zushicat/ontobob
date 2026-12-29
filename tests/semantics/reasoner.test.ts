import { describe, expect, it } from "vitest";
import example from "../../src/samples/example.json";
import { validateDocument } from "../../src/domain/schema";
import {
  constraintNarrows,
  explain,
  factKey,
  factsInIssue,
  reason,
} from "../../src/semantics/reasoner";
import { makePetsDoc } from "../domain/builders";
import { deepFreeze, fixture, summarize } from "./helpers";

const inferredByKey = (
  result: ReturnType<typeof reason>,
): Map<string, string> =>
  new Map(
    [...result.facts.entries()]
      .filter(([, fact]) => fact.inferred)
      .map(([key, fact]) => [key, fact.rule ?? "unknown"]),
  );

describe("v0.3 parity", () => {
  it("derives exactly the five Pets facts", () => {
    const pets = makePetsDoc();
    const result = reason(pets);
    expect(result.contradictions).toEqual([]);
    expect(result.constraints.size).toBe(0);
    const inferred = inferredByKey(result);
    expect(inferred).toEqual(
      new Map([
        [factKey("i_rex", "type", "c_pet"), "Inheritance"],
        [factKey("i_felix", "type", "c_pet"), "Inheritance"],
        [factKey("i_pips", "type", "c_pet"), "Inheritance"],
        [factKey("i_rex", "p_is_owned_by", "i_tom"), "Inverse"],
        [factKey("i_felix", "p_is_owned_by", "i_tom"), "Inverse"],
      ]),
    );
    expect([...result.facts.values()].filter((f) => f.inferred)).toHaveLength(
      5,
    );
    const stated = [...result.facts.values()].filter((f) => !f.inferred);
    expect(stated).toHaveLength(9);
    expect(stated.every((f) => f.rule === undefined)).toBe(true);
    expect(
      result.facts.get(factKey("i_tom", "type", "c_person"))?.inferred,
    ).toBe(false);
  });

  it("derives the Data pipeline transitive chain and inheritance", () => {
    const doc = fixture({
      classes: [
        { id: "c_asset", name: "Asset" },
        { id: "c_table", name: "Table" },
        { id: "c_dashboard", name: "Dashboard" },
      ],
      individuals: [
        { id: "i_raw", name: "raw_orders" },
        { id: "i_stg", name: "stg_orders" },
        { id: "i_fct", name: "fct_revenue" },
        { id: "i_exec", name: "exec_dashboard" },
      ],
      properties: [
        { id: "p_depends", name: "dependsOn", transitive: true },
      ],
      classLinks: [
        {
          id: "l_table_asset",
          kind: "subclass",
          sourceId: "c_table",
          targetId: "c_asset",
        },
        {
          id: "l_dash_asset",
          kind: "subclass",
          sourceId: "c_dashboard",
          targetId: "c_asset",
        },
        {
          id: "l_disjoint",
          kind: "disjoint",
          sourceId: "c_table",
          targetId: "c_dashboard",
        },
      ],
      memberships: [
        { id: "m_raw", individualId: "i_raw", classId: "c_table" },
        { id: "m_exec", individualId: "i_exec", classId: "c_dashboard" },
      ],
      assertions: [
        {
          id: "a1",
          subjectId: "i_stg",
          propertyId: "p_depends",
          objectId: "i_raw",
        },
        {
          id: "a2",
          subjectId: "i_fct",
          propertyId: "p_depends",
          objectId: "i_stg",
        },
        {
          id: "a3",
          subjectId: "i_exec",
          propertyId: "p_depends",
          objectId: "i_fct",
        },
      ],
    });
    const result = reason(doc);
    expect(result.contradictions).toEqual([]);
    expect(result.constraints.size).toBe(0);
    expect(inferredByKey(result)).toEqual(
      new Map([
        [
          factKey("i_fct", "p_depends", "i_raw"),
          "Transitivity",
        ],
        [
          factKey("i_exec", "p_depends", "i_stg"),
          "Transitivity",
        ],
        [
          factKey("i_exec", "p_depends", "i_raw"),
          "Transitivity",
        ],
        [factKey("i_raw", "type", "c_asset"), "Inheritance"],
        [factKey("i_exec", "type", "c_asset"), "Inheritance"],
      ]),
    );
  });
});

describe("domain, range and constraints", () => {
  it("applies a domain-only property and still chains transitive facts", () => {
    const doc = fixture({
      classes: [
        { id: "c_service", name: "Service" },
        { id: "c_other", name: "Other" },
      ],
      individuals: [
        { id: "i_a", name: "a" },
        { id: "i_b", name: "b" },
        { id: "i_c", name: "c" },
      ],
      properties: [
        { id: "p_dep", name: "dependsOn", transitive: true },
      ],
      connections: [
        { id: "pc_dep", propertyId: "p_dep", domainId: "c_service" },
      ],
      assertions: [
        {
          id: "a1",
          subjectId: "i_a",
          propertyId: "p_dep",
          objectId: "i_b",
        },
        {
          id: "a2",
          subjectId: "i_b",
          propertyId: "p_dep",
          objectId: "i_c",
        },
      ],
    });
    const result = reason(doc);
    expect(inferredByKey(result)).toEqual(
      new Map([
        [factKey("i_a", "type", "c_service"), "Domain"],
        [factKey("i_b", "type", "c_service"), "Domain"],
        [factKey("i_a", "p_dep", "i_c"), "Transitivity"],
      ]),
    );
    expect(result.facts.has(factKey("i_c", "type", "c_service"))).toBe(false);
    expect(result.facts.has(factKey("i_c", "type", "c_other"))).toBe(false);
    expect(result.constraints.size).toBe(0);
    expect(result.contradictions).toEqual([]);
  });

  it("handles a union domain with a narrowing constraint and no contradiction", () => {
    const doc = fixture({
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_pet", name: "Pet" },
        { id: "c_water", name: "Water" },
      ],
      individuals: [
        { id: "i_tom", name: "Tom" },
        { id: "i_aqua", name: "Aqua" },
      ],
      properties: [{ id: "p_drinks", name: "drinks" }],
      connections: [
        {
          id: "pc_person_water",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_water",
        },
        {
          id: "pc_pet_water",
          propertyId: "p_drinks",
          domainId: "c_pet",
          rangeId: "c_water",
        },
      ],
      assertions: [
        {
          id: "a_tom_drinks_aqua",
          subjectId: "i_tom",
          propertyId: "p_drinks",
          objectId: "i_aqua",
        },
      ],
    });
    const result = reason(doc);
    expect(
      inferredByKey(result),
    ).toEqual(new Map([[factKey("i_aqua", "type", "c_water"), "Range"]]));
    const key = "constraint:i_tom:p_drinks:domain:c_person,c_pet";
    const constraint = result.constraints.get(key);
    expect(constraint).toMatchObject({
      key,
      individualId: "i_tom",
      propertyId: "p_drinks",
      side: "domain",
      candidates: ["c_person", "c_pet"],
      from: "i_tom|p_drinks|i_aqua",
    });
    expect(constraint?.because).toContain(
      'The domain of "drinks" is a Person or a Pet',
    );
    expect(constraintNarrows(result, constraint!)).toBe(true);
    expect(result.contradictions).toEqual([]);

    const typedDoc = fixture({
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_pet", name: "Pet" },
        { id: "c_water", name: "Water" },
      ],
      individuals: [
        { id: "i_tom", name: "Tom" },
        { id: "i_aqua", name: "Aqua" },
      ],
      properties: [{ id: "p_drinks", name: "drinks" }],
      connections: [
        {
          id: "pc_person_water",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_water",
        },
        {
          id: "pc_pet_water",
          propertyId: "p_drinks",
          domainId: "c_pet",
          rangeId: "c_water",
        },
      ],
      memberships: [
        { id: "m_tom_person", individualId: "i_tom", classId: "c_person" },
      ],
      assertions: [
        {
          id: "a_tom_drinks_aqua",
          subjectId: "i_tom",
          propertyId: "p_drinks",
          objectId: "i_aqua",
        },
      ],
    });
    const typed = reason(typedDoc);
    const typedConstraint = typed.constraints.get(key);
    expect(typedConstraint).toBeDefined();
    expect(constraintNarrows(typed, typedConstraint!)).toBe(false);
    expect(typed.contradictions).toEqual([]);
  });

  it("turns a ruled-out union domain into one constraint contradiction", () => {
    const doc = fixture({
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_pet", name: "Pet" },
        { id: "c_water", name: "Water" },
        { id: "c_dog", name: "Dog" },
      ],
      individuals: [
        { id: "i_tom", name: "Tom" },
        { id: "i_aqua", name: "Aqua" },
        { id: "i_rex", name: "Rex" },
      ],
      properties: [{ id: "p_drinks", name: "drinks" }],
      connections: [
        {
          id: "pc_person_water",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_water",
        },
        {
          id: "pc_pet_water",
          propertyId: "p_drinks",
          domainId: "c_pet",
          rangeId: "c_water",
        },
      ],
      classLinks: [
        {
          id: "l_dog_person",
          kind: "disjoint",
          sourceId: "c_dog",
          targetId: "c_person",
        },
        {
          id: "l_dog_pet",
          kind: "disjoint",
          sourceId: "c_dog",
          targetId: "c_pet",
        },
      ],
      memberships: [
        { id: "m_rex_dog", individualId: "i_rex", classId: "c_dog" },
        {
          id: "m_tom_person",
          individualId: "i_tom",
          classId: "c_person",
        },
      ],
      assertions: [
        {
          id: "a_tom_drinks_aqua",
          subjectId: "i_tom",
          propertyId: "p_drinks",
          objectId: "i_aqua",
        },
        {
          id: "a_rex_drinks_aqua",
          subjectId: "i_rex",
          propertyId: "p_drinks",
          objectId: "i_aqua",
        },
      ],
    });
    const result = reason(doc);
    expect(result.contradictions).toHaveLength(1);
    const contradiction = result.contradictions[0];
    expect(contradiction).toMatchObject({
      id: "constraint:i_rex:c_person|c_pet",
      kind: "constraint",
      individualId: "i_rex",
      classes: ["c_person", "c_pet"],
      constraintKey:
        "constraint:i_rex:p_drinks:domain:c_person,c_pet",
    });
    expect(contradiction.from).toEqual(
      expect.arrayContaining([
        "i_rex|p_drinks|i_aqua",
        "i_rex|type|c_dog",
        "c_dog|disjointWith|c_person",
        "c_dog|disjointWith|c_pet",
      ]),
    );
    expect(result.facts.has(factKey("i_rex", "type", "c_person"))).toBe(
      false,
    );
    expect(result.facts.has(factKey("i_rex", "type", "c_pet"))).toBe(
      false,
    );
    expect(contradiction.because).toBe(
      'Rex must be a Person or a Pet (the domain of "drinks"), but every option conflicts with Rex\'s known types through disjoint classes.',
    );
  });

  it("handles a range union: open-world until every candidate is ruled out", () => {
    const base = {
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_water", name: "Water" },
        { id: "c_milk", name: "Milk" },
        { id: "c_juice", name: "Juice" },
      ],
      individuals: [
        { id: "i_tom", name: "Tom" },
        { id: "i_aqua", name: "Aqua" },
      ],
      properties: [{ id: "p_drinks", name: "drinks" }],
      connections: [
        {
          id: "pc_water",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_water",
        },
        {
          id: "pc_milk",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_milk",
        },
      ],
      memberships: [
        { id: "m_aqua_juice", individualId: "i_aqua", classId: "c_juice" },
        { id: "m_tom_person", individualId: "i_tom", classId: "c_person" },
      ],
      assertions: [
        {
          id: "a_tom_drinks_aqua",
          subjectId: "i_tom",
          propertyId: "p_drinks",
          objectId: "i_aqua",
        },
      ],
    };

    const oneRuleOut = reason(
      fixture({
        ...base,
        classLinks: [
          {
            id: "l_juice_water",
            kind: "disjoint",
            sourceId: "c_juice",
            targetId: "c_water",
          },
        ],
      }),
    );
    const constraintKey =
      "constraint:i_aqua:p_drinks:range:c_water,c_milk";
    expect(oneRuleOut.constraints.has(constraintKey)).toBe(true);
    expect(oneRuleOut.contradictions).toEqual([]);
    expect(
      constraintNarrows(
        oneRuleOut,
        oneRuleOut.constraints.get(constraintKey)!,
      ),
    ).toBe(true);

    const allRuledOut = reason(
      fixture({
        ...base,
        classLinks: [
          {
            id: "l_juice_water",
            kind: "disjoint",
            sourceId: "c_juice",
            targetId: "c_water",
          },
          {
            id: "l_juice_milk",
            kind: "disjoint",
            sourceId: "c_juice",
            targetId: "c_milk",
          },
        ],
      }),
    );
    expect(allRuledOut.contradictions).toHaveLength(1);
    expect(allRuledOut.contradictions[0]).toMatchObject({
      id: "constraint:i_aqua:c_milk|c_water",
      kind: "constraint",
      individualId: "i_aqua",
      classes: ["c_water", "c_milk"],
      constraintKey,
    });
    expect(allRuledOut.facts.has(factKey("i_aqua", "type", "c_water"))).toBe(
      false,
    );
    expect(allRuledOut.facts.has(factKey("i_aqua", "type", "c_milk"))).toBe(
      false,
    );
  });
});

describe("inferred facts feed rules and cycles", () => {
  it("lets an inferred inverse fact trigger a domain constraint", () => {
    const doc = fixture({
      classes: [
        { id: "c_animal", name: "Animal" },
        { id: "c_person", name: "Person" },
      ],
      individuals: [
        { id: "i_alice", name: "Alice" },
        { id: "i_bob", name: "Bob" },
      ],
      properties: [
        { id: "p_rel", name: "rel", inverseOfId: "p_inv" },
        { id: "p_inv", name: "inv", inverseOfId: "p_rel" },
      ],
      connections: [
        { id: "pc_inv_animal", propertyId: "p_inv", domainId: "c_animal" },
        { id: "pc_inv_person", propertyId: "p_inv", domainId: "c_person" },
      ],
      assertions: [
        {
          id: "a_rel",
          subjectId: "i_alice",
          propertyId: "p_rel",
          objectId: "i_bob",
        },
      ],
    });
    const result = reason(doc);
    expect(
      inferredByKey(result).get(factKey("i_bob", "p_inv", "i_alice")),
    ).toBe("Inverse");
    const constraint = result.constraints.get(
      "constraint:i_bob:p_inv:domain:c_animal,c_person",
    );
    expect(constraint).toBeDefined();
    expect(constraint?.from).toBe(factKey("i_bob", "p_inv", "i_alice"));
    expect(constraintNarrows(result, constraint!)).toBe(true);
    expect(result.contradictions).toEqual([]);
  });

  it("chains transitive facts through inferred relations and terminates", () => {
    const chain = fixture({
      classes: [{ id: "c_thing", name: "Thing" }],
      individuals: [
        { id: "i_a", name: "a" },
        { id: "i_b", name: "b" },
        { id: "i_c", name: "c" },
        { id: "i_d", name: "d" },
      ],
      properties: [{ id: "p_step", name: "step", transitive: true }],
      assertions: [
        { id: "a1", subjectId: "i_a", propertyId: "p_step", objectId: "i_b" },
        { id: "a2", subjectId: "i_b", propertyId: "p_step", objectId: "i_c" },
        { id: "a3", subjectId: "i_c", propertyId: "p_step", objectId: "i_d" },
      ],
    });
    const result = reason(chain);
    expect(inferredByKey(result)).toEqual(
      new Map([
        [factKey("i_a", "p_step", "i_c"), "Transitivity"],
        [factKey("i_b", "p_step", "i_d"), "Transitivity"],
        [factKey("i_a", "p_step", "i_d"), "Transitivity"],
      ]),
    );

    const cycle = fixture({
      classes: [{ id: "c_thing", name: "Thing" }],
      individuals: [
        { id: "i_a", name: "a" },
        { id: "i_b", name: "b" },
        { id: "i_c", name: "c" },
      ],
      properties: [{ id: "p_step", name: "step", transitive: true }],
      assertions: [
        { id: "a1", subjectId: "i_a", propertyId: "p_step", objectId: "i_b" },
        { id: "a2", subjectId: "i_b", propertyId: "p_step", objectId: "i_c" },
        { id: "a3", subjectId: "i_c", propertyId: "p_step", objectId: "i_a" },
      ],
    });
    const cyclical = reason(cycle);
    expect(cyclical.facts.has(factKey("i_a", "p_step", "i_a"))).toBe(false);
    expect(cyclical.facts.has(factKey("i_b", "p_step", "i_b"))).toBe(false);
    expect([...cyclical.facts.values()].filter((f) => f.inferred)).toHaveLength(
      3,
    );
  });
});

describe("disjoint contradictions", () => {
  it("reports a stated disjoint contradiction once with v0.3 copy", () => {
    const doc = fixture({
      classes: [
        { id: "c_cat", name: "Cat" },
        { id: "c_dog", name: "Dog" },
      ],
      individuals: [{ id: "i_rex", name: "Rex" }],
      classLinks: [
        {
          id: "l_disjoint",
          kind: "disjoint",
          sourceId: "c_dog",
          targetId: "c_cat",
        },
      ],
      memberships: [
        { id: "m_cat", individualId: "i_rex", classId: "c_cat" },
        { id: "m_dog", individualId: "i_rex", classId: "c_dog" },
      ],
    });
    const result = reason(doc);
    expect(result.contradictions).toHaveLength(1);
    expect(result.contradictions[0]).toEqual({
      id: "disjoint:i_rex:c_cat|c_dog",
      kind: "disjoint",
      individualId: "i_rex",
      classes: ["c_cat", "c_dog"],
      from: [
        factKey("i_rex", "type", "c_cat"),
        factKey("i_rex", "type", "c_dog"),
        factKey("c_cat", "disjointWith", "c_dog"),
      ],
      because:
        "Rex is a Cat and also a Dog, but nothing can be both. The ontology contradicts itself.",
    });
  });

  it("also triggers on inferred inherited types", () => {
    const doc = fixture({
      classes: [
        { id: "c_cat", name: "Cat" },
        { id: "c_dog", name: "Dog" },
        { id: "c_hound", name: "Hound" },
      ],
      individuals: [{ id: "i_rex", name: "Rex" }],
      classLinks: [
        {
          id: "l_hound_dog",
          kind: "subclass",
          sourceId: "c_hound",
          targetId: "c_dog",
        },
        {
          id: "l_hound_cat",
          kind: "subclass",
          sourceId: "c_hound",
          targetId: "c_cat",
        },
        {
          id: "l_dog_cat",
          kind: "disjoint",
          sourceId: "c_dog",
          targetId: "c_cat",
        },
      ],
      memberships: [
        { id: "m_rex_hound", individualId: "i_rex", classId: "c_hound" },
      ],
    });
    const result = reason(doc);
    expect(result.contradictions).toHaveLength(1);
    expect(result.contradictions[0].from).toEqual([
      factKey("i_rex", "type", "c_cat"),
      factKey("i_rex", "type", "c_dog"),
      factKey("c_cat", "disjointWith", "c_dog"),
    ]);
    expect(result.facts.get(factKey("i_rex", "type", "c_dog"))?.inferred).toBe(
      true,
    );
  });
});

describe("purity and explanation", () => {
  it("does not mutate a deep-frozen document and is deterministic", () => {
    const pets = deepFreeze(makePetsDoc());
    const snapshot = JSON.stringify(pets);
    const first = reason(pets);
    const second = reason(pets);
    expect(JSON.stringify(pets)).toBe(snapshot);
    expect(summarize(second)).toEqual(summarize(first));
  });

  it("explains facts in dependency order without duplicates", () => {
    const pets = reason(makePetsDoc());
    const key = factKey("i_pips", "type", "c_pet");
    const steps = explain(pets, [key]);
    expect(steps.map((step) => factKey(step.s, step.p, step.o))).toEqual([
      factKey("i_pips", "type", "c_cat"),
      factKey("c_cat", "subClassOf", "c_pet"),
      key,
    ]);
    expect(steps.map((step) => step.inferred)).toEqual([
      false,
      false,
      true,
    ]);
    expect(steps[2].because).toContain("Pips is a Cat");
    expect(steps[0].because).toBeUndefined();
    expect(explain(pets, [key, key])).toHaveLength(3);
    expect(explain(pets, [])).toEqual([]);
    expect(explain(pets, ["missing"])).toEqual([]);
  });

  it("explains a transitive chain in dependency order", () => {
    const doc = fixture({
      classes: [{ id: "c_thing", name: "Thing" }],
      individuals: [
        { id: "i_a", name: "a" },
        { id: "i_b", name: "b" },
        { id: "i_c", name: "c" },
        { id: "i_d", name: "d" },
      ],
      properties: [{ id: "p_step", name: "step", transitive: true }],
      assertions: [
        { id: "a1", subjectId: "i_a", propertyId: "p_step", objectId: "i_b" },
        { id: "a2", subjectId: "i_b", propertyId: "p_step", objectId: "i_c" },
        { id: "a3", subjectId: "i_c", propertyId: "p_step", objectId: "i_d" },
      ],
    });
    const result = reason(doc);
    const steps = explain(result, [factKey("i_a", "p_step", "i_d")]);
    expect(steps.map((step) => factKey(step.s, step.p, step.o))).toEqual([
      factKey("i_a", "p_step", "i_b"),
      factKey("i_b", "p_step", "i_c"),
      factKey("i_c", "p_step", "i_d"),
      factKey("i_b", "p_step", "i_d"),
      factKey("i_a", "p_step", "i_d"),
    ]);
  });
});

describe("factsInIssue (revision 2)", () => {
  it("returns exactly the inferred facts in the Example's contradiction explanations", () => {
    const doc = validateDocument(example);
    const result = reason(doc);
    const classId = (name: string) =>
      doc.classes.find((record) => record.name === name)!.id;
    const individualId = (name: string) =>
      doc.individuals.find((record) => record.name === name)!.id;

    expect(factsInIssue(result)).toEqual(
      new Set([
        factKey(individualId("Fluffy"), "type", classId("Pet")),
        factKey(individualId("Fluffy"), "type", classId("Person")),
      ]),
    );
    expect(
      factsInIssue(result).has(
        factKey(individualId("Rex"), "type", classId("Pet")),
      ),
    ).toBe(false);
  });

  it("is empty when there are no contradictions", () => {
    expect(reason(makePetsDoc()).contradictions).toEqual([]);
    expect(factsInIssue(reason(makePetsDoc())).size).toBe(0);
  });

  it("walks the explanation closure, not just the direct from keys", () => {
    const doc = fixture({
      classes: [
        { id: "c_cat", name: "Cat" },
        { id: "c_dog", name: "Dog" },
        { id: "c_hound", name: "Hound" },
        { id: "c_pet", name: "Pet" },
      ],
      individuals: [{ id: "i_rex", name: "Rex" }],
      classLinks: [
        {
          id: "l_hound_dog",
          kind: "subclass",
          sourceId: "c_hound",
          targetId: "c_dog",
        },
        {
          id: "l_dog_pet",
          kind: "subclass",
          sourceId: "c_dog",
          targetId: "c_pet",
        },
        {
          id: "l_pet_cat",
          kind: "disjoint",
          sourceId: "c_pet",
          targetId: "c_cat",
        },
      ],
      memberships: [
        { id: "m_rex_hound", individualId: "i_rex", classId: "c_hound" },
        { id: "m_rex_cat", individualId: "i_rex", classId: "c_cat" },
      ],
    });
    const result = reason(doc);
    expect(result.contradictions).toHaveLength(1);
    expect([...factsInIssue(result)].sort()).toEqual(
      [
        factKey("c_hound", "subClassOf", "c_pet"),
        factKey("i_rex", "type", "c_pet"),
      ].sort(),
    );
    expect(
      factsInIssue(result).has(factKey("i_rex", "type", "c_dog")),
    ).toBe(false);
  });

  it("does not flag inferred facts for a constraint contradiction with only stated inputs", () => {
    const doc = fixture({
      classes: [
        { id: "c_person", name: "Person" },
        { id: "c_pet", name: "Pet" },
        { id: "c_water", name: "Water" },
        { id: "c_dog", name: "Dog" },
      ],
      individuals: [
        { id: "i_tom", name: "Tom" },
        { id: "i_aqua", name: "Aqua" },
        { id: "i_rex", name: "Rex" },
      ],
      properties: [{ id: "p_drinks", name: "drinks" }],
      connections: [
        {
          id: "pc_person_water",
          propertyId: "p_drinks",
          domainId: "c_person",
          rangeId: "c_water",
        },
        {
          id: "pc_pet_water",
          propertyId: "p_drinks",
          domainId: "c_pet",
          rangeId: "c_water",
        },
      ],
      classLinks: [
        {
          id: "l_dog_person",
          kind: "disjoint",
          sourceId: "c_dog",
          targetId: "c_person",
        },
        {
          id: "l_dog_pet",
          kind: "disjoint",
          sourceId: "c_dog",
          targetId: "c_pet",
        },
      ],
      memberships: [
        { id: "m_rex_dog", individualId: "i_rex", classId: "c_dog" },
        {
          id: "m_tom_person",
          individualId: "i_tom",
          classId: "c_person",
        },
      ],
      assertions: [
        {
          id: "a_tom_drinks_aqua",
          subjectId: "i_tom",
          propertyId: "p_drinks",
          objectId: "i_aqua",
        },
        {
          id: "a_rex_drinks_aqua",
          subjectId: "i_rex",
          propertyId: "p_drinks",
          objectId: "i_aqua",
        },
      ],
    });
    const result = reason(doc);
    expect(result.contradictions).toHaveLength(1);
    const contradiction = result.contradictions[0];
    expect(
      explain(result, contradiction.from).every((step) => !step.inferred),
    ).toBe(true);
    expect(factsInIssue(result).size).toBe(0);
    expect(
      result.facts.get(factKey("i_aqua", "type", "c_water"))?.inferred,
    ).toBe(true);
  });
});
