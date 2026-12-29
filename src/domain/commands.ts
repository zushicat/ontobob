import { DomainError } from "./errors";
import { defaultEnv, type CommandEnv } from "./ids";
import { planRemoval } from "./impact";
import { cleanName, isReservedPropertyName } from "./names";
import { freeSpot } from "./placement";
import { connectionKey } from "./queries";
import { validateDocument } from "./schema";
import type {
  ClassId,
  ClassRecord,
  CommandResult,
  ConnectionId,
  Document,
  IndividualId,
  IndividualRecord,
  LayerName,
  Point,
  PropertyConnection,
  PropertyId,
  PropertyRecord,
  RemovalTarget,
} from "./types";

export { DomainError } from "./errors";
export { planRemoval } from "./impact";
export type { RemovalPlan } from "./impact";

const MISSING = "That item no longer exists.";

function requireName(raw: string): string {
  const name = cleanName(raw);
  if (!name) throw new DomainError("invalid-input", "Enter a name");
  return name;
}

function requirePropertyName(raw: string): string {
  const name = requireName(raw);
  if (isReservedPropertyName(name)) {
    throw new DomainError(
      "reserved-name",
      `"${name}" is a reserved property name`,
    );
  }
  return name;
}

function assertAvailableName(
  doc: Document,
  name: string,
  ignoreId?: string,
): void {
  const named: Array<{ id: string; name: string }> = [
    ...doc.classes,
    ...doc.individuals,
    ...doc.properties,
  ];
  for (const record of named) {
    if (record.name === name && record.id !== ignoreId) {
      throw new DomainError("duplicate-name", `${name} already exists`);
    }
  }
}

function requireClass(doc: Document, id: ClassId): ClassRecord {
  const record = doc.classes.find((candidate) => candidate.id === id);
  if (!record) throw new DomainError("not-found", MISSING);
  return record;
}

function requireIndividual(
  doc: Document,
  id: IndividualId,
): IndividualRecord {
  const record = doc.individuals.find((candidate) => candidate.id === id);
  if (!record) throw new DomainError("not-found", MISSING);
  return record;
}

function requireProperty(doc: Document, id: PropertyId): PropertyRecord {
  const record = doc.properties.find((candidate) => candidate.id === id);
  if (!record) throw new DomainError("not-found", MISSING);
  return record;
}

function validateInverseChoice(
  properties: PropertyRecord[],
  property: PropertyRecord,
  inverseId: PropertyId | undefined,
): void {
  if (inverseId === undefined) return;
  if (inverseId === property.id) {
    throw new DomainError(
      "invalid-input",
      "A property cannot be its own inverse",
    );
  }
  const target = properties.find((candidate) => candidate.id === inverseId);
  if (!target) throw new DomainError("not-found", MISSING);
  if (
    target.inverseOfId !== undefined &&
    target.inverseOfId !== property.id
  ) {
    throw new DomainError(
      "already-inverse",
      `${target.name} already has an inverse`,
    );
  }
}

function applyInverse(
  properties: PropertyRecord[],
  property: PropertyRecord,
  inverseId: PropertyId | undefined,
): void {
  if (inverseId !== undefined) {
    if (inverseId === property.id) {
      throw new DomainError(
        "invalid-input",
        "A property cannot be its own inverse",
      );
    }
    const target = properties.find((candidate) => candidate.id === inverseId);
    if (!target) throw new DomainError("not-found", MISSING);
    if (
      target.inverseOfId !== undefined &&
      target.inverseOfId !== property.id
    ) {
      throw new DomainError(
        "already-inverse",
        `${target.name} already has an inverse`,
      );
    }
  }

  if (
    property.inverseOfId !== undefined &&
    property.inverseOfId !== inverseId
  ) {
    const oldPartner = properties.find(
      (candidate) => candidate.id === property.inverseOfId,
    );
    if (oldPartner && oldPartner.id !== property.id) {
      delete oldPartner.inverseOfId;
    }
  }

  if (inverseId === undefined) {
    delete property.inverseOfId;
    return;
  }
  const target = properties.find((candidate) => candidate.id === inverseId);
  if (!target) throw new DomainError("not-found", MISSING);
  property.inverseOfId = inverseId;
  target.inverseOfId = property.id;
}

