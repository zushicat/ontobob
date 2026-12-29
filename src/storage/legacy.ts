import { cleanName, isReservedPropertyName } from "../domain/names";
import { freeSpot, gridPosition } from "../domain/placement";
import {
  ValidationError,
  validateDocument,
} from "../domain/schema";
import type { IssueCode } from "../domain/schema";
import type {
  Assertion,
  ClassLink,
  Document,
  Membership,
  Position,
  PropertyConnection,
  PropertyRecord,
} from "../domain/types";
import type { DecodeOptions } from "./codec";
import { ImportError } from "./errors";

export type ConversionResult = { doc: Document; warnings: string[] };

type Loose = Record<string, unknown>;

const isPlainObject = (value: unknown): value is Loose =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value);

const issue = (
  path: string,
  message: string,
  code: IssueCode = "shape",
): ImportError => new ImportError([{ path, code, message }]);

const joinPath = (base: string, key: string): string =>
  base ? `${base}.${key}` : key;

function assertKnownKeys(
  object: Loose,
  path: string,
  allowed: string[],
): void {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) {
      throw issue(
        joinPath(path, key),
        `Unknown field "${key}"`,
      );
    }
  }
}

function expectObject(
  value: unknown,
  path: string,
  allowed: string[],
  required: string[] = [],
): Loose {
  if (!isPlainObject(value)) {
    throw issue(path, "Expected an object");
  }
  assertKnownKeys(value, path, allowed);
  for (const key of required) {
    if (!(key in value)) {
      throw issue(joinPath(path, key), `Missing field "${key}"`);
    }
  }
  return value;
}

function expectArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    throw issue(path, "Expected an array");
  }
  return value;
}

function expectString(value: unknown, path: string): string {
  if (typeof value !== "string") {
    throw issue(path, "Expected a string");
  }
  return value;
}

function expectStringField(
  object: Loose,
  path: string,
  key: string,
): string {
  return expectString(object[key], joinPath(path, key));
}

function optionalString(
  object: Loose,
  path: string,
  key: string,
): string | undefined {
  if (object[key] === undefined) return undefined;
  return expectString(object[key], joinPath(path, key));
}

function optionalBoolean(
  object: Loose,
  path: string,
  key: string,
): boolean | undefined {
  if (object[key] === undefined) return undefined;
  if (typeof object[key] !== "boolean") {
    throw issue(joinPath(path, key), "Expected a boolean");
  }
  return object[key];
}

type InverseRecord = {
  id: string;
  name: string;
  index: number;
  inverseOfId?: string;
};

function resolveInversePairs(
  records: InverseRecord[],
  pathFor: (record: InverseRecord) => string,
): { pairs: Map<string, string>; warnings: string[] } {
  const byId = new Map(records.map((record) => [record.id, record]));
  for (const record of records) {
    if (record.inverseOfId === undefined) continue;
    const target = byId.get(record.inverseOfId);
    if (!target) {
      throw issue(
        pathFor(record),
        `Unknown inverse property "${record.inverseOfId}"`,
        "inverse",
      );
    }
    if (target.id === record.id) {
      throw issue(
        pathFor(record),
        `Property "${record.name}" cannot be its own inverse`,
        "inverse",
      );
    }
  }

  const neighbors = new Map<string, Set<string>>();
  for (const record of records) {
    if (record.inverseOfId === undefined) continue;
    const target = record.inverseOfId;
    const outgoing = neighbors.get(record.id) ?? new Set<string>();
    outgoing.add(target);
    neighbors.set(record.id, outgoing);
    const incoming = neighbors.get(target) ?? new Set<string>();
    incoming.add(record.id);
    neighbors.set(target, incoming);
  }
  for (const record of records) {
    const linked = neighbors.get(record.id);
    if (linked && linked.size > 1) {
      throw issue(
        pathFor(record),
        `Conflicting inverse links for "${record.name}"`,
        "inverse",
      );
    }
  }

  const pairs = new Map<string, string>();
  const warnings: string[] = [];
  const processed = new Set<string>();
  for (const record of records) {
    if (
      record.inverseOfId === undefined ||
      processed.has(record.id)
    ) {
      continue;
    }
    const target = byId.get(record.inverseOfId)!;
    processed.add(record.id);
    processed.add(target.id);
    pairs.set(record.id, target.id);
    pairs.set(target.id, record.id);
    if (target.inverseOfId !== record.id) {
      warnings.push(
        `Normalized inverse link: ${record.name} ↔ ${target.name}`,
      );
    }
  }
  return { pairs, warnings };
}

