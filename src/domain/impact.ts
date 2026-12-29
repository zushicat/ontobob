import { DomainError } from "./errors";
import { nameOf } from "./queries";
import { validateDocument } from "./schema";
import type {
  ClassLink,
  Document,
  ImpactItem,
  Membership,
  PropertyConnection,
  PropertyRecord,
  RemovalTarget,
} from "./types";

export type RemovalPlan = { next: Document; items: ImpactItem[] };

const MISSING = "That item no longer exists.";

function connectionText(doc: Document, connection: PropertyConnection): string {
  const from =
    connection.domainId === undefined
      ? "No class"
      : (nameOf(doc, connection.domainId) ?? connection.domainId);
  const to =
    connection.rangeId === undefined
      ? "No class"
      : (nameOf(doc, connection.rangeId) ?? connection.rangeId);
  const property = nameOf(doc, connection.propertyId) ?? connection.propertyId;
  return `Remove connection ${from} → ${property} → ${to}`;
}

function classLinkText(doc: Document, link: ClassLink): string {
  const from = nameOf(doc, link.sourceId) ?? link.sourceId;
  const to = nameOf(doc, link.targetId) ?? link.targetId;
  if (link.kind === "subclass") return `Remove subclass ${from} → ${to}`;
  return `Remove disjoint ${from} ↔ ${to}`;
}

function membershipText(doc: Document, membership: Membership): string {
  const individual = nameOf(doc, membership.individualId) ?? membership.individualId;
  const className = nameOf(doc, membership.classId) ?? membership.classId;
  return `Remove membership ${individual} → ${className}`;
}

function assertionText(
  doc: Document,
  assertion: Document["assertions"][number],
): string {
  const subject = nameOf(doc, assertion.subjectId) ?? assertion.subjectId;
  const property = nameOf(doc, assertion.propertyId) ?? assertion.propertyId;
  const object = nameOf(doc, assertion.objectId) ?? assertion.objectId;
  return `Remove fact ${subject} ${property} ${object}`;
}

function keptPropertyItem(property: PropertyRecord): ImpactItem {
  return {
    kind: "keptProperty",
    id: property.id,
    text: `Property "${property.name}" remains without class connections`,
  };
}

function planPropertyRemoval(
  doc: Document,
  property: PropertyRecord,
): RemovalPlan {
  const items: ImpactItem[] = [
    {
      kind: "property",
      id: property.id,
      text: `Delete property "${property.name}"`,
    },
  ];

  for (const connection of doc.propertyConnections) {
    if (connection.propertyId !== property.id) continue;
    items.push({
      kind: "connection",
      id: connection.id,
      text: connectionText(doc, connection),
    });
  }

  for (const assertion of doc.assertions) {
    if (assertion.propertyId !== property.id) continue;
    items.push({
      kind: "assertion",
      id: assertion.id,
      text: assertionText(doc, assertion),
    });
  }

  const partner =
    property.inverseOfId === undefined
      ? undefined
      : doc.properties.find((candidate) => candidate.id === property.inverseOfId);
  if (partner) {
    items.push({
      kind: "inverse",
      id: partner.id,
      text: `Clear inverse on ${partner.name}`,
    });
  }

  const next = structuredClone(doc);
  next.propertyConnections = next.propertyConnections.filter(
    (connection) => connection.propertyId !== property.id,
  );
  next.assertions = next.assertions.filter(
    (assertion) => assertion.propertyId !== property.id,
  );
  next.properties = next.properties.filter(
    (candidate) => candidate.id !== property.id,
  );
  if (partner) {
    const partnerNext = next.properties.find(
      (candidate) => candidate.id === partner.id,
    );
    if (partnerNext) delete partnerNext.inverseOfId;
  }

  validateDocument(next);
  return { next, items };
}

function planClassRemoval(doc: Document, classId: string): RemovalPlan {
  if (!doc.classes.some((record) => record.id === classId)) {
    throw new DomainError("not-found", MISSING);
  }

  const items: ImpactItem[] = [];
  const connectionIds = new Set<string>();
  for (const connection of doc.propertyConnections) {
    if (connection.domainId !== classId && connection.rangeId !== classId) {
      continue;
    }
    connectionIds.add(connection.id);
    items.push({
      kind: "connection",
      id: connection.id,
      text: connectionText(doc, connection),
    });
  }

  for (const link of doc.classLinks) {
    if (link.sourceId !== classId && link.targetId !== classId) continue;
    items.push({
      kind: "classLink",
      id: link.id,
      text: classLinkText(doc, link),
    });
  }

  const removedMemberships = doc.memberships.filter(
    (membership) => membership.classId === classId,
  );
  for (const membership of removedMemberships) {
    items.push({
      kind: "membership",
      id: membership.id,
      text: membershipText(doc, membership),
    });
  }

  const next = structuredClone(doc);
  next.classes = next.classes.filter((record) => record.id !== classId);
  next.positions = next.positions.filter(
    (position) => position.nodeId !== classId,
  );
  next.propertyConnections = next.propertyConnections.filter(
    (connection) => !connectionIds.has(connection.id),
  );
  next.classLinks = next.classLinks.filter(
    (link) => link.sourceId !== classId && link.targetId !== classId,
  );
  next.memberships = next.memberships.filter(
    (membership) => membership.classId !== classId,
  );

  const affectedIndividuals = new Set(
    removedMemberships.map((membership) => membership.individualId),
  );
  for (const individual of doc.individuals) {
    if (!affectedIndividuals.has(individual.id)) continue;
    if (!next.memberships.some((m) => m.individualId === individual.id)) {
      items.push({
        kind: "untyped",
        id: individual.id,
        text: `${individual.name} will have no class`,
      });
    }
  }

  for (const property of doc.properties) {
    const hadConnections = doc.propertyConnections.some(
      (connection) => connection.propertyId === property.id,
    );
    const hasConnections = next.propertyConnections.some(
      (connection) => connection.propertyId === property.id,
    );
    if (hadConnections && !hasConnections) {
      items.push(keptPropertyItem(property));
    }
  }

  validateDocument(next);
  return { next, items };
}