function finish(
  original: Document,
  next: Document,
  focus?: string,
  reveal?: LayerName[],
): CommandResult {
  validateDocument(next);
  if (JSON.stringify(original) === JSON.stringify(next)) {
    return { doc: original };
  }
  const result: CommandResult = { doc: next };
  if (focus !== undefined) result.focus = focus;
  if (reveal !== undefined && reveal.length > 0) {
    result.reveal = [...reveal];
  }
  return result;
}

export function createEmptyDocument(
  env: CommandEnv = defaultEnv,
): Document {
  const doc: Document = {
    schemaVersion: 5,
    id: env.newId(),
    name: "Untitled",
    classes: [],
    individuals: [],
    properties: [],
    propertyConnections: [],
    classLinks: [],
    memberships: [],
    assertions: [],
    positions: [],
  };
  return validateDocument(doc);
}

export function addClass(
  doc: Document,
  input: { name: string; at: Point },
  env: CommandEnv = defaultEnv,
): CommandResult {
  const name = requireName(input.name);
  assertAvailableName(doc, name);
  const spot = freeSpot(doc.positions, input.at);
  const next = structuredClone(doc);
  const id = env.newId();
  next.classes.push({ id, name });
  next.positions.push({ nodeId: id, x: spot.x, y: spot.y });
  return finish(doc, next, id, ["classes"]);
}

export function addIndividual(
  doc: Document,
  input: { name: string; at: Point; classId?: ClassId },
  env: CommandEnv = defaultEnv,
): CommandResult {
  const name = requireName(input.name);
  assertAvailableName(doc, name);
  if (input.classId !== undefined) requireClass(doc, input.classId);
  const spot = freeSpot(doc.positions, input.at);
  const next = structuredClone(doc);
  const id = env.newId();
  next.individuals.push({ id, name });
  next.positions.push({ nodeId: id, x: spot.x, y: spot.y });
  if (input.classId !== undefined) {
    const membershipId = env.newId();
    next.memberships.push({
      id: membershipId,
      individualId: id,
      classId: input.classId,
    });
  }
  return finish(doc, next, id, ["individuals"]);
}

export function renameEntity(
  doc: Document,
  id: string,
  rawName: string,
): CommandResult {
  const isClass = doc.classes.some((record) => record.id === id);
  const isIndividual =
    !isClass && doc.individuals.some((record) => record.id === id);
  const isProperty =
    !isClass &&
    !isIndividual &&
    doc.properties.some((record) => record.id === id);
  if (!isClass && !isIndividual && !isProperty) {
    throw new DomainError("not-found", MISSING);
  }
  const name = isProperty
    ? requirePropertyName(rawName)
    : requireName(rawName);
  assertAvailableName(doc, name, id);
  const next = structuredClone(doc);
  if (isClass) {
    const record = next.classes.find((candidate) => candidate.id === id);
    if (record) record.name = name;
  } else if (isIndividual) {
    const record = next.individuals.find((candidate) => candidate.id === id);
    if (record) record.name = name;
  } else {
    const record = next.properties.find((candidate) => candidate.id === id);
    if (record) record.name = name;
  }
  return finish(doc, next, id);
}

export function renameDocument(doc: Document, rawName: string): CommandResult {
  const name = requireName(rawName);
  const next = structuredClone(doc);
  next.name = name;
  return finish(doc, next);
}

export function moveNode(
  doc: Document,
  nodeId: string,
  point: Point,
): CommandResult {
  const exists =
    doc.classes.some((record) => record.id === nodeId) ||
    doc.individuals.some((record) => record.id === nodeId);
  if (!exists) throw new DomainError("not-found", MISSING);
  const next = structuredClone(doc);
  const position = next.positions.find(
    (candidate) => candidate.nodeId === nodeId,
  );
  if (!position) throw new DomainError("not-found", MISSING);
  position.x = point.x;
  position.y = point.y;
  return finish(doc, next, nodeId);
}

