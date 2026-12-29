import type { Document } from "../../domain/types";
import type {
  ImportCounts,
  SourceFormat,
} from "../../storage/codec";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../shell/ConfirmDialog";
import styles from "./ReplaceDialog.module.css";

export type Candidate = {
  doc: Document;
  name: string;
  source: SourceFormat;
  warnings: string[];
  counts: ImportCounts;
  originLabel: string;
  preservePrevious: boolean;
};

export type ReplaceDialogProps = {
  currentName: string;
  candidate: Candidate;
  onCancel: () => void;
  onReplace: () => void;
  onExportCurrent: () => void;
};

export function ReplaceDialog({
  currentName,
  candidate,
  onCancel,
  onReplace,
  onExportCurrent,
}: ReplaceDialogProps) {
  const title =
    candidate.originLabel === "New graph"
      ? "Start a new graph?"
      : candidate.originLabel === "Previous save"
        ? "Recover previous save?"
        : `Open "${candidate.name}"?`;

  return (
    <ConfirmDialog
      title={title}
      confirmLabel="Replace"
      onConfirm={onReplace}
      onCancel={onCancel}
    >
      <div className={styles.body}>
        <p className={styles.source}>
          From {candidate.originLabel} ({candidate.source})
        </p>
        <p className={styles.counts}>
          {candidate.counts.classes} classes ·{" "}
          {candidate.counts.individuals} individuals ·{" "}
          {candidate.counts.properties} properties ·{" "}
          {candidate.counts.connections} class connections ·{" "}
          {candidate.counts.facts} facts
        </p>
        {candidate.warnings.length > 0 && (
          <div className={styles.warnings}>
            <ul>
              {candidate.warnings.map((warning, index) => (
                <li key={`${index}-${warning}`}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
        <p className={styles.note}>
          This replaces &quot;{currentName}&quot; in this browser. Export
          a copy to keep it.
        </p>
        <Button
          variant="outline"
          className={styles.export}
          onClick={onExportCurrent}
        >
          Export current
        </Button>
      </div>
    </ConfirmDialog>
  );
}
