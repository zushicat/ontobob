import { useId, useState } from "react";
import { useEditor } from "../../app/EditorContext";
import type { EditorDraft } from "../../app/sessionReducer";
import { updateClassLink } from "../../domain/commands";
import { Button } from "../ui/Button";
import { EditorPanel } from "./EditorPanel";
import panelStyles from "./EditorPanel.module.css";

type LinkDraft = Extract<EditorDraft, { kind: "link" }>;

export function LinkForm({ draft }: { draft: LinkDraft }) {
  const { doc, run, updateSession, requestCloseDraft } = useEditor();
  const baseId = useId();
  const link = draft.id
    ? doc.classLinks.find((record) => record.id === draft.id)
    : undefined;
  const [kind, setKind] = useState<"subclass" | "disjoint">(
    link?.kind ?? "subclass",
  );
  const [sourceId, setSourceId] = useState(
    link?.sourceId ?? draft.sourceId ?? doc.classes[0]?.id ?? "",
  );
  const [targetId, setTargetId] = useState(
    link?.targetId ?? doc.classes[1]?.id ?? doc.classes[0]?.id ?? "",
  );
  const [error, setError] = useState("");

  const touch = () => {
    updateSession({ type: "setDraftDirty", dirty: true });
  };

  if (!link) {
    return (
      <EditorPanel
        title="Edit class link"
        anchor={draft.anchor}
        onRequestClose={() => {
          void requestCloseDraft();
        }}
        onSubmit={() => undefined}
        error="That item no longer exists."
        hideSubmit
      >
        <></>
      </EditorPanel>
    );
  }

  const sourceName =
    doc.classes.find((record) => record.id === sourceId)?.name ?? "…";
  const targetName =
    doc.classes.find((record) => record.id === targetId)?.name ?? "…";

  const handleSubmit = () => {
    setError("");
    try {
      run((current) =>
        updateClassLink(current, link.id, {
          kind,
          sourceId,
          targetId,
        }),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save");
    }
  };

  return (
    <EditorPanel
      title="Edit class link"
      anchor={draft.anchor}
      onRequestClose={() => {
        void requestCloseDraft();
      }}
      onSubmit={handleSubmit}
      error={error}
    >
      <label htmlFor={`${baseId}-relationship`}>Relationship</label>
      <select
        id={`${baseId}-relationship`}
        value={kind}
        onChange={(event) => {
          setKind(event.target.value as "subclass" | "disjoint");
          setError("");
          touch();
        }}
      >
        <option value="subclass">Subclass of</option>
        <option value="disjoint">Disjoint with</option>
      </select>

      <label htmlFor={`${baseId}-from`}>From</label>
      <select
        id={`${baseId}-from`}
        value={sourceId}
        onChange={(event) => {
          setSourceId(event.target.value);
          setError("");
          touch();
        }}
      >
        {doc.classes.map((record) => (
          <option key={record.id} value={record.id}>
            {record.name}
          </option>
        ))}
      </select>

      <label htmlFor={`${baseId}-to`}>To</label>
      <select
        id={`${baseId}-to`}
        value={targetId}
        onChange={(event) => {
          setTargetId(event.target.value);
          setError("");
          touch();
        }}
      >
        {doc.classes.map((record) => (
          <option key={record.id} value={record.id}>
            {record.name}
          </option>
        ))}
      </select>

      {kind === "subclass" && (
        <div className={panelStyles.row}>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSourceId(targetId);
              setTargetId(sourceId);
              setError("");
              touch();
            }}
          >
            Swap
          </Button>
        </div>
      )}

      <div className={panelStyles.preview}>
        {kind === "subclass"
          ? `${sourceName} is a subclass of ${targetName}`
          : `Nothing can be both ${sourceName} and ${targetName}`}
      </div>
    </EditorPanel>
  );
}