function validated(
  candidate: Document,
  warnings: string[],
): ConversionResult {
  try {
    return { doc: validateDocument(candidate), warnings };
  } catch (error) {
    if (error instanceof ValidationError) {
      throw new ImportError(error.issues);
    }
    throw error;
  }
}

type V4Property = {
  id: string;
  name: string;
  index: number;
  domainId?: string;
  rangeId?: string;
  inverseOfId?: string;
  transitive?: boolean;
};

type V4Link = {
  id: string;
  kind: "subclass" | "disjoint";
  sourceId: string;
  targetId: string;
};

function parseV4(input: unknown) {
  const root = expectObject(
    input,
    "",
    [
      "schemaVersion",
      "id",
      "name",
      "classes",
      "individuals",
      "properties",
      "classLinks",
      "memberships",
      "assertions",
      "positions",
    ],
    [
      "schemaVersion",
      "id",
      "name",
      "classes",
      "individuals",
      "properties",
      "classLinks",
      "memberships",
      "assertions",
      "positions",
    ],
  );
  if (root.schemaVersion !== 4) {
    throw issue(
      "schemaVersion",
      "Unsupported graph version",
      "schema",
    );
  }
  const id = expectStringField(root, "", "id");
  const name = expectStringField(root, "", "name");
  const rawClasses = expectArray(root.classes, "classes");
  const rawIndividuals = expectArray(root.individuals, "individuals");

  const parseNamed = (
    rawList: unknown[],
    basePath: string,
  ) =>
    rawList.map((raw, index) => {
      const path = `${basePath}[${index}]`;
      const object = expectObject(
        raw,
        path,
        ["id", "name"],
        ["id", "name"],
      );
      return {
        id: expectStringField(object, path, "id"),
        name: expectStringField(object, path, "name"),
      };
    });

  const classes = parseNamed(rawClasses, "classes");
  const individuals = parseNamed(rawIndividuals, "individuals");

  const rawProperties = expectArray(root.properties, "properties");
  const properties: V4Property[] = rawProperties.map(
    (raw, index) => {
      const path = `properties[${index}]`;
      const object = expectObject(
        raw,
        path,
        [
          "id",
          "name",
          "domainId",
          "rangeId",
          "inverseOfId",
          "transitive",
        ],
        ["id", "name"],
      );
      return {
        id: expectStringField(object, path, "id"),
        name: expectStringField(object, path, "name"),
        index,
        domainId: optionalString(object, path, "domainId"),
        rangeId: optionalString(object, path, "rangeId"),
        inverseOfId: optionalString(
          object,
          path,
          "inverseOfId",
        ),
        transitive: optionalBoolean(object, path, "transitive"),
      };
    },
  );

  const rawLinks = expectArray(root.classLinks, "classLinks");
  const classLinks: V4Link[] = rawLinks.map((raw, index) => {
    const path = `classLinks[${index}]`;
    const object = expectObject(
      raw,
      path,
      ["id", "kind", "sourceId", "targetId"],
      ["id", "kind", "sourceId", "targetId"],
    );
    const kind = expectStringField(object, path, "kind");
    if (kind !== "subclass" && kind !== "disjoint") {
      throw issue(
        `${path}.kind`,
        'Expected "subclass" or "disjoint"',
      );
    }
    return {
      id: expectStringField(object, path, "id"),
      kind,
      sourceId: expectStringField(object, path, "sourceId"),
      targetId: expectStringField(object, path, "targetId"),
    };
  });

  const rawMemberships = expectArray(
    root.memberships,
    "memberships",
  );
  const memberships: Membership[] = rawMemberships.map(
    (raw, index) => {
      const path = `memberships[${index}]`;
      const object = expectObject(
        raw,
        path,
        ["id", "individualId", "classId"],
        ["id", "individualId", "classId"],
      );
      return {
        id: expectStringField(object, path, "id"),
        individualId: expectStringField(
          object,
          path,
          "individualId",
        ),
        classId: expectStringField(object, path, "classId"),
      };
    },
  );

  const rawAssertions = expectArray(root.assertions, "assertions");
  const assertions: Assertion[] = rawAssertions.map(
    (raw, index) => {
      const path = `assertions[${index}]`;
      const object = expectObject(
        raw,
        path,
        ["id", "subjectId", "propertyId", "objectId"],
        ["id", "subjectId", "propertyId", "objectId"],
      );
      return {
        id: expectStringField(object, path, "id"),
        subjectId: expectStringField(
          object,
          path,
          "subjectId",
        ),
        propertyId: expectStringField(
          object,
          path,
          "propertyId",
        ),
        objectId: expectStringField(object, path, "objectId"),
      };
    },
  );

  const positions = expectArray(root.positions, "positions");

  return {
    id,
    name,
    classes,
    individuals,
    properties,
    classLinks,
    memberships,
    assertions,
    positions,
  };
}

