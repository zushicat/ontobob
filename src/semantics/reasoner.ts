import {
  domainClasses,
  nameOf,
  rangeClasses,
} from "../domain/queries";
import type {
  ClassId,
  Document,
  IndividualId,
  PropertyId,
} from "../domain/types";
import {
  candidateList,
  withArticle,
} from "./labels";

export type FactKey = string;

export const factKey = (s: string, p: string, o: string): FactKey =>
  `${s}|${p}|${o}`;

export type RuleName =
  | "Subclass chain"
  | "Inheritance"
  | "Domain"
  | "Range"
  | "Inverse"
  | "Transitivity";

export type DerivedFact = {
  s: string;
  p: string;
  o: string;
  inferred: boolean;
  rule?: RuleName;
  from?: FactKey[];
  because?: string;
};

export type TypeConstraint = {
  key: string;
  individualId: IndividualId;
  propertyId: PropertyId;
  side: "domain" | "range";
  candidates: ClassId[];
  from: FactKey;
  because: string;
};

export type Contradiction = {
  id: string;
  kind: "disjoint" | "constraint";
  individualId: IndividualId;
  classes: ClassId[];
  constraintKey?: string;
  from: FactKey[];
  because: string;
};

export type ReasonerResult = {
  facts: Map<FactKey, DerivedFact>;
  constraints: Map<string, TypeConstraint>;
  contradictions: Contradiction[];
};

const unique = (values: FactKey[]): FactKey[] => [...new Set(values)];

