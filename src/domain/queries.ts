import type {
  Assertion,
  ClassId,
  ClassRecord,
  Document,
  IndividualId,
  IndividualRecord,
  PropertyConnection,
  PropertyId,
  PropertyRecord,
} from "./types";

export const connectionKey = (
  c: Pick<PropertyConnection, "propertyId" | "domainId" | "rangeId">,
): string => JSON.stringify([c.propertyId, c.domainId ?? null, c.rangeId ?? null]);

export function classRecord(
  doc: Document,
  id: ClassId,
): ClassRecord | undefined {
  return doc.classes.find((record) => record.id === id);
}

export function individualRecord(
  doc: Document,
  id: IndividualId,
): IndividualRecord | undefined {
  return doc.individuals.find((record) => record.id === id);
}

export function propertyRecord(
  doc: Document,
  id: PropertyId,
): PropertyRecord | undefined {
  return doc.properties.find((record) => record.id === id);
}

export function nameOf(doc: Document, id: string): string | undefined {
  return (
    classRecord(doc, id)?.name ??
    individualRecord(doc, id)?.name ??
    propertyRecord(doc, id)?.name
  );
}

export function connectionsOf(
  doc: Document,
  propertyId: PropertyId,
): PropertyConnection[] {
  return doc.propertyConnections.filter(
    (connection) => connection.propertyId === propertyId,
  );
}

export function completeConnectionsOf(
  doc: Document,
  propertyId: PropertyId,
): PropertyConnection[] {
  return doc.propertyConnections.filter(
    (connection) =>
      connection.propertyId === propertyId &&
      connection.domainId !== undefined &&
      connection.rangeId !== undefined,
  );
}

export function domainClasses(
  doc: Document,
  propertyId: PropertyId,
): ClassId[] {
  const result: ClassId[] = [];
  const seen = new Set<ClassId>();
  for (const connection of doc.propertyConnections) {
    if (
      connection.propertyId !== propertyId ||
      connection.domainId === undefined ||
      seen.has(connection.domainId)
    ) {
      continue;
    }
    seen.add(connection.domainId);
    result.push(connection.domainId);
  }
  return result;
}

export function rangeClasses(
  doc: Document,
  propertyId: PropertyId,
): ClassId[] {
  const result: ClassId[] = [];
  const seen = new Set<ClassId>();
  for (const connection of doc.propertyConnections) {
    if (
      connection.propertyId !== propertyId ||
      connection.rangeId === undefined ||
      seen.has(connection.rangeId)
    ) {
      continue;
    }
    seen.add(connection.rangeId);
    result.push(connection.rangeId);
  }
  return result;
}

export function factsOfProperty(
  doc: Document,
  propertyId: PropertyId,
): Assertion[] {
  return doc.assertions.filter(
    (assertion) => assertion.propertyId === propertyId,
  );
}

export function typeClosure(doc: Document, classId: ClassId): Set<ClassId> {
  const result = new Set<ClassId>([classId]);
  const queue: ClassId[] = [classId];
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    for (const link of doc.classLinks) {
      if (
        link.kind === "subclass" &&
        link.sourceId === current &&
        !result.has(link.targetId)
      ) {
        result.add(link.targetId);
        queue.push(link.targetId);
      }
    }
  }
  return result;
}

export function knownTypes(
  doc: Document,
  individualId: IndividualId,
): Set<ClassId> {
  const result = new Set<ClassId>();
  for (const membership of doc.memberships) {
    if (membership.individualId !== individualId) continue;
    for (const classId of typeClosure(doc, membership.classId)) {
      result.add(classId);
    }
  }
  return result;
}

export function connectionSummary(
  doc: Document,
  connection: PropertyConnection,
): string {
  const from =
    connection.domainId === undefined
      ? "No class"
      : (nameOf(doc, connection.domainId) ?? connection.domainId);
  const to =
    connection.rangeId === undefined
      ? "No class"
      : (nameOf(doc, connection.rangeId) ?? connection.rangeId);
  return `${from} → ${to}`;
}

export function propertyConnectionSummaries(
  doc: Document,
  propertyId: PropertyId,
): string[] {
  return completeConnectionsOf(doc, propertyId).map((connection) =>
    connectionSummary(doc, connection),
  );
}

export function matchingConnections(
  doc: Document,
  input: {
    subjectId: IndividualId;
    propertyId: PropertyId;
    objectId: IndividualId;
  },
): PropertyConnection[] {
  const subjectTypes = knownTypes(doc, input.subjectId);
  const objectTypes = knownTypes(doc, input.objectId);
  return completeConnectionsOf(doc, input.propertyId).filter(
    (connection) =>
      connection.domainId !== undefined &&
      connection.rangeId !== undefined &&
      subjectTypes.has(connection.domainId) &&
      objectTypes.has(connection.rangeId),
  );
}