export function convertV4(
  input: unknown,
  options?: DecodeOptions,
): ConversionResult {
  const parsed = parseV4(input);
  const newId = options?.newId ?? (() => crypto.randomUUID());
  const warnings: string[] = [];

  const inverse = resolveInversePairs(
    parsed.properties.map((property) => ({
      id: property.id,
      name: property.name,
      index: property.index,
      inverseOfId: property.inverseOfId,
    })),
    (record) => `properties[${record.index}].inverseOfId`,
  );
  warnings.push(...inverse.warnings);

  const properties: PropertyRecord[] = parsed.properties.map(
    (property) => {
      const record: PropertyRecord = {
        id: property.id,
        name: property.name,
      };
      if (property.transitive === true) record.transitive = true;
      const partner = inverse.pairs.get(property.id);
      if (partner !== undefined) record.inverseOfId = partner;
      return record;
    },
  );

  const propertyConnections: PropertyConnection[] = [];
  for (const property of parsed.properties) {
    if (
      property.domainId === undefined &&
      property.rangeId === undefined
    ) {
      continue;
    }
    const connection: PropertyConnection = {
      id: newId(),
      propertyId: property.id,
    };
    if (property.domainId !== undefined) {
      connection.domainId = property.domainId;
    }
    if (property.rangeId !== undefined) {
      connection.rangeId = property.rangeId;
    }
    propertyConnections.push(connection);
    if (
      (property.domainId === undefined) !==
      (property.rangeId === undefined)
    ) {
      warnings.push(
        `Property "${property.name}" has an incomplete class connection`,
      );
    }
  }

  const className = new Map(
    parsed.classes.map((record) => [record.id, record.name]),
  );
  const individualName = new Map(
    parsed.individuals.map((record) => [record.id, record.name]),
  );
  const classLabel = (id: string) => className.get(id) ?? id;
  const individualLabel = (id: string) =>
    individualName.get(id) ?? id;

  const classLinks: ClassLink[] = [];
  const seenSubclass = new Set<string>();
  const seenDisjoint = new Set<string>();
  for (const link of parsed.classLinks) {
    if (link.kind === "subclass") {
      const key = `${link.sourceId}|${link.targetId}`;
      if (seenSubclass.has(key)) {
        warnings.push(
          `Removed duplicate class link: subclass ${classLabel(
            link.sourceId,
          )} → ${classLabel(link.targetId)}`,
        );
        continue;
      }
      seenSubclass.add(key);
      classLinks.push({ ...link });
    } else {
      let sourceId = link.sourceId;
      let targetId = link.targetId;
      if (sourceId > targetId) {
        [sourceId, targetId] = [targetId, sourceId];
      }
      const key = `${sourceId}|${targetId}`;
      if (seenDisjoint.has(key)) {
        warnings.push(
          `Removed duplicate class link: disjoint ${classLabel(
            sourceId,
          )} ↔ ${classLabel(targetId)}`,
        );
        continue;
      }
      seenDisjoint.add(key);
      classLinks.push({
        id: link.id,
        kind: "disjoint",
        sourceId,
        targetId,
      });
    }
  }

  const memberships: Membership[] = [];
  const seenMemberships = new Set<string>();
  for (const membership of parsed.memberships) {
    const key = `${membership.individualId}|${membership.classId}`;
    if (seenMemberships.has(key)) {
      warnings.push(
        `Removed duplicate membership: ${individualLabel(
          membership.individualId,
        )} is ${classLabel(membership.classId)}`,
      );
      continue;
    }
    seenMemberships.add(key);
    memberships.push({ ...membership });
  }

  const propertyName = new Map(
    parsed.properties.map((record) => [record.id, record.name]),
  );
  const assertions: Assertion[] = [];
  const seenAssertions = new Set<string>();
  for (const assertion of parsed.assertions) {
    const key = `${assertion.subjectId}|${assertion.propertyId}|${assertion.objectId}`;
    if (seenAssertions.has(key)) {
      warnings.push(
        `Removed duplicate assertion: ${individualLabel(
          assertion.subjectId,
        )} ${propertyName.get(assertion.propertyId) ?? assertion.propertyId} ${individualLabel(
          assertion.objectId,
        )}`,
      );
      continue;
    }
    seenAssertions.add(key);
    assertions.push({ ...assertion });
  }

  const knownNodes = new Map<string, string>([
    ...parsed.classes.map(
      (record) => [record.id, record.name] as const,
    ),
    ...parsed.individuals.map(
      (record) => [record.id, record.name] as const,
    ),
  ]);
  const suppliedPositions = new Map<
    string,
    { x: number; y: number }
  >();
  for (let index = 0; index < parsed.positions.length; index += 1) {
    const raw = parsed.positions[index];
    const path = `positions[${index}]`;
    if (!isPlainObject(raw)) {
      warnings.push(`Ignored position for positions[${index}]`);
      continue;
    }
    assertKnownKeys(raw, path, ["nodeId", "x", "y"]);
    const nodeId = raw.nodeId;
    if (
      typeof nodeId !== "string" ||
      !knownNodes.has(nodeId)
    ) {
      warnings.push(
        `Ignored position for ${
          typeof nodeId === "string"
            ? nodeId
            : `positions[${index}]`
        }`,
      );
      continue;
    }
    const x = raw.x;
    const y = raw.y;
    if (
      typeof x !== "number" ||
      typeof y !== "number" ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      warnings.push(
        `Ignored position for ${knownNodes.get(nodeId)}`,
      );
      continue;
    }
    suppliedPositions.set(nodeId, { x, y });
  }

  const orderedNodes = [
    ...parsed.classes,
    ...parsed.individuals,
  ];
  const occupied: Position[] = [];
  for (const node of orderedNodes) {
    const saved = suppliedPositions.get(node.id);
    if (saved) {
      occupied.push({ nodeId: node.id, x: saved.x, y: saved.y });
    }
  }
  const positions: Position[] = [];
  orderedNodes.forEach((node, index) => {
    const saved = suppliedPositions.get(node.id);
    if (saved) {
      positions.push({ nodeId: node.id, x: saved.x, y: saved.y });
      return;
    }
    const spot = freeSpot(occupied, gridPosition(index));
    const position: Position = {
      nodeId: node.id,
      x: spot.x,
      y: spot.y,
    };
    positions.push(position);
    occupied.push(position);
    warnings.push(
      `Placed ${node.name} automatically (no saved position)`,
    );
  });

  const candidate: Document = {
    schemaVersion: 5,
    id: parsed.id,
    name: parsed.name,
    classes: parsed.classes,
    individuals: parsed.individuals,
    properties,
    propertyConnections,
    classLinks,
    memberships,
    assertions,
    positions,
  };
  return validated(candidate, warnings);
}