export function reason(doc: Document): ReasonerResult {
  const facts = new Map<FactKey, DerivedFact>();
  const constraints = new Map<string, TypeConstraint>();
  const contradictions: Contradiction[] = [];

  const name = (id: string): string => nameOf(doc, id) ?? id;
  const keyOf = (fact: { s: string; p: string; o: string }): FactKey =>
    factKey(fact.s, fact.p, fact.o);

  for (const membership of doc.memberships) {
    const key = factKey(
      membership.individualId,
      "type",
      membership.classId,
    );
    facts.set(key, {
      s: membership.individualId,
      p: "type",
      o: membership.classId,
      inferred: false,
    });
  }
  for (const link of doc.classLinks) {
    const predicate =
      link.kind === "subclass" ? "subClassOf" : "disjointWith";
    const key = factKey(link.sourceId, predicate, link.targetId);
    facts.set(key, {
      s: link.sourceId,
      p: predicate,
      o: link.targetId,
      inferred: false,
    });
  }
  for (const assertion of doc.assertions) {
    const key = factKey(
      assertion.subjectId,
      assertion.propertyId,
      assertion.objectId,
    );
    facts.set(key, {
      s: assertion.subjectId,
      p: assertion.propertyId,
      o: assertion.objectId,
      inferred: false,
    });
  }

  const properties = new Map(
    doc.properties.map((property) => [property.id, property]),
  );
  const inverse = new Map<string, string>();
  for (const property of doc.properties) {
    if (property.inverseOfId !== undefined) {
      inverse.set(property.id, property.inverseOfId);
    }
  }
  const domainByProperty = new Map<string, ClassId[]>();
  const rangeByProperty = new Map<string, ClassId[]>();
  for (const property of doc.properties) {
    domainByProperty.set(property.id, domainClasses(doc, property.id));
    rangeByProperty.set(property.id, rangeClasses(doc, property.id));
  }

  const addInferred = (
    s: string,
    p: string,
    o: string,
    rule: RuleName,
    from: FactKey[],
    because: string,
  ): boolean => {
    const key = factKey(s, p, o);
    if (facts.has(key)) return false;
    facts.set(key, { s, p, o, inferred: true, rule, from, because });
    return true;
  };

  const addConstraint = (constraint: TypeConstraint): void => {
    if (constraints.has(constraint.key)) return;
    constraints.set(constraint.key, constraint);
  };

  const propertyName = (id: string): string =>
    properties.get(id)?.name ?? name(id);
  const sName = (id: string): string => name(id);
  const oName = (id: string): string => name(id);

  const copySubclassChain = (
    a: DerivedFact,
    b: DerivedFact,
  ): string =>
    `Every ${sName(a.s)} is ${withArticle(name(a.o))}, and every ${name(
      a.o,
    )} is ${withArticle(name(b.o))}, so every ${sName(a.s)} is ${withArticle(
      name(b.o),
    )}.`;

  const copyInheritance = (
    t: DerivedFact,
    s: DerivedFact,
  ): string =>
    `${sName(t.s)} is ${withArticle(name(t.o))}, and every ${name(
      t.o,
    )} is ${withArticle(name(s.o))}, so ${sName(t.s)} is ${withArticle(
      name(s.o),
    )}.`;

  const copyDomainSingle = (r: DerivedFact, className: string): string =>
    `The domain of "${propertyName(r.p)}" is ${withArticle(
      className,
    )}: anything that ${propertyName(r.p)} something is ${withArticle(
      className,
    )}. ${sName(r.s)} ${propertyName(r.p)} ${oName(r.o)}, so ${sName(
      r.s,
    )} is ${withArticle(className)}.`;

  const copyRangeSingle = (r: DerivedFact, className: string): string =>
    `The range of "${propertyName(r.p)}" is ${withArticle(
      className,
    )}: anything at the receiving end of "${propertyName(
      r.p,
    )}" is ${withArticle(className)}. ${sName(r.s)} ${propertyName(
      r.p,
    )} ${oName(r.o)}, so ${oName(r.o)} is ${withArticle(className)}.`;

  const copyDomainMulti = (r: DerivedFact, dom: ClassId[]): string =>
    `The domain of "${propertyName(r.p)}" is ${candidateList(
      doc,
      dom,
    )}: anything that ${propertyName(r.p)} something must be ${candidateList(
      doc,
      dom,
    )}. ${sName(r.s)} ${propertyName(r.p)} ${oName(r.o)}, so ${sName(
      r.s,
    )} must be ${candidateList(doc, dom)}.`;

  const copyRangeMulti = (r: DerivedFact, rng: ClassId[]): string =>
    `The range of "${propertyName(r.p)}" is ${candidateList(
      doc,
      rng,
    )}: anything at the receiving end of "${propertyName(
      r.p,
    )}" must be ${candidateList(doc, rng)}. ${sName(r.s)} ${propertyName(
      r.p,
    )} ${oName(r.o)}, so ${oName(r.o)} must be ${candidateList(doc, rng)}.`;

  const copyInverse = (r: DerivedFact, inv: string): string =>
    `"${propertyName(inv)}" is the inverse of "${propertyName(
      r.p,
    )}". ${sName(r.s)} ${propertyName(r.p)} ${oName(r.o)}, so ${oName(
      r.o,
    )} ${propertyName(inv)} ${sName(r.s)}.`;

  const copyTransitive = (
    r: DerivedFact,
    t: DerivedFact,
  ): string =>
    `"${propertyName(r.p)}" is transitive (it chains). ${sName(
      r.s,
    )} ${propertyName(r.p)} ${oName(r.o)} and ${oName(r.o)} ${propertyName(
      r.p,
    )} ${oName(t.o)}, so ${sName(r.s)} ${propertyName(r.p)} ${oName(
      t.o,
    )}.`;

  const makeConstraint = (
    r: DerivedFact,
    side: "domain" | "range",
    candidates: ClassId[],
  ): TypeConstraint => {
    const individualId = side === "domain" ? r.s : r.o;
    return {
      key: `constraint:${individualId}:${r.p}:${side}:${candidates.join(",")}`,
      individualId: individualId as IndividualId,
      propertyId: r.p as PropertyId,
      side,
      candidates: [...candidates],
      from: keyOf(r),
      because:
        side === "domain"
          ? copyDomainMulti(r, candidates)
          : copyRangeMulti(r, candidates),
    };
  };

  let changed = true;
  while (changed) {
    changed = false;
    const all = [...facts.values()];
    const subs = all.filter((fact) => fact.p === "subClassOf");
    const types = all.filter((fact) => fact.p === "type");
    const rels = all.filter((fact) => properties.has(fact.p));

    for (const a of subs) {
      for (const b of subs) {
        if (a.o === b.s && a.s !== b.o) {
          changed =
            addInferred(
              a.s,
              "subClassOf",
              b.o,
              "Subclass chain",
              [keyOf(a), keyOf(b)],
              copySubclassChain(a, b),
            ) || changed;
        }
      }
    }

    for (const t of types) {
      for (const s of subs) {
        if (t.o === s.s) {
          changed =
            addInferred(
              t.s,
              "type",
              s.o,
              "Inheritance",
              [keyOf(t), keyOf(s)],
              copyInheritance(t, s),
            ) || changed;
        }
      }
    }

    for (const r of rels) {
      const property = properties.get(r.p);
      if (!property) continue;
      const dom = domainByProperty.get(r.p) ?? [];
      const rng = rangeByProperty.get(r.p) ?? [];
      if (dom.length === 1) {
        changed =
          addInferred(
            r.s,
            "type",
            dom[0],
            "Domain",
            [keyOf(r)],
            copyDomainSingle(r, name(dom[0])),
          ) || changed;
      } else if (dom.length > 1) {
        addConstraint(makeConstraint(r, "domain", dom));
      }
      if (rng.length === 1) {
        changed =
          addInferred(
            r.o,
            "type",
            rng[0],
            "Range",
            [keyOf(r)],
            copyRangeSingle(r, name(rng[0])),
          ) || changed;
      } else if (rng.length > 1) {
        addConstraint(makeConstraint(r, "range", rng));
      }
      const inv = inverse.get(r.p);
      if (inv) {
        changed =
          addInferred(
            r.o,
            inv,
            r.s,
            "Inverse",
            [keyOf(r)],
            copyInverse(r, inv),
          ) || changed;
      }
      if (property.transitive === true) {
        for (const r2 of rels) {
          if (r2.p === r.p && r.o === r2.s && r.s !== r2.o) {
            changed =
              addInferred(
                r.s,
                r.p,
                r2.o,
                "Transitivity",
                [keyOf(r), keyOf(r2)],
                copyTransitive(r, r2),
              ) || changed;
          }
        }
      }
    }
  }

  const disjointFacts = [...facts.values()].filter(
    (fact) => fact.p === "disjointWith",
  );
  const typeFacts = [...facts.values()].filter(
    (fact) => fact.p === "type",
  );
  const seenContradictions = new Set<string>();

  for (const disjoint of disjointFacts) {
    for (const typeFact of typeFacts) {
      if (typeFact.o !== disjoint.s) continue;
      const other = facts.get(
        factKey(typeFact.s, "type", disjoint.o),
      );
      if (!other) continue;
      const id = `disjoint:${typeFact.s}:${[
        disjoint.s,
        disjoint.o,
      ]
        .sort()
        .join("|")}`;
      if (seenContradictions.has(id)) continue;
      seenContradictions.add(id);
      contradictions.push({
        id,
        kind: "disjoint",
        individualId: typeFact.s as IndividualId,
        classes: [disjoint.s, disjoint.o],
        from: [
          factKey(typeFact.s, "type", disjoint.s),
          factKey(typeFact.s, "type", disjoint.o),
          factKey(disjoint.s, "disjointWith", disjoint.o),
        ],
        because: `${name(typeFact.s)} is ${withArticle(
          name(disjoint.s),
        )} and also ${withArticle(
          name(disjoint.o),
        )}, but nothing can be both. The ontology contradicts itself.`,
      });
    }
  }

  for (const constraint of constraints.values()) {
    const ruledOutTypes: FactKey[] = [];
    const ruledOutDisjoints: FactKey[] = [];
    let allRuledOut = constraint.candidates.length > 0;
    for (const candidate of constraint.candidates) {
      let ruledOut = false;
      for (const typeFact of typeFacts) {
        if (typeFact.s !== constraint.individualId) continue;
        for (const disjoint of disjointFacts) {
          if (
            (disjoint.s === typeFact.o && disjoint.o === candidate) ||
            (disjoint.o === typeFact.o && disjoint.s === candidate)
          ) {
            ruledOut = true;
            ruledOutTypes.push(keyOf(typeFact));
            ruledOutDisjoints.push(keyOf(disjoint));
          }
        }
      }
      if (!ruledOut) allRuledOut = false;
    }
    if (!allRuledOut) continue;
    const id = `constraint:${constraint.individualId}:${[
      ...constraint.candidates,
    ]
      .sort()
      .join("|")}`;
    if (seenContradictions.has(id)) continue;
    seenContradictions.add(id);
    const pName = propertyName(constraint.propertyId);
    contradictions.push({
      id,
      kind: "constraint",
      individualId: constraint.individualId,
      classes: [...constraint.candidates],
      constraintKey: constraint.key,
      from: unique([
        constraint.from,
        ...ruledOutTypes,
        ...ruledOutDisjoints,
      ]),
      because: `${name(constraint.individualId)} must be ${candidateList(
        doc,
        constraint.candidates,
      )} (the ${constraint.side} of "${pName}"), but every option conflicts with ${name(
        constraint.individualId,
      )}'s known types through disjoint classes.`,
    });
  }

  return { facts, constraints, contradictions };
}