export function createConnection(
  doc: Document,
  input: {
    property:
      | { kind: "existing"; id: PropertyId }
      | { kind: "new"; name: string };
    domainId: ClassId;
    range:
      | { kind: "existing"; id: ClassId }
      | { kind: "new"; name: string; at: Point };
  },
  env: CommandEnv = defaultEnv,
): CommandResult {
  const domain = requireClass(doc, input.domainId);

  let existingPropertyId: PropertyId | undefined;
  let newPropertyName: string | undefined;
  if (input.property.kind === "existing") {
    const property = requireProperty(doc, input.property.id);
    existingPropertyId = property.id;
  } else {
    newPropertyName = requirePropertyName(input.property.name);
    assertAvailableName(doc, newPropertyName);
  }

  let existingRangeId: ClassId | undefined;
  let newRangeName: string | undefined;
  let rangeSpot: Point | undefined;
  if (input.range.kind === "existing") {
    const range = requireClass(doc, input.range.id);
    existingRangeId = range.id;
  } else {
    newRangeName = requireName(input.range.name);
    assertAvailableName(doc, newRangeName);
    if (newPropertyName !== undefined && newRangeName === newPropertyName) {
      throw new DomainError(
        "duplicate-name",
        `${newRangeName} already exists`,
      );
    }
    rangeSpot = freeSpot(doc.positions, input.range.at);
  }

  if (existingPropertyId !== undefined && existingRangeId !== undefined) {
    const key = connectionKey({
      propertyId: existingPropertyId,
      domainId: domain.id,
      rangeId: existingRangeId,
    });
    if (
      doc.propertyConnections.some(
        (connection) => connectionKey(connection) === key,
      )
    ) {
      throw new DomainError("duplicate", "This connection already exists");
    }
  }

  const next = structuredClone(doc);
  let propertyId: PropertyId;
  if (existingPropertyId !== undefined) {
    propertyId = existingPropertyId;
  } else {
    propertyId = env.newId();
    next.properties.push({ id: propertyId, name: newPropertyName ?? "" });
  }

  let rangeId: ClassId;
  if (existingRangeId !== undefined) {
    rangeId = existingRangeId;
  } else {
    if (rangeSpot === undefined) {
      throw new DomainError(
        "invalid-input",
        "Missing position for the new class",
      );
    }
    rangeId = env.newId();
    next.classes.push({ id: rangeId, name: newRangeName ?? "" });
    next.positions.push({
      nodeId: rangeId,
      x: rangeSpot.x,
      y: rangeSpot.y,
    });
  }

  const connectionId = env.newId();
  next.propertyConnections.push({
    id: connectionId,
    propertyId,
    domainId: domain.id,
    rangeId,
  });
  return finish(doc, next, connectionId, ["classes"]);
}