type V3Property = {
  index: number;
  name: string;
  domain?: string;
  range?: string;
  inverseOf?: string;
  transitive?: boolean;
};

type V3Fact = {
  index: number;
  s: string;
  p: string;
  o: string;
};

function parseV3(input: unknown) {
  const root = expectObject(
    input,
    "",
    ["name", "savedAt", "positions", "world"],
    ["name", "world"],
  );
  const name = cleanName(expectStringField(root, "", "name"));
  if (!name) {
    throw issue("name", "Name is required", "name");
  }

  let positions: Loose | undefined;
  let positionsMalformed = false;
  if (root.positions !== undefined) {
    if (isPlainObject(root.positions)) {
      positions = root.positions;
    } else {
      positionsMalformed = true;
    }
  }

  const world = expectObject(
    root.world,
    "world",
    ["classes", "individuals", "properties", "facts"],
    ["classes", "individuals", "properties", "facts"],
  );

  const parseNameList = (
    field: "classes" | "individuals",
  ): string[] => {
    const rawList = expectArray(world[field], `world.${field}`);
    return rawList.map((raw, index) => {
      const path = `world.${field}[${index}]`;
      const value = expectString(raw, path);
      const clean = cleanName(value);
      if (!clean) {
        throw issue(path, "Name is required", "name");
      }
      return clean;
    });
  };

  const classNames = parseNameList("classes");
  const individualNames = parseNameList("individuals");

  const rawProperties = expectArray(
    world.properties,
    "world.properties",
  );
  const properties: V3Property[] = rawProperties.map(
    (raw, index) => {
      const path = `world.properties[${index}]`;
      const object = expectObject(
        raw,
        path,
        ["id", "domain", "range", "transitive", "inverseOf"],
        ["id"],
      );
      const cleaned = cleanName(
        expectStringField(object, path, "id"),
      );
      if (!cleaned) {
        throw issue(`${path}.id`, "Name is required", "name");
      }
      return {
        index,
        name: cleaned,
        domain: optionalString(object, path, "domain"),
        range: optionalString(object, path, "range"),
        inverseOf: optionalString(object, path, "inverseOf"),
        transitive: optionalBoolean(object, path, "transitive"),
      };
    },
  );

  const rawFacts = expectArray(world.facts, "world.facts");
  const facts: V3Fact[] = rawFacts.map((raw, index) => {
    const path = `world.facts[${index}]`;
    const object = expectObject(
      raw,
      path,
      ["s", "p", "o"],
      ["s", "p", "o"],
    );
    return {
      index,
      s: expectStringField(object, path, "s"),
      p: expectStringField(object, path, "p"),
      o: expectStringField(object, path, "o"),
    };
  });

  const seenNames = new Map<string, string>();
  const claim = (
    name: string,
    path: string,
    kind: string,
  ) => {
    const existing = seenNames.get(name);
    if (existing) {
      throw issue(
        path,
        `Duplicate name "${name}" (already used by ${existing})`,
        "duplicate",
      );
    }
    seenNames.set(name, kind);
  };
  classNames.forEach((name, index) =>
    claim(name, `world.classes[${index}]`, "a class"),
  );
  individualNames.forEach((name, index) =>
    claim(name, `world.individuals[${index}]`, "an individual"),
  );
  for (const property of properties) {
    claim(
      property.name,
      `world.properties[${property.index}].id`,
      "a property",
    );
  }
  for (const property of properties) {
    if (isReservedPropertyName(property.name)) {
      throw issue(
        `world.properties[${property.index}].id`,
        `Reserved property name "${property.name}"`,
        "reserved",
      );
    }
  }

  return {
    name,
    positions,
    positionsMalformed,
    classNames,
    individualNames,
    properties,
    facts,
  };
}

