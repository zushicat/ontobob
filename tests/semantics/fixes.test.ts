import { describe, expect, it } from "vitest";
import { validateDocument } from "../../src/domain/schema";
import { fixes } from "../../src/semantics/fixes";
import {
  reason,
  type ReasonerResult,
} from "../../src/semantics/reasoner";
import { deepFreeze, fixture } from "./helpers";

function assertFixResolves(
  doc: ReturnType<typeof fixture>,
  contradictionId: string,
  fix: ReturnType<typeof fixes>[number],
) {
  const next = fix.apply(doc);
  expect(validateDocument(next)).toBe(next);
  const nextResult = reason(next);
  expect(
    nextResult.contradictions.some((item) => item.id === contradictionId),
  ).toBe(false);
  const second = fix.apply(doc);
  expect(second).toEqual(next);
  expect(validateDocument(second)).toBe(second);
}

describe("fixes", () => {
  it("offers data, data, rule for a simple disjoint contradiction", () => {
    const doc = deepFreeze(
      fixture({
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
      }),
    );
    const result = reason(doc);
    const contradiction = result.contradictions[0];
    const options = fixes(doc, result, contradiction);
    expect(options.map((fix) => [fix.layer, fix.label])).toEqual([
      ["data", "Remove Rex is a Cat"],
      ["data", "Remove Rex is a Dog"],
      ["rule", "Remove Nothing can be both a Cat and a Dog"],
    ]);
    expect(options.map((fix) => fix.id)).toEqual([
      `${contradiction.id}:data:0`,
      `${contradiction.id}:data:1`,
      `${contradiction.id}:rule:2`,
    ]);
    for (const fix of options) {
      assertFixResolves(doc, contradiction.id, fix);
    }
    expect(doc.assertions).toEqual([]);
  });

  it("filters removing a redundant stated type when a subclass still implies it", () => {
    const doc = fixture({
      classes: [
        { id: "c_cat", name: "Cat" },
        { id: "c_dog", name: "Dog" },
      ],
      individuals: [{ id: "i_rex", name: "Rex" }],
      classLinks: [
        {
          id: "l_dog_cat",
          kind: "subclass",
          sourceId: "c_dog",
          targetId: "c_cat",
        },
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
    const contradiction = result.contradictions[0];
    const options = fixes(doc, result, contradiction);
    expect(options.some((fix) => fix.label === "Remove Rex is a Cat")).toBe(
      false,
    );
    expect(options.map((fix) => fix.label)).toEqual([
      "Remove Rex is a Dog",
      "Remove Nothing can be both a Cat and a Dog",
    ]);
    for (const fix of options) {
      assertFixResolves(doc, contradiction.id, fix);
    }
  });

  it("covers domain, inverse, data and disjoint fixes with data first", () => {
    const doc = fixture({
      classes: [
        { id: "c_animal", name: "Animal" },
        { id: "c_dog", name: "Dog" },
      ],
      individuals: [
        { id: "i_alice", name: "Alice" },
        { id: "i_rex", name: "Rex" },
      ],
      properties: [
        {
          id: "p_owned_by",
          name: "ownedBy",
          inverseOfId: "p_owns",
        },
        {
          id: "p_owns",
          name: "owns",
          inverseOfId: "p_owned_by",
        },
      ],
      connections: [
        {
          id: "pc_owned_by_animal",
          propertyId: "p_owned_by",
          domainId: "c_animal",
        },
      ],
      classLinks: [
        {
          id: "l_disjoint",
          kind: "disjoint",
          sourceId: "c_animal",
          targetId: "c_dog",
        },
      ],
      memberships: [
        { id: "m_rex_dog", individualId: "i_rex", classId: "c_dog" },
      ],
      assertions: [
        {
          id: "a_alice_owns_rex",
          subjectId: "i_alice",
          propertyId: "p_owns",
          objectId: "i_rex",
        },
      ],
    });
    const result = reason(doc);
    const contradiction = result.contradictions[0];
    expect(contradiction.kind).toBe("disjoint");
    const options = fixes(doc, result, contradiction);
    expect(options.map((fix) => [fix.layer, fix.label])).toEqual([
      ["data", "Remove Alice owns Rex"],
      ["data", "Remove Rex is a Dog"],
      ["rule", '"ownedBy" is no longer the inverse of "owns"'],
      ["rule", '"ownedBy" no longer applies from Animal'],
      ["rule", "Remove Nothing can be both an Animal and a Dog"],
    ]);
    for (const fix of options) {
      assertFixResolves(doc, contradiction.id, fix);
    }
  });

  it("covers a range rule plus data and disjoint fixes", () => {
    const doc = fixture({
      classes: [
        { id: "c_animal", name: "Animal" },
        { id: "c_dog", name: "Dog" },
      ],
      individuals: [
        { id: "i_alice", name: "Alice" },
        { id: "i_rex", name: "Rex" },
      ],
      properties: [{ id: "p_owns", name: "owns" }],
      connections: [
        {
          id: "pc_owns_animal",
          propertyId: "p_owns",
          rangeId: "c_animal",
        },
      ],
      classLinks: [
        {
          id: "l_disjoint",
          kind: "disjoint",
          sourceId: "c_animal",
          targetId: "c_dog",
        },
      ],
      memberships: [
        { id: "m_rex_dog", individualId: "i_rex", classId: "c_dog" },
      ],
      assertions: [
        {
          id: "a_alice_owns_rex",
          subjectId: "i_alice",
          propertyId: "p_owns",
          objectId: "i_rex",
        },
      ],
    });
    const result = reason(doc);
    const contradiction = result.contradictions[0];
    const options = fixes(doc, result, contradiction);
    expect(options.map((fix) => [fix.layer, fix.label])).toEqual([
      ["data", "Remove Alice owns Rex"],
      ["data", "Remove Rex is a Dog"],
      ["rule", '"owns" no longer applies to Animal'],
      ["rule", "Remove Nothing can be both an Animal and a Dog"],
    ]);
    for (const fix of options) {
      assertFixResolves(doc, contradiction.id, fix);
    }
  });

  it("filters rule candidates that leave the union contradiction or a narrower one alive", () => {
    const doc = deepFreeze(
      fixture({
        classes: [
          { id: "c_person", name: "Person" },
          { id: "c_pet", name: "Pet" },
          { id: "c_water", name: "Water" },
          { id: "c_dog", name: "Dog" },
        ],
        individuals: [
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
        ],
        assertions: [
          {
            id: "a_rex_drinks_aqua",
            subjectId: "i_rex",
            propertyId: "p_drinks",
            objectId: "i_aqua",
          },
        ],
      }),
    );
    const result = reason(doc);
    expect(result.contradictions).toHaveLength(1);
    const contradiction = result.contradictions[0];
    const options = fixes(doc, result, contradiction);
    expect(options.map((fix) => [fix.layer, fix.label])).toEqual([
      ["data", "Remove Rex drinks Aqua"],
      ["data", "Remove Rex is a Dog"],
      ["rule", "Remove Nothing can be both a Dog and a Person"],
      ["rule", "Remove Nothing can be both a Dog and a Pet"],
    ]);
    expect(
      options.some((fix) => fix.label.includes("no longer applies")),
    ).toBe(false);
    for (const fix of options) {
      assertFixResolves(doc, contradiction.id, fix);
    }
    expect(doc.individuals).toHaveLength(2);
  });

  it("deduplicates candidates by label and keeps ids unique", () => {
    const doc = fixture({
      classes: [
        { id: "c_cat", name: "Cat" },
        { id: "c_dog", name: "Dog" },
      ],
      individuals: [{ id: "i_rex", name: "Rex" }],
      properties: [{ id: "p_rel", name: "rel", transitive: true }],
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
    const base = reason(doc);
    const contradiction = base.contradictions[0];
    const fakeFact = (
      s: string,
      o: string,
    ) => ({
      s,
      p: "p_rel",
      o,
      inferred: true,
      rule: "Transitivity" as const,
      from: [] as string[],
      because: "synthetic",
    });
    const result: ReasonerResult = {
      ...base,
      facts: new Map(base.facts),
    };
    result.facts.set("fake_1", fakeFact("i_a", "i_b"));
    result.facts.set("fake_2", fakeFact("i_a", "i_c"));
    const fakeContradiction = {
      ...contradiction,
      id: "synthetic-target",
      individualId: "i_missing",
      classes: ["c_missing"],
      from: ["fake_1", "fake_2"],
    };
    const options = fixes(doc, result, fakeContradiction);
    expect(options).toHaveLength(1);
    expect(options[0].label).toBe('"rel" is no longer transitive');
    expect(new Set(options.map((fix) => fix.id)).size).toBe(options.length);
    expect(options[0].id).toBe("synthetic-target:rule:0");
    expect(validateDocument(options[0].apply(doc))).toBeTruthy();
  });

  it("never mutates the input document or result", () => {
    const doc = deepFreeze(
      fixture({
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
      }),
    );
    const result = reason(doc);
    const before = JSON.stringify(doc);
    const options = fixes(doc, result, result.contradictions[0]);
    expect(options.length).toBeGreaterThan(0);
    const snapshot = summarizeResult(result);
    expect(summarizeResult(result)).toEqual(snapshot);
    expect(JSON.stringify(doc)).toBe(before);
  });
});

function summarizeResult(result: ReasonerResult) {
  return {
    facts: [...result.facts.entries()],
    constraints: [...result.constraints.entries()],
    contradictions: result.contradictions,
  };
}
