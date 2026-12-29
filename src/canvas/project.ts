import type {
  ConnectionId,
  Document,
  LayerVisibility,
  PropertyId,
} from "../domain/types";
import { factsInIssue, type ReasonerResult } from "../semantics/reasoner";
import { nodeHeight, widthFor, type NodeKind } from "./nodeGeometry";

export type GraphNode = {
  id: string;
  kind: NodeKind;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  badges?: Array<"contradiction" | "constraint">;
};

export type EdgeKind =
  | "property"
  | "subclass"
  | "disjoint"
  | "membership"
  | "assertion"
  | "inferred-type"
  | "inferred-assertion"
  | "inferred-subclass"
  | "inferred-disjoint";

export type GraphEdge = {
  id: string;
  kind: EdgeKind;
  name: string;
  a: string;
  b: string;
  factKey?: string;
  propertyId?: PropertyId;
  connectionId?: ConnectionId;
  transitive?: boolean;
  inverseLabel?: string;
  editable: boolean;
  /** This inferred fact is part of a contradiction's explanation. */
  hasIssue?: boolean;
};

export type Projection = {
  nodes: GraphNode[];
  edges: GraphEdge[];
};

export type ProjectionOptions = {
  layers: LayerVisibility;
  reasoner?: ReasonerResult;
  inferencesVisible?: boolean;
};

