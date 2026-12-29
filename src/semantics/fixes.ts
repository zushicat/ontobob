import {
  clearDomainClass,
  clearRangeClass,
  remove,
  setInverse,
  setTransitive,
} from "../domain/commands";
import {
  nameOf,
  propertyRecord,
} from "../domain/queries";
import type { Document } from "../domain/types";
import { describeFact } from "./labels";
import {
  explain,
  reason,
  type Contradiction,
  type ReasonerResult,
} from "./reasoner";

export type FixOption = {
  id: string;
  layer: "data" | "rule";
  label: string;
  apply: (doc: Document) => Document;
};

type Candidate = {
  layer: "data" | "rule";
  label: string;
  apply: (doc: Document) => Document;
};

export function fixes(
  doc: Document,
  result: ReasonerResult,
  contradiction: Contradiction,
): FixOption[] {
  const candidates: Candidate[] = [];
  const seenLabels = new Set<string>();

  const addCandidate = (
    layer: "data" | "rule",
    label: string,
    apply: (d: Document) => Document,
  ) => {
    if (seenLabels.has(label)) return;
    seenLabels.add(label);
    candidates.push({ layer, label, apply });
  };

  const propertyName = (id: string): string =>
    propertyRecord(doc, id)?.name ?? nameOf(doc, id) ?? id;
  const className = (id: string): string => nameOf(doc, id) ?? id;

  const steps = explain(result, contradiction.from);
  for (const step of steps) {
    if (!step.inferred) {
      if (step.p === "type") {
        const membership = doc.memberships.find(
          (record) =>
            record.individualId === step.s &&
            record.classId === step.o,
        );
        if (!membership) continue;
        const id = membership.id;
        addCandidate("data", `Remove ${describeFact(doc, step)}`, (d) =>
          remove(d, { kind: "membership", id }).doc,
        );
      } else if (
        step.p === "subClassOf" ||
        step.p === "disjointWith"
      ) {
        const link = doc.classLinks.find((record) => {
          if (record.kind === "subclass") {
            return (
              step.p === "subClassOf" &&
              record.sourceId === step.s &&
              record.targetId === step.o
            );
          }
          return (
            step.p === "disjointWith" &&
            ((record.sourceId === step.s &&
              record.targetId === step.o) ||
              (record.sourceId === step.o &&
                record.targetId === step.s))
          );
        });
        if (!link) continue;
        const id = link.id;
        addCandidate("rule", `Remove ${describeFact(doc, step)}`, (d) =>
          remove(d, { kind: "classLink", id }).doc,
        );
      } else {
        const assertion = doc.assertions.find(
          (record) =>
            record.subjectId === step.s &&
            record.propertyId === step.p &&
            record.objectId === step.o,
        );
        if (!assertion) continue;
        const id = assertion.id;
        addCandidate("data", `Remove ${describeFact(doc, step)}`, (d) =>
          remove(d, { kind: "assertion", id }).doc,
        );
      }
      continue;
    }

    if (step.rule === "Subclass chain" || step.rule === "Inheritance") {
      continue;
    }

    const sourceKey = step.from?.[0];
    const source = sourceKey ? result.facts.get(sourceKey) : undefined;

    if (step.rule === "Domain" || step.rule === "Range") {
      if (!source) continue;
      const propertyId = source.p;
      const classId = step.o;
      const name = propertyName(propertyId);
      const targetName = className(classId);
      if (step.rule === "Domain") {
        addCandidate(
          "rule",
          `"${name}" no longer applies from ${targetName}`,
          (d) => clearDomainClass(d, propertyId, classId).doc,
        );
      } else {
        addCandidate(
          "rule",
          `"${name}" no longer applies to ${targetName}`,
          (d) => clearRangeClass(d, propertyId, classId).doc,
        );
      }
    } else if (step.rule === "Transitivity") {
      const propertyId = step.p;
      addCandidate(
        "rule",
        `"${propertyName(propertyId)}" is no longer transitive`,
        (d) => setTransitive(d, propertyId, false).doc,
      );
    } else if (step.rule === "Inverse") {
      if (!source) continue;
      const inverseProp = step.p;
      const originalProp = source.p;
      addCandidate(
        "rule",
        `"${propertyName(
          inverseProp,
        )}" is no longer the inverse of "${propertyName(originalProp)}"`,
        (d) => setInverse(d, inverseProp, null).doc,
      );
    }
  }

  if (
    contradiction.kind === "constraint" &&
    contradiction.constraintKey
  ) {
    const constraint = result.constraints.get(
      contradiction.constraintKey,
    );
    if (constraint) {
      const name = propertyName(constraint.propertyId);
      for (const candidateClass of constraint.candidates) {
        const targetName = className(candidateClass);
        if (constraint.side === "domain") {
          addCandidate(
            "rule",
            `"${name}" no longer applies from ${targetName}`,
            (d) =>
              clearDomainClass(
                d,
                constraint.propertyId,
                candidateClass,
              ).doc,
          );
        } else {
          addCandidate(
            "rule",
            `"${name}" no longer applies to ${targetName}`,
            (d) =>
              clearRangeClass(
                d,
                constraint.propertyId,
                candidateClass,
              ).doc,
          );
        }
      }
    }
  }

  const kept: Array<{ order: number; fix: FixOption }> = [];
  candidates.forEach((candidate, index) => {
    let next: Document;
    try {
      next = candidate.apply(doc);
    } catch {
      return;
    }
    const nextResult = reason(next);
    const stillPresent =
      contradiction.kind === "disjoint"
        ? nextResult.contradictions.some(
            (item) => item.id === contradiction.id,
          )
        : nextResult.contradictions.some(
            (item) =>
              item.individualId === contradiction.individualId &&
              item.classes.some((cls) =>
                contradiction.classes.includes(cls),
              ),
          );
    if (stillPresent) return;
    kept.push({
      order: index,
      fix: {
        id: `${contradiction.id}:${candidate.layer}:${index}`,
        layer: candidate.layer,
        label: candidate.label,
        apply: candidate.apply,
      },
    });
  });

  kept.sort((a, b) => {
    if (a.fix.layer === b.fix.layer) return a.order - b.order;
    return a.fix.layer === "data" ? -1 : 1;
  });

  return kept.map((entry) => entry.fix);
}
