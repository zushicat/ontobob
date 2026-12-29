import { iriLocalName } from "../domain/names";
import {
  connectionsOf,
  domainClasses,
  rangeClasses,
} from "../domain/queries";
import type { ClassId, Document, PropertyId } from "../domain/types";

export type PairingExtra = {
  propertyId: PropertyId;
  domainId: ClassId;
  rangeId: ClassId;
};

export type IriCollision = {
  localName: string;
  names: string[];
};

const PREFIXES = [
  "@prefix ex:   <http://example.org/> .",
  "@prefix owl:  <http://www.w3.org/2002/07/owl#> .",
  "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
].join("\n");

type IriMap = {
  localById: Map<string, string>;
  collisions: IriCollision[];
};

function buildIriMap(doc: Document): IriMap {
  const used = new Set<string>();
  const baseNames = new Map<string, string[]>();
  const localById = new Map<string, string>();

  const allocate = (record: { id: string; name: string }) => {
    const base = iriLocalName(record.name);
    const names = baseNames.get(base);
    if (names) names.push(record.name);
    else baseNames.set(base, [record.name]);

    let local = base;
    if (used.has(local)) {
      let suffix = 2;
      while (used.has(`${base}_${suffix}`)) suffix += 1;
      local = `${base}_${suffix}`;
    }
    used.add(local);
    localById.set(record.id, local);
  };

  for (const record of doc.classes) allocate(record);
  for (const record of doc.properties) allocate(record);
  for (const record of doc.individuals) allocate(record);

  const collisions: IriCollision[] = [];
  for (const [localName, names] of baseNames) {
    if (names.length > 1) {
      collisions.push({ localName, names: [...names] });
    }
  }
  return { localById, collisions };
}

export function iriCollisions(doc: Document): IriCollision[] {
  return buildIriMap(doc).collisions;
}

export function pairingExtras(doc: Document): PairingExtra[] {
  const extras: PairingExtra[] = [];
  for (const property of doc.properties) {
    const domains = domainClasses(doc, property.id);
    const ranges = rangeClasses(doc, property.id);
    const completePairs = new Set<string>();
    for (const connection of connectionsOf(doc, property.id)) {
      if (
        connection.domainId !== undefined &&
        connection.rangeId !== undefined
      ) {
        completePairs.add(
          `${connection.domainId}|${connection.rangeId}`,
        );
      }
    }
    for (const domainId of domains) {
      for (const rangeId of ranges) {
        if (!completePairs.has(`${domainId}|${rangeId}`)) {
          extras.push({
            propertyId: property.id,
            domainId,
            rangeId,
          });
        }
      }
    }
  }
  return extras;
}

export function toTurtle(doc: Document): string {
  const { localById } = buildIriMap(doc);
  const ex = (id: string): string =>
    `ex:${localById.get(id) ?? iriLocalName(id)}`;

  const blocks: string[] = [PREFIXES];

  if (doc.classes.length > 0) {
    const classBlocks = doc.classes.map((record) => {
      const parts = ["a owl:Class"];
      for (const link of doc.classLinks) {
        if (
          link.kind === "subclass" &&
          link.sourceId === record.id
        ) {
          parts.push(`rdfs:subClassOf ${ex(link.targetId)}`);
        }
      }
      for (const link of doc.classLinks) {
        if (
          link.kind === "disjoint" &&
          link.sourceId === record.id
        ) {
          parts.push(`owl:disjointWith ${ex(link.targetId)}`);
        }
      }
      return `${ex(record.id)} ${parts.join(" ;\n    ")} .`;
    });
    blocks.push(classBlocks.join("\n"));
  }

  if (doc.properties.length > 0) {
    const propertyIndex = new Map(
      doc.properties.map((record, index) => [record.id, index]),
    );
    const propertyBlocks = doc.properties.map((property, index) => {
      const parts = [
        property.transitive === true
          ? "a owl:ObjectProperty, owl:TransitiveProperty"
          : "a owl:ObjectProperty",
      ];
      const domains = domainClasses(doc, property.id);
      if (domains.length === 1) {
        parts.push(`rdfs:domain ${ex(domains[0])}`);
      } else if (domains.length > 1) {
        parts.push(
          `rdfs:domain [ a owl:Class ; owl:unionOf ( ${domains
            .map(ex)
            .join(" ")} ) ]`,
        );
      }
      const ranges = rangeClasses(doc, property.id);
      if (ranges.length === 1) {
        parts.push(`rdfs:range ${ex(ranges[0])}`);
      } else if (ranges.length > 1) {
        parts.push(
          `rdfs:range [ a owl:Class ; owl:unionOf ( ${ranges
            .map(ex)
            .join(" ")} ) ]`,
        );
      }
      if (property.inverseOfId !== undefined) {
        const partnerIndex = propertyIndex.get(property.inverseOfId);
        if (partnerIndex !== undefined && index < partnerIndex) {
          parts.push(`owl:inverseOf ${ex(property.inverseOfId)}`);
        }
      }
      return `${ex(property.id)} ${parts.join(" ;\n    ")} .`;
    });
    blocks.push(propertyBlocks.join("\n"));
  }

  if (doc.individuals.length > 0) {
    const individualBlocks = doc.individuals.map((individual) => {
      const parts: string[] = [];
      const types = doc.memberships
        .filter(
          (membership) =>
            membership.individualId === individual.id,
        )
        .map((membership) => ex(membership.classId));
      if (types.length > 0) {
        parts.push(`a ${types.join(", ")}`);
      }
      for (const assertion of doc.assertions) {
        if (assertion.subjectId === individual.id) {
          parts.push(
            `${ex(assertion.propertyId)} ${ex(assertion.objectId)}`,
          );
        }
      }
      if (parts.length === 0) {
        parts.push("a owl:NamedIndividual");
      }
      return `${ex(individual.id)} ${parts.join(" ;\n    ")} .`;
    });
    blocks.push(individualBlocks.join("\n"));
  }

  return `${blocks.join("\n\n")}\n`;
}