export function convertV3(
  input: unknown,
  options?: DecodeOptions,
): ConversionResult {
  const parsed = parseV3(input);
  const newId = options?.newId ?? (() => crypto.randomUUID());
  const warnings: string[] = [];

  const docId = newId();
  const classRecords = parsed.classNames.map((name) => {
    const id = newId();
    return { id, name, className: name };
  });
  const classIds = new Map(
    classRecords.map((record) => [record.className, record.id]),
  );
  const individualRecords = parsed.individualNames.map((name) => {
    const id = newId();
    return { id, name, individualName: name };
  });
  const individualIds = new Map(
    individualRecords.map((record) => [
      record.individualName,
      record.id,
    ]),
  );
  const propertyRecords = parsed.properties.map((property) => {
    const id = newId();
    return {
      id,
      name: property.name,
      propertyName: property.name,
      index: property.index,
      transitive: property.transitive,
    };
  });
  const propertyIds = new Map(
    propertyRecords.map((record) => [record.propertyName, record.id]),
  );
  const knownNodes = new Map<string, string>([
    ...classRecords.map(
      (record) => [record.id, record.name] as const,
    ),
    ...individualRecords.map(
      (record) => [record.id, record.name] as const,
    ),
  ]);

  const inverseRecords: InverseRecord[] = parsed.properties.map(
    (property) => {
      const id = propertyIds.get(property.name)!;
      let inverseOfId: string | undefined;
      if (property.inverseOf !== undefined) {
        const targetName = cleanName(property.inverseOf);
        const target = propertyIds.get(targetName);
        if (!target) {
          throw issue(
            `world.properties[${property.index}].inverseOf`,
            `Unknown property "${targetName}"`,
            "reference",
          );
        }
        if (target === id) {
          throw issue(
            `world.properties[${property.index}].inverseOf`,
            `Property "${property.name}" cannot be its own inverse`,
            "inverse",
          );
        }
        inverseOfId = target;
      }
      return {
        id,
        name: property.name,
        index: property.index,
        inverseOfId,
      };
    },
  );
  const inverse = resolveInversePairs(
    inverseRecords,
    (record) =>
      `world.properties[${record.index}].inverseOf`,
  );
  warnings.push(...inverse.warnings);

  const properties: PropertyRecord[] = propertyRecords.map(
    (record) => {
      const out: PropertyRecord = {
        id: record.id,
        name: record.name,
      };
      if (record.transitive === true) out.transitive = true;
      const partner = inverse.pairs.get(record.id);
      if (partner !== undefined) out.inverseOfId = partner;
      return out;
    },
  );

  const propertyConnections: PropertyConnection[] = [];
  for (const property of parsed.properties) {
    const propertyId = propertyIds.get(property.name)!;
    const domainName =
      property.domain !== undefined
        ? cleanName(property.domain)
        : "";
    const rangeName =
      property.range !== undefined
        ? cleanName(property.range)
        : "";
    let domainId: string | undefined;
    let rangeId: string | undefined;
    if (domainName) {
      domainId = classIds.get(domainName);
      if (!domainId) {
        throw issue(
          `world.properties[${property.index}].domain`,
          `Unknown class "${domainName}"`,
          "reference",
        );
      }
    }
    if (rangeName) {
      rangeId = classIds.get(rangeName);
      if (!rangeId) {
        throw issue(
          `world.properties[${property.index}].range`,
          `Unknown class "${rangeName}"`,
          "reference",
        );
      }
    }
    if (domainId === undefined && rangeId === undefined) {
      continue;
    }
    const connection: PropertyConnection = {
      id: newId(),
      propertyId,
    };
    if (domainId !== undefined) connection.domainId = domainId;
    if (rangeId !== undefined) connection.rangeId = rangeId;
    propertyConnections.push(connection);
    if (domainId === undefined || rangeId === undefined) {
      warnings.push(
        `Incomplete class connection on "${property.name}": no ${
          domainId === undefined ? "domain" : "range"
        }`,
      );
    }
  }

  const classLinks: ClassLink[] = [];
  const seenSubclass = new Set<string>();
  const seenDisjoint = new Set<string>();
  const memberships: Membership[] = [];
  const seenMemberships = new Set<string>();
  const assertions: Assertion[] = [];
  const seenAssertions = new Set<string>();

  for (const fact of parsed.facts) {
    const path = `world.facts[${fact.index}]`;
    const subject = cleanName(fact.s);
    const predicate = cleanName(fact.p);
    const object = cleanName(fact.o);

    if (predicate === "type") {
      const individualId = individualIds.get(subject);
      if (!individualId) {
        throw issue(
          `${path}.s`,
          `Unknown individual "${subject}"`,
          "reference",
        );
      }
      const classId = classIds.get(object);
      if (!classId) {
        throw issue(
          `${path}.o`,
          `Unknown class "${object}"`,
          "reference",
        );
      }
      const key = `${individualId}|${classId}`;
      if (seenMemberships.has(key)) {
        warnings.push(
          `Removed duplicate membership: ${subject} is ${object}`,
        );
      } else {
        seenMemberships.add(key);
        memberships.push({
          id: newId(),
          individualId,
          classId,
        });
      }
      continue;
    }

    if (
      predicate === "subClassOf" ||
      predicate === "disjointWith"
    ) {
      const sourceId = classIds.get(subject);
      if (!sourceId) {
        throw issue(
          `${path}.s`,
          `Unknown class "${subject}"`,
          "reference",
        );
      }
      const targetId = classIds.get(object);
      if (!targetId) {
        throw issue(
          `${path}.o`,
          `Unknown class "${object}"`,
          "reference",
        );
      }
      if (predicate === "subClassOf") {
        const key = `${sourceId}|${targetId}`;
        if (seenSubclass.has(key)) {
          warnings.push(
            `Removed duplicate class link: subclass ${subject} → ${object}`,
          );
        } else {
          seenSubclass.add(key);
          classLinks.push({
            id: newId(),
            kind: "subclass",
            sourceId,
            targetId,
          });
        }
      } else {
        if (sourceId === targetId) {
          throw issue(
            path,
            "A class cannot be disjoint with itself",
            "reference",
          );
        }
        let canonicalSource = sourceId;
        let canonicalTarget = targetId;
        if (canonicalSource > canonicalTarget) {
          [canonicalSource, canonicalTarget] = [
            canonicalTarget,
            canonicalSource,
          ];
        }
        const key = `${canonicalSource}|${canonicalTarget}`;
        if (seenDisjoint.has(key)) {
          warnings.push(
            `Removed duplicate class link: disjoint ${knownNodes.get(
              canonicalSource,
            )} ↔ ${knownNodes.get(canonicalTarget)}`,
          );
        } else {
          seenDisjoint.add(key);
          classLinks.push({
            id: newId(),
            kind: "disjoint",
            sourceId: canonicalSource,
            targetId: canonicalTarget,
          });
        }
      }
      continue;
    }

    const propertyId = propertyIds.get(predicate);
    if (!propertyId) {
      throw issue(
        `${path}.p`,
        `Unknown property "${predicate}"`,
        "reference",
      );
    }
    const subjectId = individualIds.get(subject);
    if (!subjectId) {
      throw issue(
        `${path}.s`,
        `Unknown individual "${subject}"`,
        "reference",
      );
    }
    const objectId = individualIds.get(object);
    if (!objectId) {
      throw issue(
        `${path}.o`,
        `Unknown individual "${object}"`,
        "reference",
      );
    }
    const key = `${subjectId}|${propertyId}|${objectId}`;
    if (seenAssertions.has(key)) {
      warnings.push(
        `Removed duplicate assertion: ${subject} ${predicate} ${object}`,
      );
    } else {
      seenAssertions.add(key);
      assertions.push({
        id: newId(),
        subjectId,
        propertyId,
        objectId,
      });
    }
  }

  const suppliedPositions = new Map<
    string,
    { x: number; y: number }
  >();
  if (parsed.positionsMalformed) {
    warnings.push('Ignored position "positions"');
  }
  if (parsed.positions) {
    for (const rawKey of Object.keys(parsed.positions)) {
      const value = parsed.positions[rawKey];
      const cleanKey = cleanName(rawKey);
      const nodeId =
        classIds.get(cleanKey) ?? individualIds.get(cleanKey);
      if (
        !nodeId ||
        !Array.isArray(value) ||
        value.length !== 2 ||
        typeof value[0] !== "number" ||
        typeof value[1] !== "number" ||
        !Number.isFinite(value[0]) ||
        !Number.isFinite(value[1])
      ) {
        warnings.push(`Ignored position "${rawKey}"`);
        continue;
      }
      if (suppliedPositions.has(nodeId)) {
        warnings.push(`Duplicate position for "${rawKey}"`);
      }
      suppliedPositions.set(nodeId, {
        x: value[0],
        y: value[1],
      });
    }
  }

  const positions: Position[] = [];
  for (const [nodeId, point] of suppliedPositions) {
    positions.push({ nodeId, x: point.x, y: point.y });
  }
  const orderedNodes = [
    ...classRecords,
    ...individualRecords,
  ];
  orderedNodes.forEach((node, index) => {
    if (suppliedPositions.has(node.id)) return;
    const spot = freeSpot(positions, gridPosition(index));
    positions.push({ nodeId: node.id, x: spot.x, y: spot.y });
    warnings.push(
      `Placed ${node.name} automatically (no saved position)`,
    );
  });

  const candidate: Document = {
    schemaVersion: 5,
    id: docId,
    name: parsed.name,
    classes: classRecords.map(({ id, name }) => ({ id, name })),
    individuals: individualRecords.map(({ id, name }) => ({
      id,
      name,
    })),
    properties,
    propertyConnections,
    classLinks,
    memberships,
    assertions,
    positions,
  };
  return validated(candidate, warnings);
}