export function project(
  doc: Document,
  options: ProjectionOptions,
): Projection {
  const positions = new Map(
    doc.positions.map((position) => [position.nodeId, position]),
  );
  const positionOf = (id: string) => {
    const position = positions.get(id);
    if (!position) throw new Error("Missing position for " + id);
    return position;
  };

  const reasoner = options.reasoner;
  const inferencesVisible =
    options.inferencesVisible === true && reasoner !== undefined;
  const facts = reasoner ? [...reasoner.facts.values()] : [];

  const nodes: GraphNode[] = [];

  if (options.layers.classes) {
    for (const record of doc.classes) {
      const position = positionOf(record.id);
      nodes.push({
        id: record.id,
        kind: "class",
        name: record.name,
        x: position.x,
        y: position.y,
        w: widthFor("class", record.name),
        h: nodeHeight("class"),
      });
    }
  }

  if (options.layers.individuals) {
    for (const record of doc.individuals) {
      const position = positionOf(record.id);
      const node: GraphNode = {
        id: record.id,
        kind: "individual",
        name: record.name,
        x: position.x,
        y: position.y,
        w: widthFor("individual", record.name),
        h: nodeHeight("individual"),
      };

      if (inferencesVisible && reasoner) {
        const badges: Array<"contradiction" | "constraint"> = [];
        if (
          reasoner.contradictions.some(
            (contradiction) => contradiction.individualId === record.id,
          )
        ) {
          badges.push("contradiction");
        }
        const hasNarrowingConstraint = [
          ...reasoner.constraints.values(),
        ].some((constraint) => {
          if (constraint.individualId !== record.id) return false;
          const satisfied = facts.some(
            (fact) =>
              fact.p === "type" &&
              fact.s === record.id &&
              constraint.candidates.includes(fact.o),
          );
          return !satisfied;
        });
        if (hasNarrowingConstraint) badges.push("constraint");
        if (badges.length > 0) node.badges = badges;
      }

      nodes.push(node);
    }
  }

  const nodeIds = new Set(nodes.map((node) => node.id));
  const propertyById = new Map(
    doc.properties.map((property) => [property.id, property]),
  );
  const edges: GraphEdge[] = [];

  for (const connection of doc.propertyConnections) {
    if (
      connection.domainId === undefined ||
      connection.rangeId === undefined
    ) {
      continue;
    }
    if (
      !nodeIds.has(connection.domainId) ||
      !nodeIds.has(connection.rangeId)
    ) {
      continue;
    }
    const property = propertyById.get(connection.propertyId);
    if (!property) continue;
    const edge: GraphEdge = {
      id: connection.id,
      kind: "property",
      name: property.name,
      a: connection.domainId,
      b: connection.rangeId,
      propertyId: property.id,
      connectionId: connection.id,
      editable: true,
    };
    if (property.transitive === true) edge.transitive = true;
    if (property.inverseOfId !== undefined) {
      const inverse = propertyById.get(property.inverseOfId);
      if (inverse) edge.inverseLabel = inverse.name;
    }
    edges.push(edge);
  }

  for (const link of doc.classLinks) {
    if (!nodeIds.has(link.sourceId) || !nodeIds.has(link.targetId)) continue;
    edges.push({
      id: link.id,
      kind: link.kind,
      name: link.kind === "subclass" ? "subclass of" : "disjoint with",
      a: link.sourceId,
      b: link.targetId,
      factKey: `${link.sourceId}|${
        link.kind === "subclass" ? "subClassOf" : "disjointWith"
      }|${link.targetId}`,
      editable: true,
    });
  }

  for (const assertion of doc.assertions) {
    if (
      !nodeIds.has(assertion.subjectId) ||
      !nodeIds.has(assertion.objectId)
    ) {
      continue;
    }
    const property = propertyById.get(assertion.propertyId);
    if (!property) continue;
    edges.push({
      id: assertion.id,
      kind: "assertion",
      name: property.name,
      a: assertion.subjectId,
      b: assertion.objectId,
      factKey: `${assertion.subjectId}|${assertion.propertyId}|${assertion.objectId}`,
      editable: true,
    });
  }

  for (const membership of doc.memberships) {
    if (
      !nodeIds.has(membership.individualId) ||
      !nodeIds.has(membership.classId)
    ) {
      continue;
    }
    edges.push({
      id: membership.id,
      kind: "membership",
      name: "type",
      a: membership.individualId,
      b: membership.classId,
      factKey: `${membership.individualId}|type|${membership.classId}`,
      editable: true,
    });
  }

  if (inferencesVisible && reasoner) {
    const issueKeys = factsInIssue(reasoner);
    const statedKeys = new Set<string>();
    for (const membership of doc.memberships) {
      statedKeys.add(`${membership.individualId}|type|${membership.classId}`);
    }
    for (const link of doc.classLinks) {
      statedKeys.add(
        `${link.sourceId}|${
          link.kind === "subclass" ? "subClassOf" : "disjointWith"
        }|${link.targetId}`,
      );
    }
    for (const assertion of doc.assertions) {
      statedKeys.add(
        `${assertion.subjectId}|${assertion.propertyId}|${assertion.objectId}`,
      );
    }

    for (const [key, fact] of reasoner.facts) {
      if (!fact.inferred) continue;
      const tripleKey = `${fact.s}|${fact.p}|${fact.o}`;
      if (statedKeys.has(key) || statedKeys.has(tripleKey)) continue;
      if (!nodeIds.has(fact.s) || !nodeIds.has(fact.o)) continue;

      let kind: EdgeKind;
      let name: string;
      let propertyId: PropertyId | undefined;
      let transitive: boolean | undefined;
      let inverseLabel: string | undefined;

      if (fact.p === "type") {
        kind = "inferred-type";
        name = "is a";
      } else if (fact.p === "subClassOf") {
        kind = "inferred-subclass";
        name = "subclass of";
      } else if (fact.p === "disjointWith") {
        kind = "inferred-disjoint";
        name = "disjoint with";
      } else {
        const property = propertyById.get(fact.p);
        if (!property) continue;
        kind = "inferred-assertion";
        name = property.name;
        propertyId = property.id;
        if (property.transitive === true) transitive = true;
        if (property.inverseOfId !== undefined) {
          const inverse = propertyById.get(property.inverseOfId);
          if (inverse) inverseLabel = inverse.name;
        }
      }

      const edge: GraphEdge = {
        id: `inferred:${key}`,
        kind,
        name,
        a: fact.s,
        b: fact.o,
        factKey: key,
        editable: false,
      };
      if (issueKeys.has(key)) edge.hasIssue = true;
      if (propertyId !== undefined) edge.propertyId = propertyId;
      if (transitive === true) edge.transitive = true;
      if (inverseLabel !== undefined) edge.inverseLabel = inverseLabel;
      edges.push(edge);
    }
  }

  return { nodes, edges };
}
