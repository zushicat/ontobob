import { nameOf, propertyRecord } from "../domain/queries";
import type { ClassId, Document, LayerName } from "../domain/types";
import type { TypeConstraint } from "./reasoner";

export function article(word: string): "a" | "an" {
  return /^[AEIOU]/i.test(word) ? "an" : "a";
}

export function withArticle(word: string): string {
  return `${article(word)} ${word}`;
}

export function describeFact(
  doc: Document,
  fact: { s: string; p: string; o: string },
): string {
  const subject = nameOf(doc, fact.s) ?? fact.s;
  const object = nameOf(doc, fact.o) ?? fact.o;
  if (fact.p === "type") {
    return `${subject} is ${withArticle(object)}`;
  }
  if (fact.p === "subClassOf") {
    return `Every ${subject} is ${withArticle(object)}`;
  }
  if (fact.p === "disjointWith") {
    return `Nothing can be both ${withArticle(subject)} and ${withArticle(object)}`;
  }
  const predicate =
    propertyRecord(doc, fact.p)?.name ??
    nameOf(doc, fact.p) ??
    fact.p;
  return `${subject} ${predicate} ${object}`;
}

export function candidateList(
  doc: Document,
  candidates: ClassId[],
): string {
  const names = candidates.map((id) =>
    withArticle(nameOf(doc, id) ?? id),
  );
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} or ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, or ${names[names.length - 1]}`;
}

export function typeConstraintSentence(
  doc: Document,
  constraint: TypeConstraint,
): string {
  const individual =
    nameOf(doc, constraint.individualId) ?? constraint.individualId;
  return `${individual} must be ${candidateList(doc, constraint.candidates)}`;
}

export function typeConstraintRuleLabel(
  doc: Document,
  constraint: TypeConstraint,
): string {
  const property =
    propertyRecord(doc, constraint.propertyId)?.name ??
    nameOf(doc, constraint.propertyId) ??
    constraint.propertyId;
  return constraint.side === "domain"
    ? `Domain of "${property}"`
    : `Range of "${property}"`;
}

export type StatedFactEntry = {
  id: string;
  kind: "assertion" | "membership" | "subclass" | "disjoint";
  layers: LayerName[];
  sentence: string;
};

export function statedFacts(doc: Document): StatedFactEntry[] {
  const entries: StatedFactEntry[] = [];

  for (const assertion of doc.assertions) {
    entries.push({
      id: assertion.id,
      kind: "assertion",
      layers: ["individuals"],
      sentence: describeFact(doc, {
        s: assertion.subjectId,
        p: assertion.propertyId,
        o: assertion.objectId,
      }),
    });
  }

  for (const membership of doc.memberships) {
    entries.push({
      id: membership.id,
      kind: "membership",
      layers: ["classes", "individuals"],
      sentence: describeFact(doc, {
        s: membership.individualId,
        p: "type",
        o: membership.classId,
      }),
    });
  }

  for (const link of doc.classLinks) {
    entries.push({
      id: link.id,
      kind: link.kind,
      layers: ["classes"],
      sentence: describeFact(doc, {
        s: link.sourceId,
        p: link.kind === "subclass" ? "subClassOf" : "disjointWith",
        o: link.targetId,
      }),
    });
  }

  return entries;
}
