import type { CommandEnv } from "../../src/domain/ids";
import { validateDocument } from "../../src/domain/schema";
import type { Document, Point } from "../../src/domain/types";

export const seqEnv = (prefix = "id"): CommandEnv => {
  let n = 0;
  return { newId: () => `${prefix}_${++n}` };
};

export function makeDoc(overrides?: Partial<Document>): Document {
  return {
    schemaVersion: 5,
    id: "doc_test",
    name: "Untitled",
    classes: [],
    individuals: [],
    properties: [],
    propertyConnections: [],
    classLinks: [],
    memberships: [],
    assertions: [],
    positions: [],
    ...overrides,
  };
}

export function addTestClass(
  doc: Document,
  id: string,
  name: string,
  at: Point = { x: 0, y: 0 },
): Document {
  return {
    ...doc,
    classes: [...doc.classes, { id, name }],
    positions: [...doc.positions, { nodeId: id, x: at.x, y: at.y }],
  };
}

export function addTestProperty(
  doc: Document,
  id: string,
  name: string,
): Document {
  return {
    ...doc,
    properties: [...doc.properties, { id, name }],
  };
}

export function makeDrinksDoc(env?: CommandEnv): Document {
  const doc: Document = {
    schemaVersion: 5,
    id: env ? env.newId() : "doc_drinks",
    name: "Drinks",
    classes: [
      { id: "c_person", name: "Person" },
      { id: "c_pet", name: "Pet" },
      { id: "c_water", name: "Water" },
    ],
    individuals: [],
    properties: [{ id: "p_drinks", name: "drinks" }],
    propertyConnections: [
      {
        id: "pc_person_water",
        propertyId: "p_drinks",
        domainId: "c_person",
        rangeId: "c_water",
      },
      {
        id: "pc_pet_water",
        propertyId: "p_drinks",
        domainId: "c_pet",
        rangeId: "c_water",
      },
    ],
    classLinks: [],
    memberships: [],
    assertions: [],
    positions: [
      { nodeId: "c_person", x: -440, y: -170 },
      { nodeId: "c_pet", x: -440, y: 70 },
      { nodeId: "c_water", x: 200, y: -50 },
    ],
  };
  return validateDocument(doc);
}

export function makePetsDoc(env?: CommandEnv): Document {
  const doc: Document = {
    schemaVersion: 5,
    id: env ? env.newId() : "doc_pets",
    name: "Pets",
    classes: [
      { id: "c_dog", name: "Dog" },
      { id: "c_person", name: "Person" },
      { id: "c_pet", name: "Pet" },
      { id: "c_cat", name: "Cat" },
    ],
    individuals: [
      { id: "i_tom", name: "Tom" },
      { id: "i_rex", name: "Rex" },
      { id: "i_felix", name: "Felix" },
      { id: "i_pips", name: "Pips" },
    ],
    properties: [
      {
        id: "p_owns",
        name: "owns",
        inverseOfId: "p_is_owned_by",
      },
      {
        id: "p_is_owned_by",
        name: "isOwnedBy",
        inverseOfId: "p_owns",
      },
    ],
    propertyConnections: [
      {
        id: "pc_owns",
        propertyId: "p_owns",
        domainId: "c_person",
        rangeId: "c_pet",
      },
      {
        id: "pc_is_owned_by",
        propertyId: "p_is_owned_by",
        domainId: "c_pet",
        rangeId: "c_person",
      },
    ],
    classLinks: [
      {
        id: "l_dog_pet",
        kind: "subclass",
        sourceId: "c_dog",
        targetId: "c_pet",
      },
      {
        id: "l_cat_pet",
        kind: "subclass",
        sourceId: "c_cat",
        targetId: "c_pet",
      },
      {
        id: "l_pet_person",
        kind: "disjoint",
        sourceId: "c_person",
        targetId: "c_pet",
      },
    ],
    memberships: [
      { id: "m_tom_person", individualId: "i_tom", classId: "c_person" },
      { id: "m_rex_dog", individualId: "i_rex", classId: "c_dog" },
      { id: "m_felix_cat", individualId: "i_felix", classId: "c_cat" },
      { id: "m_pips_cat", individualId: "i_pips", classId: "c_cat" },
    ],
    assertions: [
      {
        id: "a_tom_owns_rex",
        subjectId: "i_tom",
        propertyId: "p_owns",
        objectId: "i_rex",
      },
      {
        id: "a_tom_owns_felix",
        subjectId: "i_tom",
        propertyId: "p_owns",
        objectId: "i_felix",
      },
    ],
    positions: [
      { nodeId: "c_dog", x: 380, y: 275 },
      { nodeId: "c_person", x: 176, y: 135 },
      { nodeId: "c_pet", x: 378, y: 134 },
      { nodeId: "c_cat", x: 538, y: 275 },
      { nodeId: "i_tom", x: 181, y: 357 },
      { nodeId: "i_rex", x: 382, y: 438 },
      { nodeId: "i_felix", x: 516, y: 434 },
      { nodeId: "i_pips", x: 667, y: 426 },
    ],
  };
  return validateDocument(doc);
}