function planIndividualRemoval(doc: Document, individualId: string): RemovalPlan {
  if (!doc.individuals.some((record) => record.id === individualId)) {
    throw new DomainError("not-found", MISSING);
  }

  const items: ImpactItem[] = [];
  for (const membership of doc.memberships) {
    if (membership.individualId !== individualId) continue;
    items.push({
      kind: "membership",
      id: membership.id,
      text: membershipText(doc, membership),
    });
  }
  for (const assertion of doc.assertions) {
    if (
      assertion.subjectId !== individualId &&
      assertion.objectId !== individualId
    ) {
      continue;
    }
    items.push({
      kind: "assertion",
      id: assertion.id,
      text: assertionText(doc, assertion),
    });
  }

  const next = structuredClone(doc);
  next.individuals = next.individuals.filter(
    (record) => record.id !== individualId,
  );
  next.positions = next.positions.filter(
    (position) => position.nodeId !== individualId,
  );
  next.memberships = next.memberships.filter(
    (membership) => membership.individualId !== individualId,
  );
  next.assertions = next.assertions.filter(
    (assertion) =>
      assertion.subjectId !== individualId &&
      assertion.objectId !== individualId,
  );

  validateDocument(next);
  return { next, items };
}

function planClassLinkRemoval(doc: Document, linkId: string): RemovalPlan {
  const link = doc.classLinks.find((record) => record.id === linkId);
  if (!link) throw new DomainError("not-found", MISSING);

  const items: ImpactItem[] = [
    { kind: "classLink", id: link.id, text: classLinkText(doc, link) },
  ];
  const next = structuredClone(doc);
  next.classLinks = next.classLinks.filter((record) => record.id !== linkId);
  validateDocument(next);
  return { next, items };
}

function planMembershipRemoval(doc: Document, membershipId: string): RemovalPlan {
  const membership = doc.memberships.find(
    (record) => record.id === membershipId,
  );
  if (!membership) throw new DomainError("not-found", MISSING);

  const items: ImpactItem[] = [
    {
      kind: "membership",
      id: membership.id,
      text: membershipText(doc, membership),
    },
  ];
  const next = structuredClone(doc);
  next.memberships = next.memberships.filter(
    (record) => record.id !== membershipId,
  );

  const individual = doc.individuals.find(
    (record) => record.id === membership.individualId,
  );
  if (
    individual &&
    !next.memberships.some((m) => m.individualId === individual.id)
  ) {
    items.push({
      kind: "untyped",
      id: individual.id,
      text: `${individual.name} will have no class`,
    });
  }

  validateDocument(next);
  return { next, items };
}

function planAssertionRemoval(doc: Document, assertionId: string): RemovalPlan {
  const assertion = doc.assertions.find((record) => record.id === assertionId);
  if (!assertion) throw new DomainError("not-found", MISSING);

  const items: ImpactItem[] = [
    {
      kind: "assertion",
      id: assertion.id,
      text: assertionText(doc, assertion),
    },
  ];
  const next = structuredClone(doc);
  next.assertions = next.assertions.filter(
    (record) => record.id !== assertionId,
  );
  validateDocument(next);
  return { next, items };
}

function planConnectionRemoval(
  doc: Document,
  connectionId: string,
  alsoDeleteProperty: boolean,
): RemovalPlan {
  const connection = doc.propertyConnections.find(
    (record) => record.id === connectionId,
  );
  if (!connection) throw new DomainError("not-found", MISSING);

  const property = doc.properties.find(
    (record) => record.id === connection.propertyId,
  );

  if (alsoDeleteProperty) {
    if (!property) throw new DomainError("not-found", MISSING);
    const total = doc.propertyConnections.filter(
      (record) => record.propertyId === property.id,
    ).length;
    if (total !== 1) {
      throw new DomainError(
        "invalid-removal",
        "Delete the property from the property editor, or remove this connection only.",
      );
    }
    return planPropertyRemoval(doc, property);
  }

  const items: ImpactItem[] = [
    {
      kind: "connection",
      id: connection.id,
      text: connectionText(doc, connection),
    },
  ];
  const next = structuredClone(doc);
  next.propertyConnections = next.propertyConnections.filter(
    (record) => record.id !== connectionId,
  );
  if (property) {
    const remaining = doc.propertyConnections.some(
      (record) =>
        record.propertyId === property.id && record.id !== connectionId,
    );
    if (!remaining) items.push(keptPropertyItem(property));
  }

  validateDocument(next);
  return { next, items };
}

export function planRemoval(
  doc: Document,
  target: RemovalTarget,
): RemovalPlan {
  switch (target.kind) {
    case "class":
      return planClassRemoval(doc, target.id);
    case "individual":
      return planIndividualRemoval(doc, target.id);
    case "property": {
      const property = doc.properties.find((record) => record.id === target.id);
      if (!property) throw new DomainError("not-found", MISSING);
      return planPropertyRemoval(doc, property);
    }
    case "connection":
      return planConnectionRemoval(
        doc,
        target.id,
        target.alsoDeleteProperty === true,
      );
    case "classLink":
      return planClassLinkRemoval(doc, target.id);
    case "membership":
      return planMembershipRemoval(doc, target.id);
    case "assertion":
      return planAssertionRemoval(doc, target.id);
    default:
      throw new DomainError("invalid-input", "Unknown removal target");
  }
}
