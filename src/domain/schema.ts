import { cleanName, isReservedPropertyName } from "./names";
import { connectionKey } from "./queries";
import type { Document } from "./types";

export type IssueCode =
  | "shape"
  | "schema"
  | "id"
  | "name"
  | "reserved"
  | "reference"
  | "duplicate"
  | "cycle"
  | "inverse"
  | "position"
  | "connection";

export type Issue = { path: string; code: IssueCode; message: string };

export class ValidationError extends Error {
  readonly issues: Issue[];

  constructor(issues: Issue[]) {
    super(
      issues.length === 1
        ? issues[0].message
        : issues.map((issue) => issue.message).join("; ") || "Invalid document",
    );
    this.name = "ValidationError";
    this.issues = issues;
  }
}

type Loose = Record<string, unknown>;
type Push = (path: string, code: IssueCode, message: string) => void;

const DOCUMENT_KEYS = [
  "schemaVersion",
  "id",
  "name",
  "classes",
  "individuals",
  "properties",
  "propertyConnections",
  "classLinks",
  "memberships",
  "assertions",
  "positions",
] as const;

function isObject(value: unknown): value is Loose {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reportUnknownKeys(
  record: Loose,
  allowed: readonly string[],
  path: string,
  push: Push,
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      push(`${path}.${key}`, "shape", `Unknown field "${key}"`);
    }
  }
}

function stringField(
  record: Loose,
  field: string,
  path: string,
  push: Push,
): string | undefined {
  const value = record[field];
  if (typeof value !== "string") {
    push(`${path}.${field}`, "shape", `Expected a string for ${field}`);
    return undefined;
  }
  return value;
}

function optionalStringField(
  record: Loose,
  field: string,
  path: string,
  push: Push,
): string | undefined {
  const value = record[field];
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    push(`${path}.${field}`, "shape", `Expected a string for ${field}`);
    return undefined;
  }
  return value;
}

function optionalBooleanField(
  record: Loose,
  field: string,
  path: string,
  push: Push,
): boolean | undefined {
  const value = record[field];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    push(`${path}.${field}`, "shape", `Expected a boolean for ${field}`);
    return undefined;
  }
  return value;
}

function numberField(
  record: Loose,
  field: string,
  path: string,
  push: Push,
): number | undefined {
  const value = record[field];
  if (typeof value !== "number") {
    push(`${path}.${field}`, "shape", `Expected a number for ${field}`);
    return undefined;
  }
  return value;
}

function linkKindField(
  record: Loose,
  path: string,
  push: Push,
): "subclass" | "disjoint" | undefined {
  const value = record.kind;
  if (value !== "subclass" && value !== "disjoint") {
    push(`${path}.kind`, "shape", 'Expected "subclass" or "disjoint"');
    return undefined;
  }
  return value;
}

type LooseClass = { id?: string; name?: string };
type LooseIndividual = { id?: string; name?: string };
type LooseProperty = {
  id?: string;
  name?: string;
  transitive?: boolean;
  inverseOfId?: string;
};
type LooseConnection = {
  id?: string;
  propertyId?: string;
  domainId?: string;
  rangeId?: string;
};
type LooseLink = {
  id?: string;
  kind?: "subclass" | "disjoint";
  sourceId?: string;
  targetId?: string;
};
type LooseMembership = {
  id?: string;
  individualId?: string;
  classId?: string;
};
type LooseAssertion = {
  id?: string;
  subjectId?: string;
  propertyId?: string;
  objectId?: string;
};
type LoosePosition = {
  nodeId?: string;
  x?: number;
  y?: number;
};