export function updateProperty(
  doc: Document,
  input: {
    propertyId: PropertyId;
    name: string;
    transitive: boolean;
    inverseOfId?: PropertyId;
    connections: Array<{
      id?: ConnectionId;
      domainId?: ClassId;
      rangeId?: ClassId;
    }>;
    focusConnectionId?: ConnectionId;
  },
  env: CommandEnv = defaultEnv,
): CommandResult {
  const property = requireProperty(doc, input.propertyId);
  const name = requirePropertyName(input.name);
  assertAvailableName(doc, name, property.id);

  const inverseId: PropertyId | undefined = input.inverseOfId ?? undefined;
  validateInverseChoice(doc.properties, property, inverseId);

  const existingForProperty = doc.propertyConnections.filter(
    (connection) => connection.propertyId === property.id,
  );
  const existingById = new Map(
    existingForProperty.map((connection) => [connection.id, connection]),
  );
  const seenRowIds = new Set<string>();
  const seenKeys = new Set<string>();

  for (const row of input.connections) {
    if (row.id !== undefined) {
      if (seenRowIds.has(row.id)) {
        throw new DomainError("duplicate", "This connection already exists");
      }
      if (!existingById.has(row.id)) {
        const elsewhere = doc.propertyConnections.some(
          (connection) => connection.id === row.id,
        );
        if (elsewhere) {
          throw new DomainError(
            "invalid-input",
            "That connection belongs to another property",
          );
        }
        throw new DomainError("not-found", MISSING);
      }
      seenRowIds.add(row.id);
    }
    if (row.domainId === undefined && row.rangeId === undefined) {
      throw new DomainError(
        "invalid-input",
        "A class connection needs a domain, a range, or both",
      );
    }
    if (row.domainId !== undefined && !doc.classes.some((c) => c.id === row.domainId)) {
      throw new DomainError("not-found", MISSING);
    }
    if (row.rangeId !== undefined && !doc.classes.some((c) => c.id === row.rangeId)) {
      throw new DomainError("not-found", MISSING);
    }
    const key = connectionKey({
      propertyId: property.id,
      domainId: row.domainId,
      rangeId: row.rangeId,
    });
    if (seenKeys.has(key)) {
      throw new DomainError("duplicate", "This connection already exists");
    }
    seenKeys.add(key);
  }

  const next = structuredClone(doc);
  const nextProperty = next.properties.find(
    (candidate) => candidate.id === property.id,
  );
  if (!nextProperty) throw new DomainError("not-found", MISSING);
  nextProperty.name = name;
  if (input.transitive === true) {
    nextProperty.transitive = true;
  } else {
    delete nextProperty.transitive;
  }
  applyInverse(next.properties, nextProperty, inverseId);

  const rebuilt: PropertyConnection[] = input.connections.map((row) => {
    const connection: PropertyConnection = {
      id: row.id ?? env.newId(),
      propertyId: property.id,
    };
    if (row.domainId !== undefined) connection.domainId = row.domainId;
    if (row.rangeId !== undefined) connection.rangeId = row.rangeId;
    return connection;
  });

  const merged: PropertyConnection[] = [];
  let inserted = false;
  for (const connection of next.propertyConnections) {
    if (connection.propertyId === property.id) {
      if (!inserted) {
        merged.push(...rebuilt);
        inserted = true;
      }
    } else {
      merged.push(connection);
    }
  }
  if (!inserted) merged.push(...rebuilt);
  next.propertyConnections = merged;

  const complete = rebuilt.find(
    (connection) =>
      connection.domainId !== undefined && connection.rangeId !== undefined,
  );
  let focusId: string | undefined;
  if (input.focusConnectionId !== undefined) {
    const candidate = rebuilt.find(
      (connection) => connection.id === input.focusConnectionId,
    );
    if (
      candidate &&
      candidate.domainId !== undefined &&
      candidate.rangeId !== undefined
    ) {
      focusId = candidate.id;
    }
  }
  if (focusId === undefined) focusId = complete?.id;

  return finish(doc, next, focusId, ["classes"]);
}

export function addPropertyConnection(
  doc: Document,
  input: {
    propertyId: PropertyId;
    domainId?: ClassId;
    rangeId?: ClassId;
  },
  env: CommandEnv = defaultEnv,
): CommandResult {
  const property = requireProperty(doc, input.propertyId);
  const { domainId, rangeId } = input;
  if (domainId === undefined && rangeId === undefined) {
    throw new DomainError(
      "invalid-input",
      "A class connection needs a domain, a range, or both",
    );
  }
  if (domainId !== undefined) requireClass(doc, domainId);
  if (rangeId !== undefined) requireClass(doc, rangeId);
  const key = connectionKey({
    propertyId: property.id,
    domainId,
    rangeId,
  });
  if (
    doc.propertyConnections.some(
      (connection) => connectionKey(connection) === key,
    )
  ) {
    throw new DomainError("duplicate", "This connection already exists");
  }

  const next = structuredClone(doc);
  const connectionId = env.newId();
  const connection: PropertyConnection = {
    id: connectionId,
    propertyId: property.id,
  };
  if (domainId !== undefined) connection.domainId = domainId;
  if (rangeId !== undefined) connection.rangeId = rangeId;
  next.propertyConnections.push(connection);
  return finish(doc, next, connectionId, ["classes"]);
}

