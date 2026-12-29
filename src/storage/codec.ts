import type { Issue } from "../domain/schema";
import {
  ValidationError,
  validateDocument,
} from "../domain/schema";
import type { Document } from "../domain/types";
import { ImportError } from "./errors";
import { convertV3, convertV4 } from "./legacy";

export { ImportError };

export type SourceFormat = "v5" | "v4" | "v3";

export type ImportCounts = {
  classes: number;
  individuals: number;
  properties: number;
  connections: number;
  facts: number;
};

export type ImportResult = {
  doc: Document;
  source: SourceFormat;
  warnings: string[];
  counts: ImportCounts;
};

export type DecodeOptions = { newId?: () => string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function issue(path: string, message: string, code: Issue["code"] = "shape"): ImportError {
  return new ImportError([{ path, code, message }]);
}

export function countDocument(doc: Document): ImportCounts {
  return {
    classes: doc.classes.length,
    individuals: doc.individuals.length,
    properties: doc.properties.length,
    connections: doc.propertyConnections.length,
    facts:
      doc.classLinks.length +
      doc.memberships.length +
      doc.assertions.length,
  };
}

export function decodeDocument(
  input: unknown,
  options?: DecodeOptions,
): ImportResult {
  if (!isPlainObject(input)) {
    throw issue("document", "Expected graph JSON");
  }

  if ("schemaVersion" in input) {
    if (input.schemaVersion === 5) {
      try {
        const doc = validateDocument(input);
        return {
          doc,
          source: "v5",
          warnings: [],
          counts: countDocument(doc),
        };
      } catch (error) {
        if (error instanceof ValidationError) {
          throw new ImportError(error.issues);
        }
        throw error;
      }
    }
    if (input.schemaVersion === 4) {
      const converted = convertV4(input, options);
      return {
        doc: converted.doc,
        source: "v4",
        warnings: converted.warnings,
        counts: countDocument(converted.doc),
      };
    }
    throw issue("schemaVersion", "Unsupported graph version", "schema");
  }

  if ("world" in input) {
    const converted = convertV3(input, options);
    return {
      doc: converted.doc,
      source: "v3",
      warnings: converted.warnings,
      counts: countDocument(converted.doc),
    };
  }

  throw issue("document", "Unknown graph format");
}
