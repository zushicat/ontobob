import type { DomainErrorCode } from "./types";

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly path?: string;

  constructor(code: DomainErrorCode, message: string, path?: string) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    if (path !== undefined) this.path = path;
  }
}