export function updatePropertyConnection(
  doc: Document,
  connectionId: ConnectionId,
  patch: { domainId?: ClassId | null; rangeId?: ClassId | null },
): CommandResult {
  if (!doc.propertyConnections.some((c) => c.id === connectionId)) {
    throw new DomainError("not-found", MISSING);
  }
  const next = structuredClone(doc);
  const connection = next.propertyConnections.find(
    (candidate) => candidate.id === connectionId,
  );
  if (!connection) throw new DomainError("not-found", MISSING);

  if ("domainId" in patch && patch.domainId !== undefined) {
    if (patch.domainId === null) delete connection.domainId;
    else connection.domainId = patch.domainId;
  }
  if ("rangeId" in patch && patch.rangeId !== undefined) {
    if (patch.rangeId === null) delete connection.rangeId;
    else connection.rangeId = patch.rangeId;
  }

  if (connection.domainId === undefined && connection.rangeId === undefined) {
    throw new DomainError(
      "invalid-input",
      "A class connection needs a domain, a range, or both",
    );
  }
  if (
    connection.domainId !== undefined &&
    !doc.classes.some((candidate) => candidate.id === connection.domainId)
  ) {
    throw new DomainError("not-found", MISSING);
  }
  if (
    connection.rangeId !== undefined &&
    !doc.classes.some((candidate) => candidate.id === connection.rangeId)
  ) {
    throw new DomainError("not-found", MISSING);
  }
  const key = connectionKey(connection);
  if (
    doc.propertyConnections.some(
      (candidate) =>
        candidate.id !== connectionId && connectionKey(candidate) === key,
    )
  ) {
    throw new DomainError("duplicate", "This connection already exists");
  }
  return finish(doc, next, connectionId, ["classes"]);
}

export function swapPropertyConnection(
  doc: Document,
  connectionId: ConnectionId,
): CommandResult {
  if (!doc.propertyConnections.some((c) => c.id === connectionId)) {
    throw new DomainError("not-found", MISSING);
  }
  const next = structuredClone(doc);
  const connection = next.propertyConnections.find(
    (candidate) => candidate.id === connectionId,
  );
  if (!connection) throw new DomainError("not-found", MISSING);

  const oldDomain = connection.domainId;
  const oldRange = connection.rangeId;
  delete connection.domainId;
  delete connection.rangeId;
  if (oldRange !== undefined) connection.domainId = oldRange;
  if (oldDomain !== undefined) connection.rangeId = oldDomain;

  const key = connectionKey(connection);
  if (
    doc.propertyConnections.some(
      (candidate) =>
        candidate.id !== connectionId && connectionKey(candidate) === key,
    )
  ) {
    throw new DomainError("duplicate", "This connection already exists");
  }
  const connectionIdForCall = connection.id;
  return finish(doc, next, connectionIdForCall, ["classes"]);
}

export function setInverse(
  doc: Document,
  propertyId: PropertyId,
  inverseId: PropertyId | null,
): CommandResult {
  const property = requireProperty(doc, propertyId);
  const newInverse = inverseId ?? undefined;
  validateInverseChoice(doc.properties, property, newInverse);
  const next = structuredClone(doc);
  const nextProperty = next.properties.find(
    (candidate) => candidate.id === propertyId,
  );
  if (!nextProperty) throw new DomainError("not-found", MISSING);
  applyInverse(next.properties, nextProperty, newInverse);
  return finish(doc, next);
}

export function setTransitive(
  doc: Document,
  propertyId: PropertyId,
  value: boolean,
): CommandResult {
  requireProperty(doc, propertyId);
  const next = structuredClone(doc);
  const property = next.properties.find(
    (candidate) => candidate.id === propertyId,
  );
  if (!property) throw new DomainError("not-found", MISSING);
  if (value) property.transitive = true;
  else delete property.transitive;
  return finish(doc, next);
}

export function clearDomainClass(
  doc: Document,
  propertyId: PropertyId,
  classId: ClassId,
): CommandResult {
  requireProperty(doc, propertyId);
  const next = structuredClone(doc);
  const kept: PropertyConnection[] = [];
  for (const connection of next.propertyConnections) {
    if (
      connection.propertyId === propertyId &&
      connection.domainId === classId
    ) {
      if (connection.rangeId !== undefined) {
        delete connection.domainId;
        kept.push(connection);
      }
    } else {
      kept.push(connection);
    }
  }
  next.propertyConnections = kept;
  return finish(doc, next);
}

