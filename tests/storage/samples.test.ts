import { describe, expect, it } from "vitest";
import { validateDocument } from "../../src/domain/schema";
import { countDocument } from "../../src/storage/codec";
import { reason } from "../../src/semantics/reasoner";
import example from "../../src/samples/example.json";

describe("v5 Example sample", () => {
  it("validates, round-trips and has stable counts", () => {
    expect(validateDocument(example)).toBe(example);
    expect(
      validateDocument(JSON.parse(JSON.stringify(example))),
    ).toEqual(example);
    expect(countDocument(example as never)).toEqual({
      classes: 6,
      individuals: 6,
      properties: 3,
      connections: 4,
      facts: 14,
    });
  });

  it("keeps the supplied records and positions", () => {
    expect(example.id).toBe("2a87bb9d-b8d6-4067-8979-3241360964af");
    expect(example.name).toBe("Example");
    expect(example.classes.map((record) => record.name)).toEqual([
      "Person",
      "Pet",
      "Dog",
      "Cat",
      "Water",
      "Car",
    ]);
    expect(example.individuals.map((record) => record.name)).toEqual([
      "Peter",
      "Tap Water",
      "Sparkly",
      "Rex",
      "Fluffy",
      "Hundu Deluxe",
    ]);
    expect(example.properties.map((record) => record.name)).toEqual([
      "owns",
      "drinks",
      "drives",
    ]);
    expect(example.propertyConnections).toHaveLength(4);
    expect(example.classLinks.map((link) => link.kind)).toEqual([
      "subclass",
      "subclass",
      "disjoint",
    ]);
    expect(example.memberships).toHaveLength(6);
    expect(example.assertions).toHaveLength(5);
    expect(example.positions).toHaveLength(12);

    const positions = new Map(
      example.positions.map((position) => [position.nodeId, position]),
    );
    expect(positions.get("e5446a3b-2498-439e-b951-95804bc41481")).toMatchObject({
      x: -121.93359375,
      y: 221.02734375,
    });
  });

  it("reasoner derives three facts and reports two contradictions", () => {
    const result = reason(example as never);
    const inferred = [...result.facts.values()].filter(
      (fact) => fact.inferred,
    );
    expect(
      inferred.map((fact) => [fact.s, fact.p, fact.o, fact.rule]),
    ).toEqual([
      [
        "7d6555f0-c18a-4936-b15d-45bd16ba0d94",
        "type",
        "34e35df8-2ba4-48f5-93cb-08e040e57ff1",
        "Inheritance",
      ],
      [
        "07b3b407-135c-4535-84dd-47e78b7a0810",
        "type",
        "34e35df8-2ba4-48f5-93cb-08e040e57ff1",
        "Inheritance",
      ],
      [
        "07b3b407-135c-4535-84dd-47e78b7a0810",
        "type",
        "e2dacd5d-c8d2-4906-865b-6534a24a639b",
        "Domain",
      ],
    ]);
    expect(result.facts.size).toBe(17);
    expect(result.constraints.size).toBe(2);
    expect(result.contradictions).toHaveLength(2);
  });
});
