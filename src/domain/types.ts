export type ClassId = string;
export type IndividualId = string;
export type PropertyId = string;
export type ConnectionId = string;
export type NodeId = ClassId | IndividualId;

export type ClassRecord = { id: ClassId; name: string };
export type IndividualRecord = { id: IndividualId; name: string };

export type PropertyRecord = {
  id: PropertyId;
  name: string;
  transitive?: boolean;
  inverseOfId?: PropertyId;
};

export type PropertyConnection = {
  id: ConnectionId;
  propertyId: PropertyId;
  domainId?: ClassId;
  rangeId?: ClassId;
};

export type ClassLink = {
  id: string;
  kind: "subclass" | "disjoint";
  sourceId: ClassId;
  targetId: ClassId;
};

export type Membership = {
  id: string;
  individualId: IndividualId;
  classId: ClassId;
};

export type Assertion = {
  id: string;
  subjectId: IndividualId;
  propertyId: PropertyId;
  objectId: IndividualId;
};

export type Position = {
  nodeId: NodeId;
  x: number;
  y: number;
};

export type Document = {
  schemaVersion: 5;
  id: string;
  name: string;
  classes: ClassRecord[];
  individuals: IndividualRecord[];
  properties: PropertyRecord[];
  propertyConnections: PropertyConnection[];
  classLinks: ClassLink[];
  memberships: Membership[];
  assertions: Assertion[];
  positions: Position[];
};

export type Point = { x: number; y: number };

export type RemovalTarget =
  | { kind: "class"; id: ClassId }
  | { kind: "individual"; id: IndividualId }
  | { kind: "property"; id: PropertyId }
  | { kind: "connection"; id: ConnectionId; alsoDeleteProperty?: boolean }
  | { kind: "classLink"; id: string }
  | { kind: "membership"; id: string }
  | { kind: "assertion"; id: string };

export type ImpactItem = {
  kind:
    | "connection"
    | "classLink"
    | "membership"
    | "assertion"
    | "property"
    | "position"
    | "inverse"
    | "untyped"
    | "keptProperty";
  id: string;
  text: string;
};

export type LayerName = "classes" | "individuals";
export type LayerVisibility = Record<LayerName, boolean>;

export type CommandResult = {
  doc: Document;
  focus?: string;
  reveal?: LayerName[];
};

export type DomainErrorCode =
  | "not-found"
  | "duplicate-name"
  | "reserved-name"
  | "invalid-input"
  | "duplicate"
  | "already-inverse"
  | "invalid-removal"
  | (string & {});