export function clearRangeClass(
  doc: Document,
  propertyId: PropertyId,
  classId: ClassId,
): CommandResult {
  requireProperty(doc, propertyId);
  const next = structuredClone(doc);
  const kept: PropertyConnection[] = [];
  for (const connection of next.propertyConnections) {
    if (
      connection.propertyId === propertyId &&
      connection.rangeId === classId
    ) {
      if (connection.domainId !== undefined) {
        delete connection.rangeId;
        kept.push(connection);
      }
    } else {
      kept.push(connection);
    }
  }
  next.propertyConnections = kept;
  return finish(doc, next);
}

function assertLinkKind(kind: "subclass" | "disjoint"): void {
  if (kind !== "subclass" && kind !== "disjoint") {
    throw new DomainError("invalid-input", "Invalid class link kind");
  }
}

function canonicalEndpoints(
  kind: "subclass" | "disjoint",
  sourceId: ClassId,
  targetId: ClassId,
): { sourceId: ClassId; targetId: ClassId } {
  if (kind === "disjoint" && sourceId > targetId) {
    return { sourceId: targetId, targetId: sourceId };
  }
  return { sourceId, targetId };
}

function hasSubclassPath(
  doc: Document,
  from: ClassId,
  to: ClassId,
  ignoreLinkId?: string,
): boolean {
  const visited = new Set<string>();
  const queue: ClassId[] = [from];
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (current === to) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const link of doc.classLinks) {
      if (
        link.kind !== "subclass" ||
        link.id === ignoreLinkId ||
        link.sourceId !== current ||
        visited.has(link.targetId)
      ) {
        continue;
      }
      queue.push(link.targetId);
    }
  }
  return false;
}

function validateClassLinkChange(
  doc: Document,
  input: {
    kind: "subclass" | "disjoint";
    sourceId: ClassId;
    targetId: ClassId;
    ignoreLinkId?: string;
  },
): { sourceId: ClassId; targetId: ClassId } {
  assertLinkKind(input.kind);
  if (input.sourceId === input.targetId) {
    if (input.kind === "subclass") {
      throw new DomainError(
        "invalid-input",
        "This creates a subclass cycle",
      );
    }
    throw new DomainError(
      "invalid-input",
      "A class link needs two different classes",
    );
  }
  const endpoints = canonicalEndpoints(
    input.kind,
    input.sourceId,
    input.targetId,
  );
  const duplicate = doc.classLinks.some((link) => {
    if (link.id === input.ignoreLinkId || link.kind !== input.kind) {
      return false;
    }
    if (input.kind === "subclass") {
      return (
        link.sourceId === endpoints.sourceId &&
        link.targetId === endpoints.targetId
      );
    }
    const a = link.sourceId < link.targetId ? link.sourceId : link.targetId;
    const b = link.sourceId < link.targetId ? link.targetId : link.sourceId;
    return (
      a === endpoints.sourceId &&
      b === endpoints.targetId
    );
  });
  if (duplicate) {
    throw new DomainError(
      "duplicate",
      input.kind === "subclass"
        ? "This subclass link already exists"
        : "This disjoint link already exists",
    );
  }
  if (
    input.kind === "subclass" &&
    hasSubclassPath(doc, endpoints.targetId, endpoints.sourceId, input.ignoreLinkId)
  ) {
    throw new DomainError(
      "invalid-input",
      "This creates a subclass cycle",
    );
  }
  return endpoints;
}

