import { describe, expect, it } from "vitest";
import {
  article,
  candidateList,
  describeFact,
  statedFacts,
  typeConstraintRuleLabel,
  typeConstraintSentence,
  withArticle,
} from "../../src/semantics/labels";
import type { TypeConstraint } from "../../src/semantics/reasoner";
import { fixture } from "./helpers";

const doc = fixture({
  classes: [
    { id: "c_person", name: "Person" },
    { id: "c_animal", name: "Animal" },
    { id: "c_water", name: "Water" },
    { id: "c_asset", name: "Data Asset" },
    { id: "c_table", name: "Raw Table" },
  ],
  individuals: [
    { id: "i_tom", name: "Tom" },
    { id: "i_rex", name: "Rex" },
  ],
  properties: [
    { id: "p_owns", name: "looks after" },
    { id: "p_drinks", name: "drinks" },
  ],
});

describe("article helpers", () => {
  it("uses an before vowels regardless of case", () => {
    expect(article("Animal")).toBe("an");
    expect(article("animal")).toBe("an");
    expect(article("Elephant")).toBe("an");
    expect(article("Orange")).toBe("an");
    expect(article("Umbrella")).toBe("an");
    expect(article("Person")).toBe("a");
    expect(article("Water")).toBe("a");
    expect(article("table")).toBe("a");
  });

  it("prefixes words with the article", () => {
    expect(withArticle("Animal")).toBe("an Animal");
    expect(withArticle("Person")).toBe("a Person");
  });
});

describe("describeFact", () => {
  it("describes type, subclass, disjoint and property facts with names", () => {
    expect(
      describeFact(doc, { s: "i_rex", p: "type", o: "c_animal" }),
    ).toBe("Rex is an Animal");
    expect(
      describeFact(doc, { s: "i_rex", p: "type", o: "c_person" }),
    ).toBe("Rex is a Person");
    expect(
      describeFact(doc, {
        s: "c_table",
        p: "subClassOf",
        o: "c_asset",
      }),
    ).toBe("Every Raw Table is a Data Asset");
    expect(
      describeFact(doc, {
        s: "c_animal",
        p: "disjointWith",
        o: "c_asset",
      }),
    ).toBe("Nothing can be both an Animal and a Data Asset");
    expect(
      describeFact(doc, {
        s: "i_tom",
        p: "p_owns",
        o: "i_rex",
      }),
    ).toBe("Tom looks after Rex");
  });

  it("falls back to raw IDs when records are missing", () => {
    expect(
      describeFact(doc, { s: "missing_s", p: "type", o: "missing_o" }),
    ).toBe("missing_s is a missing_o");
    expect(
      describeFact(doc, {
        s: "missing_s",
        p: "missing_p",
        o: "missing_o",
      }),
    ).toBe("missing_s missing_p missing_o");
  });
});

describe("candidateList and constraint copy", () => {
  it("formats one, two and three or more candidates in order", () => {
    expect(candidateList(doc, ["c_person"])).toBe("a Person");
    expect(candidateList(doc, ["c_person", "c_animal"])).toBe(
      "a Person or an Animal",
    );
    expect(
      candidateList(doc, ["c_person", "c_animal", "c_water"]),
    ).toBe("a Person, an Animal, or a Water");
  });

  it("builds constraint sentences and rule labels", () => {
    const constraint: TypeConstraint = {
      key: "constraint:i_tom:p_drinks:domain:c_person,c_animal",
      individualId: "i_tom",
      propertyId: "p_drinks",
      side: "domain",
      candidates: ["c_person", "c_animal"],
      from: "i_tom|p_drinks|i_rex",
      because: "because",
    };
    expect(typeConstraintSentence(doc, constraint)).toBe(
      "Tom must be a Person or an Animal",
    );
    expect(typeConstraintRuleLabel(doc, constraint)).toBe(
      'Domain of "drinks"',
    );
    expect(
      typeConstraintRuleLabel(doc, { ...constraint, side: "range" }),
    ).toBe('Range of "drinks"');
  });
});

describe("statedFacts", () => {
  it("lists assertions, memberships and class links as sentences with layers", () => {
    const doc = fixture({
      classes: [
        { id: "c_dog", name: "Dog" },
        { id: "c_pet", name: "Pet" },
      ],
      individuals: [
        { id: "i_tom", name: "Tom" },
        { id: "i_rex", name: "Rex" },
      ],
      properties: [{ id: "p_owns", name: "owns" }],
      classLinks: [
        {
          id: "cl_dog_pet",
          kind: "subclass",
          sourceId: "c_dog",
          targetId: "c_pet",
        },
      ],
      memberships: [
        { id: "m_rex_dog", individualId: "i_rex", classId: "c_dog" },
      ],
      assertions: [
        {
          id: "a_tom_owns_rex",
          subjectId: "i_tom",
          propertyId: "p_owns",
          objectId: "i_rex",
        },
      ],
    });

    expect(statedFacts(doc)).toEqual([
      {
        id: "a_tom_owns_rex",
        kind: "assertion",
        layers: ["individuals"],
        sentence: "Tom owns Rex",
      },
      {
        id: "m_rex_dog",
        kind: "membership",
        layers: ["classes", "individuals"],
        sentence: "Rex is a Dog",
      },
      {
        id: "cl_dog_pet",
        kind: "subclass",
        layers: ["classes"],
        sentence: "Every Dog is a Pet",
      },
    ]);
    expect(statedFacts(fixture({ classes: [] }))).toEqual([]);
  });
});