export function explain(
  result: ReasonerResult,
  keys: FactKey[],
): DerivedFact[] {
  const steps: DerivedFact[] = [];
  const seen = new Set<FactKey>();
  const visit = (key: FactKey): void => {
    if (seen.has(key)) return;
    seen.add(key);
    const fact = result.facts.get(key);
    if (!fact) return;
    if (fact.inferred) {
      for (const dependency of fact.from ?? []) visit(dependency);
    }
    steps.push(fact);
  };
  for (const key of keys) visit(key);
  return steps;
}

/**
 * Keys of the inferred facts that take part in at least one contradiction.
 *
 * A contradiction's `from` lists the facts that directly prove it. explain()
 * walks those roots through the inferred facts' `from` dependencies, so the
 * closure also includes inferred steps that support a contradicting type.
 * Stated facts are filtered out: only the inferred overlay is colour-coded.
 */
export function factsInIssue(result: ReasonerResult): Set<FactKey> {
  const keys = new Set<FactKey>();
  const roots = result.contradictions.flatMap((c) => c.from);
  for (const step of explain(result, roots)) {
    if (step.inferred) keys.add(factKey(step.s, step.p, step.o));
  }
  return keys;
}

export function constraintNarrows(
  result: ReasonerResult,
  constraint: TypeConstraint,
): boolean {
  for (const fact of result.facts.values()) {
    if (
      fact.p === "type" &&
      fact.s === constraint.individualId &&
      constraint.candidates.includes(fact.o)
    ) {
      return false;
    }
  }
  return true;
}