export function createClassLink(
  doc: Document,
  input: {
    kind: "subclass" | "disjoint";
    sourceId: ClassId;
    target:
      | { kind: "existing"; id: ClassId }
      | { kind: "new"; name: string; at: Point };
  },
  env: CommandEnv = defaultEnv,
): CommandResult {
  assertLinkKind(input.kind);
  requireClass(doc, input.sourceId);

  if (input.target.kind === "existing") {
    requireClass(doc, input.target.id);
    const endpoints = validateClassLinkChange(doc, {
      kind: input.kind,
      sourceId: input.sourceId,
      targetId: input.target.id,
    });
    const next = structuredClone(doc);
    const linkId = env.newId();
    next.classLinks.push({
      id: linkId,
      kind: input.kind,
      sourceId: endpoints.sourceId,
      targetId: endpoints.targetId,
    });
    return finish(doc, next, linkId, ["classes"]);
  }

  const newName = requireName(input.target.name);
  assertAvailableName(doc, newName);
  const spot = freeSpot(doc.positions, input.target.at);
  const next = structuredClone(doc);
  const targetId = env.newId();
  next.classes.push({ id: targetId, name: newName });
  next.positions.push({ nodeId: targetId, x: spot.x, y: spot.y });
  const endpoints = canonicalEndpoints(input.kind, input.sourceId, targetId);
  if (endpoints.sourceId === endpoints.targetId) {
    throw new DomainError(
      "invalid-input",
      input.kind === "subclass"
        ? "This creates a subclass cycle"
        : "A class link needs two different classes",
    );
  }
  const linkId = env.newId();
  next.classLinks.push({
    id: linkId,
    kind: input.kind,
    sourceId: endpoints.sourceId,
    targetId: endpoints.targetId,
  });
  return finish(doc, next, linkId, ["classes"]);
}

export function addClassLink(
  doc: Document,
  input: {
    kind: "subclass" | "disjoint";
    sourceId: ClassId;
    targetId: ClassId;
  },
  env: CommandEnv = defaultEnv,
): CommandResult {
  return createClassLink(
    doc,
    {
      kind: input.kind,
      sourceId: input.sourceId,
      target: { kind: "existing", id: input.targetId },
    },
    env,
  );
}

export function updateClassLink(
  doc: Document,
  linkId: string,
  input: {
    kind: "subclass" | "disjoint";
    sourceId: ClassId;
    targetId: ClassId;
  },
): CommandResult {
  const link = doc.classLinks.find((candidate) => candidate.id === linkId);
  if (!link) throw new DomainError("not-found", MISSING);
  assertLinkKind(input.kind);
  requireClass(doc, input.sourceId);
  requireClass(doc, input.targetId);
  const endpoints = validateClassLinkChange(doc, {
    kind: input.kind,
    sourceId: input.sourceId,
    targetId: input.targetId,
    ignoreLinkId: linkId,
  });
  const next = structuredClone(doc);
  const nextLink = next.classLinks.find((candidate) => candidate.id === linkId);
  if (!nextLink) throw new DomainError("not-found", MISSING);
  nextLink.kind = input.kind;
  nextLink.sourceId = endpoints.sourceId;
  nextLink.targetId = endpoints.targetId;
  return finish(doc, next, linkId, ["classes"]);
}

export function addMembership(
  doc: Document,
  input: { individualId: IndividualId; classId: ClassId },
  env: CommandEnv = defaultEnv,
): CommandResult {
  requireIndividual(doc, input.individualId);
  requireClass(doc, input.classId);
  const duplicate = doc.memberships.some(
    (membership) =>
      membership.individualId === input.individualId &&
      membership.classId === input.classId,
  );
  if (duplicate) {
    throw new DomainError("duplicate", "This membership already exists");
  }
  const next = structuredClone(doc);
  const id = env.newId();
  next.memberships.push({
    id,
    individualId: input.individualId,
    classId: input.classId,
  });
  return finish(doc, next, id, ["classes", "individuals"]);
}

export function updateMembership(
  doc: Document,
  membershipId: string,
  input: { individualId: IndividualId; classId: ClassId },
): CommandResult {
  if (!doc.memberships.some((m) => m.id === membershipId)) {
    throw new DomainError("not-found", MISSING);
  }
  requireIndividual(doc, input.individualId);
  requireClass(doc, input.classId);
  const duplicate = doc.memberships.some(
    (membership) =>
      membership.id !== membershipId &&
      membership.individualId === input.individualId &&
      membership.classId === input.classId,
  );
  if (duplicate) {
    throw new DomainError("duplicate", "This membership already exists");
  }
  const next = structuredClone(doc);
  const membership = next.memberships.find((m) => m.id === membershipId);
  if (!membership) throw new DomainError("not-found", MISSING);
  membership.individualId = input.individualId;
  membership.classId = input.classId;
  return finish(doc, next, membershipId, ["classes", "individuals"]);
}

