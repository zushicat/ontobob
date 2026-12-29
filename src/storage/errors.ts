import type { Issue } from "../domain/schema";

export class ImportError extends Error {
  readonly issues: Issue[];

  constructor(issues: Issue[]) {
    super(
      issues.length === 0
        ? "Invalid graph"
        : issues
            .map((issue) =>
              issue.path
                ? `${issue.path}: ${issue.message}`
                : issue.message,
            )
            .join("; "),
    );
    this.name = "ImportError";
    this.issues = issues;
  }
}
