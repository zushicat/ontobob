import type { ReasonerResult } from "../../src/semantics/reasoner";
import { validateDocument } from "../../src/domain/schema";
import type { Document } from "../../src/domain/types";
import { makeDoc } from "../domain/builders";

export type FixtureSpec = {
  classes: Array<{ id: string; name: string }>;
  individuals?: Array<{ id: string; name: string }>;
  properties?: Array<{
    id: string;
    name: string;
    transitive?: boolean;
    inverseOfId?: string;
  }>;
  connections?: Array<{
    id: string;
    propertyId: string;
    domainId?: string;
    rangeId?: string;
  }>;
  classLinks?: Array<{
    id: string;
    kind: "subclass" | "disjoint";
    sourceId: string;
    targetId: string;
  }>;
  memberships?: Array<{
    id: string;
    individualId: string;
    classId: string;
  }>;
  assertions?: Array<{
    id: string;
    subjectId: string;
    propertyId: string;
    objectId: string;
  }>;
};

export function fixture(spec: FixtureSpec): Document {
  const nodes = [...spec.classes, ...(spec.individuals ?? [])];
  const positions = nodes.map((record, index) => ({
    nodeId: record.id,
    x: (index % 4) * 320,
    y: Math.floor(index / 4) * 200,
  }));
  const classLinks = (spec.classLinks ?? []).map((link) => {
    if (
      link.kind === "disjoint" &&
      link.sourceId > link.targetId
    ) {
      return {
        ...link,
        sourceId: link.targetId,
        targetId: link.sourceId,
      };
    }
    return link;
  });
  return validateDocument(
    makeDoc({
      classes: spec.classes,
      individuals: spec.individuals ?? [],
      properties: spec.properties ?? [],
      propertyConnections: spec.connections ?? [],
      classLinks,
      memberships: spec.memberships ?? [],
      assertions: spec.assertions ?? [],
      positions,
    }),
  );
}

export function idByName(
  doc: Document,
  kind: "class" | "individual" | "property",
  name: string,
): string {
  const records =
    kind === "class"
      ? doc.classes
      : kind === "individual"
        ? doc.individuals
        : doc.properties;
  const record = records.find((candidate) => candidate.name === name);
  if (!record) throw new Error(`No ${kind} named ${name}`);
  return record.id;
}

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

export function summarize(result: ReasonerResult) {
  return {
    facts: [...result.facts.entries()].map(([key, fact]) => [
      key,
      {
        ...fact,
        ...(fact.from ? { from: [...fact.from] } : {}),
      },
    ]),
    constraints: [...result.constraints.entries()].map(([key, c]) => [
      key,
      { ...c, candidates: [...c.candidates] },
    ]),
    contradictions: result.contradictions.map((c) => ({
      ...c,
      classes: [...c.classes],
      from: [...c.from],
    })),
  };
}