export function addAssertion(
  doc: Document,
  input: {
    subjectId: IndividualId;
    propertyId: PropertyId;
    objectId: IndividualId;
  },
  env: CommandEnv = defaultEnv,
): CommandResult {
  requireIndividual(doc, input.subjectId);
  requireProperty(doc, input.propertyId);
  requireIndividual(doc, input.objectId);
  const duplicate = doc.assertions.some(
    (assertion) =>
      assertion.subjectId === input.subjectId &&
      assertion.propertyId === input.propertyId &&
      assertion.objectId === input.objectId,
  );
  if (duplicate) {
    throw new DomainError("duplicate", "This fact already exists");
  }
  const next = structuredClone(doc);
  const id = env.newId();
  next.assertions.push({
    id,
    subjectId: input.subjectId,
    propertyId: input.propertyId,
    objectId: input.objectId,
  });
  return finish(doc, next, id, ["individuals"]);
}

export function updateAssertion(
  doc: Document,
  assertionId: string,
  input: {
    subjectId: IndividualId;
    propertyId: PropertyId;
    objectId: IndividualId;
  },
): CommandResult {
  if (!doc.assertions.some((a) => a.id === assertionId)) {
    throw new DomainError("not-found", MISSING);
  }
  requireIndividual(doc, input.subjectId);
  requireProperty(doc, input.propertyId);
  requireIndividual(doc, input.objectId);
  const duplicate = doc.assertions.some(
    (assertion) =>
      assertion.id !== assertionId &&
      assertion.subjectId === input.subjectId &&
      assertion.propertyId === input.propertyId &&
      assertion.objectId === input.objectId,
  );
  if (duplicate) {
    throw new DomainError("duplicate", "This fact already exists");
  }
  const next = structuredClone(doc);
  const assertion = next.assertions.find((a) => a.id === assertionId);
  if (!assertion) throw new DomainError("not-found", MISSING);
  assertion.subjectId = input.subjectId;
  assertion.propertyId = input.propertyId;
  assertion.objectId = input.objectId;
  return finish(doc, next, assertionId, ["individuals"]);
}

export function remove(
  doc: Document,
  target: RemovalTarget,
): CommandResult {
  const { next } = planRemoval(doc, target);
  return { doc: next };
}

export function removeClass(
  doc: Document,
  classId: ClassId,
): CommandResult {
  return remove(doc, { kind: "class", id: classId });
}

export function removeIndividual(
  doc: Document,
  individualId: IndividualId,
): CommandResult {
  return remove(doc, { kind: "individual", id: individualId });
}

export function removeProperty(
  doc: Document,
  propertyId: PropertyId,
): CommandResult {
  return remove(doc, { kind: "property", id: propertyId });
}

export function removeConnection(
  doc: Document,
  input: { connectionId: ConnectionId; alsoDeleteProperty?: boolean },
): CommandResult {
  return remove(doc, {
    kind: "connection",
    id: input.connectionId,
    ...(input.alsoDeleteProperty !== undefined
      ? { alsoDeleteProperty: input.alsoDeleteProperty }
      : {}),
  });
}

export function removePropertyConnection(
  doc: Document,
  connectionId: ConnectionId,
): CommandResult {
  return removeConnection(doc, { connectionId });
}

export function removeClassLink(
  doc: Document,
  linkId: string,
): CommandResult {
  return remove(doc, { kind: "classLink", id: linkId });
}

export function removeMembership(
  doc: Document,
  membershipId: string,
): CommandResult {
  return remove(doc, { kind: "membership", id: membershipId });
}

export function removeAssertion(
  doc: Document,
  assertionId: string,
): CommandResult {
  return remove(doc, { kind: "assertion", id: assertionId });
}
