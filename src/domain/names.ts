export const cleanName = (raw: string): string => raw.trim().normalize("NFC");

export const RESERVED_PROPERTY_NAMES = [
  "type",
  "subClassOf",
  "disjointWith",
] as const;

export const isReservedPropertyName = (name: string): boolean =>
  (RESERVED_PROPERTY_NAMES as readonly string[]).includes(name);

export function iriLocalName(name: string): string {
  const local = name
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return local || "_";
}