export function validationIssues(input: unknown): Issue[] {
  const issues: Issue[] = [];
  const push: Push = (path, code, message) => {
    issues.push({ path, code, message });
  };

  if (!isObject(input)) {
    push("document", "shape", "Expected a document object");
    return issues;
  }

  const doc = input;
  for (const key of Object.keys(doc)) {
    if (!(DOCUMENT_KEYS as readonly string[]).includes(key)) {
      push(key, "shape", `Unknown field "${key}"`);
    }
  }

  if (doc.schemaVersion !== 5) {
    push("schemaVersion", "schema", "Unsupported schema version; expected 5");
  }
  if (typeof doc.id !== "string") {
    push("id", "shape", "Expected a string for id");
  } else if (doc.id.length === 0) {
    push("id", "id", "Document ID is required");
  }
  if (typeof doc.name !== "string") {
    push("name", "shape", "Expected a string for name");
  } else if (cleanName(doc.name).length === 0) {
    push("name", "name", "Document name is required");
  }

  const getList = (key: string): unknown[] => {
    const value = doc[key];
    if (!Array.isArray(value)) {
      push(key, "shape", `Expected ${key} to be an array`);
      return [];
    }
    return value;
  };

  // 1. Shape of every record.
  const classes: (LooseClass | null)[] = getList("classes").map(
    (raw, index) => {
      const path = `classes[${index}]`;
      if (!isObject(raw)) {
        push(path, "shape", "Expected an object");
        return null;
      }
      reportUnknownKeys(raw, ["id", "name"], path, push);
      return {
        id: stringField(raw, "id", path, push),
        name: stringField(raw, "name", path, push),
      };
    },
  );

  const individuals: (LooseIndividual | null)[] = getList(
    "individuals",
  ).map((raw, index) => {
    const path = `individuals[${index}]`;
    if (!isObject(raw)) {
      push(path, "shape", "Expected an object");
      return null;
    }
    reportUnknownKeys(raw, ["id", "name"], path, push);
    return {
      id: stringField(raw, "id", path, push),
      name: stringField(raw, "name", path, push),
    };
  });

  const properties: (LooseProperty | null)[] = getList("properties").map(
    (raw, index) => {
      const path = `properties[${index}]`;
      if (!isObject(raw)) {
        push(path, "shape", "Expected an object");
        return null;
      }
      reportUnknownKeys(
        raw,
        ["id", "name", "transitive", "inverseOfId"],
        path,
        push,
      );
      return {
        id: stringField(raw, "id", path, push),
        name: stringField(raw, "name", path, push),
        transitive: optionalBooleanField(raw, "transitive", path, push),
        inverseOfId: optionalStringField(raw, "inverseOfId", path, push),
      };
    },
  );

  const connections: (LooseConnection | null)[] = getList(
    "propertyConnections",
  ).map((raw, index) => {
    const path = `propertyConnections[${index}]`;
    if (!isObject(raw)) {
      push(path, "shape", "Expected an object");
      return null;
    }
    reportUnknownKeys(
      raw,
      ["id", "propertyId", "domainId", "rangeId"],
      path,
      push,
    );
    return {
      id: stringField(raw, "id", path, push),
      propertyId: stringField(raw, "propertyId", path, push),
      domainId: optionalStringField(raw, "domainId", path, push),
      rangeId: optionalStringField(raw, "rangeId", path, push),
    };
  });

  const classLinks: (LooseLink | null)[] = getList("classLinks").map(
    (raw, index) => {
      const path = `classLinks[${index}]`;
      if (!isObject(raw)) {
        push(path, "shape", "Expected an object");
        return null;
      }
      reportUnknownKeys(
        raw,
        ["id", "kind", "sourceId", "targetId"],
        path,
        push,
      );
      return {
        id: stringField(raw, "id", path, push),
        kind: linkKindField(raw, path, push),
        sourceId: stringField(raw, "sourceId", path, push),
        targetId: stringField(raw, "targetId", path, push),
      };
    },
  );

  const memberships: (LooseMembership | null)[] = getList("memberships").map(
    (raw, index) => {
      const path = `memberships[${index}]`;
      if (!isObject(raw)) {
        push(path, "shape", "Expected an object");
        return null;
      }
      reportUnknownKeys(raw, ["id", "individualId", "classId"], path, push);
      return {
        id: stringField(raw, "id", path, push),
        individualId: stringField(raw, "individualId", path, push),
        classId: stringField(raw, "classId", path, push),
      };
    },
  );

  const assertions: (LooseAssertion | null)[] = getList("assertions").map(
    (raw, index) => {
      const path = `assertions[${index}]`;
      if (!isObject(raw)) {
        push(path, "shape", "Expected an object");
        return null;
      }
      reportUnknownKeys(
        raw,
        ["id", "subjectId", "propertyId", "objectId"],
        path,
        push,
      );
      return {
        id: stringField(raw, "id", path, push),
        subjectId: stringField(raw, "subjectId", path, push),
        propertyId: stringField(raw, "propertyId", path, push),
        objectId: stringField(raw, "objectId", path, push),
      };
    },
  );

  const positions: (LoosePosition | null)[] = getList("positions").map(
    (raw, index) => {
      const path = `positions[${index}]`;
      if (!isObject(raw)) {
        push(path, "shape", "Expected an object");
        return null;
      }
      reportUnknownKeys(raw, ["nodeId", "x", "y"], path, push);
      return {
        nodeId: stringField(raw, "nodeId", path, push),
        x: numberField(raw, "x", path, push),
        y: numberField(raw, "y", path, push),
      };
    },
  );

  // 2. IDs: non-empty and unique across every record collection.
  const seenIds = new Map<string, string>();
  const checkRecordId = (id: string | undefined, basePath: string) => {
    if (id === undefined) return;
    if (id.length === 0) {
      push(`${basePath}.id`, "id", "ID is required");
      return;
    }
    if (seenIds.has(id)) {
      push(`${basePath}.id`, "id", `Duplicate ID "${id}"`);
    } else {
      seenIds.set(id, basePath);
    }
  };
  classes.forEach((record, index) => {
    if (record) checkRecordId(record.id, `classes[${index}]`);
  });
  individuals.forEach((record, index) => {
    if (record) checkRecordId(record.id, `individuals[${index}]`);
  });
  properties.forEach((record, index) => {
    if (record) checkRecordId(record.id, `properties[${index}]`);
  });
  connections.forEach((record, index) => {
    if (record) checkRecordId(record.id, `propertyConnections[${index}]`);
  });
  classLinks.forEach((record, index) => {
    if (record) checkRecordId(record.id, `classLinks[${index}]`);
  });
  memberships.forEach((record, index) => {
    if (record) checkRecordId(record.id, `memberships[${index}]`);
  });
  assertions.forEach((record, index) => {
    if (record) checkRecordId(record.id, `assertions[${index}]`);
  });

  // 3. Names: normalized, non-empty, shared namespace, reserved words.
  const seenNames = new Map<string, string>();
  const checkName = (
    name: string | undefined,
    basePath: string,
    property: boolean,
  ) => {
    if (name === undefined) return;
    const cleaned = cleanName(name);
    if (cleaned.length === 0) {
      push(`${basePath}.name`, "name", "Enter a name");
      return;
    }
    if (name !== cleaned) {
      push(
        `${basePath}.name`,
        "name",
        "Name must be trimmed and normalized",
      );
    }
    if (property && isReservedPropertyName(cleaned)) {
      push(
        `${basePath}.name`,
        "reserved",
        `"${cleaned}" is a reserved property name`,
      );
    }
    if (seenNames.has(cleaned)) {
      push(`${basePath}.name`, "name", `${cleaned} already exists`);
    } else {
      seenNames.set(cleaned, basePath);
    }
  };
  classes.forEach((record, index) => {
    if (record) checkName(record.name, `classes[${index}]`, false);
  });
  individuals.forEach((record, index) => {
    if (record) checkName(record.name, `individuals[${index}]`, false);
  });
  properties.forEach((record, index) => {
    if (record) checkName(record.name, `properties[${index}]`, true);
  });

  const classIds = new Set<string>();
  for (const record of classes) {
    if (record?.id) classIds.add(record.id);
  }
  const individualIds = new Set<string>();
  for (const record of individuals) {
    if (record?.id) individualIds.add(record.id);
  }
  const propertyIds = new Set<string>();
  for (const record of properties) {
    if (record?.id) propertyIds.add(record.id);
  }

  // 4. Properties: symmetric, non-self inverse links.
  properties.forEach((property, index) => {
    if (!property || property.inverseOfId === undefined) return;
    const path = `properties[${index}].inverseOfId`;
    if (property.id !== undefined && property.inverseOfId === property.id) {
      push(
        path,
        "inverse",
        "A property cannot be its own inverse",
      );
      return;
    }
    const target = properties.find(
      (candidate) => candidate?.id === property.inverseOfId,
    );
    if (!target) {
      push(path, "reference", "Unknown inverse property");
      return;
    }
    if (property.id !== undefined && target.inverseOfId !== property.id) {
      push(
        path,
        "inverse",
        `Inverse of "${target.name ?? target.id}" is not symmetric`,
      );
    }
  });

  // 5. Connections: references, at least one side, duplicate keys.
  const seenConnections = new Set<string>();
  connections.forEach((connection, index) => {
    if (!connection) return;
    const path = `propertyConnections[${index}]`;
    if (
      connection.propertyId !== undefined &&
      !propertyIds.has(connection.propertyId)
    ) {
      push(
        `${path}.propertyId`,
        "reference",
        "Unknown property in connection",
      );
    }
    if (
      connection.domainId !== undefined &&
      !classIds.has(connection.domainId)
    ) {
      push(`${path}.domainId`, "reference", "Unknown class in connection");
    }
    if (
      connection.rangeId !== undefined &&
      !classIds.has(connection.rangeId)
    ) {
      push(`${path}.rangeId`, "reference", "Unknown class in connection");
    }
    if (
      connection.domainId === undefined &&
      connection.rangeId === undefined
    ) {
      push(
        path,
        "connection",
        "A class connection needs a domain, a range, or both",
      );
    }
    if (connection.propertyId !== undefined) {
      const key = connectionKey({
        propertyId: connection.propertyId,
        domainId: connection.domainId,
        rangeId: connection.rangeId,
      });
      if (seenConnections.has(key)) {
        push(path, "duplicate", "This class connection already exists");
      } else {
        seenConnections.add(key);
      }
    }
  });

  // 6. Class links: references, self links, canonical disjoint, duplicates, cycles.
  const seenLinks = new Set<string>();
  const parents = new Map<string, { parent: string; index: number }[]>();
  classLinks.forEach((link, index) => {
    if (!link) return;
    const path = `classLinks[${index}]`;
    const { sourceId, targetId, kind } = link;
    if (sourceId !== undefined && !classIds.has(sourceId)) {
      push(`${path}.sourceId`, "reference", "Unknown class in class link");
    }
    if (targetId !== undefined && !classIds.has(targetId)) {
      push(`${path}.targetId`, "reference", "Unknown class in class link");
    }
    if (sourceId === undefined || targetId === undefined || kind === undefined) {
      return;
    }
    if (sourceId === targetId) {
      if (kind === "subclass") {
        push(path, "cycle", "This creates a subclass cycle");
      } else {
        push(path, "reference", "A class link needs two different classes");
      }
      return;
    }
    if (kind === "disjoint") {
      if (!(sourceId < targetId)) {
        push(
          path,
          "reference",
          "Disjoint links must be stored in canonical order",
        );
      }
      const key = `disjoint:${[sourceId, targetId].sort().join("\u0000")}`;
      if (seenLinks.has(key)) {
        push(path, "duplicate", "This disjoint link already exists");
      } else {
        seenLinks.add(key);
      }
    } else {
      const key = `subclass:${sourceId}\u0000${targetId}`;
      if (seenLinks.has(key)) {
        push(path, "duplicate", "This subclass link already exists");
      } else {
        seenLinks.add(key);
      }
      if (classIds.has(sourceId) && classIds.has(targetId)) {
        const list = parents.get(sourceId) ?? [];
        list.push({ parent: targetId, index });
        parents.set(sourceId, list);
      }
    }
  });

  const state = new Map<string, 0 | 1 | 2>();
  const visit = (id: string) => {
    state.set(id, 1);
    for (const edge of parents.get(id) ?? []) {
      const nextState = state.get(edge.parent) ?? 0;
      if (nextState === 1) {
        push(
          `classLinks[${edge.index}]`,
          "cycle",
          "This creates a subclass cycle",
        );
      } else if (nextState === 0) {
        visit(edge.parent);
      }
    }
    state.set(id, 2);
  };
  for (const id of classIds) {
    if ((state.get(id) ?? 0) === 0) visit(id);
  }

  // 7. Memberships and assertions: references and duplicates.
  const seenMemberships = new Set<string>();
  memberships.forEach((membership, index) => {
    if (!membership) return;
    const path = `memberships[${index}]`;
    if (
      membership.individualId !== undefined &&
      !individualIds.has(membership.individualId)
    ) {
      push(
        `${path}.individualId`,
        "reference",
        "Unknown individual in membership",
      );
    }
    if (
      membership.classId !== undefined &&
      !classIds.has(membership.classId)
    ) {
      push(`${path}.classId`, "reference", "Unknown class in membership");
    }
    if (
      membership.individualId !== undefined &&
      membership.classId !== undefined
    ) {
      const key = JSON.stringify([
        membership.individualId,
        membership.classId,
      ]);
      if (seenMemberships.has(key)) {
        push(path, "duplicate", "This membership already exists");
      } else {
        seenMemberships.add(key);
      }
    }
  });

  const seenAssertions = new Set<string>();
  assertions.forEach((assertion, index) => {
    if (!assertion) return;
    const path = `assertions[${index}]`;
    if (
      assertion.subjectId !== undefined &&
      !individualIds.has(assertion.subjectId)
    ) {
      push(
        `${path}.subjectId`,
        "reference",
        "Unknown individual in assertion",
      );
    }
    if (
      assertion.propertyId !== undefined &&
      !propertyIds.has(assertion.propertyId)
    ) {
      push(
        `${path}.propertyId`,
        "reference",
        "Unknown property in assertion",
      );
    }
    if (
      assertion.objectId !== undefined &&
      !individualIds.has(assertion.objectId)
    ) {
      push(
        `${path}.objectId`,
        "reference",
        "Unknown individual in assertion",
      );
    }
    if (
      assertion.subjectId !== undefined &&
      assertion.propertyId !== undefined &&
      assertion.objectId !== undefined
    ) {
      const key = JSON.stringify([
        assertion.subjectId,
        assertion.propertyId,
        assertion.objectId,
      ]);
      if (seenAssertions.has(key)) {
        push(path, "duplicate", "This fact already exists");
      } else {
        seenAssertions.add(key);
      }
    }
  });

  // 8. Positions: one finite position for every class and individual.
  const expectedPositions = new Map<string, string>();
  classes.forEach((record) => {
    if (record?.id) expectedPositions.set(record.id, record.name ?? record.id);
  });
  individuals.forEach((record) => {
    if (record?.id) expectedPositions.set(record.id, record.name ?? record.id);
  });
  const seenPositions = new Set<string>();
  positions.forEach((position, index) => {
    if (!position) return;
    const path = `positions[${index}]`;
    if (position.nodeId !== undefined) {
      if (!expectedPositions.has(position.nodeId)) {
        push(`${path}.nodeId`, "position", "Position is for an unknown node");
      } else if (seenPositions.has(position.nodeId)) {
        push(
          `${path}.nodeId`,
          "position",
          "Duplicate position for this node",
        );
      } else {
        seenPositions.add(position.nodeId);
      }
    }
    if (position.x !== undefined && !Number.isFinite(position.x)) {
      push(
        `${path}.x`,
        "position",
        "Position coordinates must be finite numbers",
      );
    }
    if (position.y !== undefined && !Number.isFinite(position.y)) {
      push(
        `${path}.y`,
        "position",
        "Position coordinates must be finite numbers",
      );
    }
  });
  for (const [nodeId, name] of expectedPositions) {
    if (!seenPositions.has(nodeId)) {
      push("positions", "position", `Missing position for ${name}`);
    }
  }

  return issues;
}

export function validateDocument(input: unknown): Document {
  const issues = validationIssues(input);
  if (issues.length > 0) throw new ValidationError(issues);
  return input as Document;
}

export function assertValid(input: unknown): asserts input is Document {
  validateDocument(input);
}
