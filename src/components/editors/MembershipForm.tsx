import { useId, useState } from "react";
import { useEditor } from "../../app/EditorContext";
import type { EditorDraft } from "../../app/sessionReducer";
import { addMembership, updateMembership } from "../../domain/commands";
import { defaultEnv } from "../../domain/ids";
import { EditorPanel } from "./EditorPanel";
import panelStyles from "./EditorPanel.module.css";

type MembershipDraft = Extract<EditorDraft, { kind: "membership" }>;

export function MembershipForm({
  draft,
}: {
  draft: MembershipDraft;
}) {
  const { doc, run, updateSession, requestCloseDraft } = useEditor();
  const baseId = useId();
  const editing = draft.id !== undefined;
  const existing = editing
    ? doc.memberships.find((record) => record.id === draft.id)
    : undefined;
  const missing = editing && !existing;
  const [individualId, setIndividualId] = useState(
    existing?.individualId ??
      draft.individualId ??
      doc.individuals[0]?.id ??
      "",
  );
  const [classId, setClassId] = useState(
    existing?.classId ?? draft.classId ?? doc.classes[0]?.id ?? "",
  );
  const [error, setError] = useState("");

  const touch = () => {
    updateSession({ type: "setDraftDirty", dirty: true });
  };

  const blocked = doc.individuals.length === 0 || doc.classes.length === 0;

  const handleSubmit = () => {
    setError("");
    if (blocked) return;
    try {
      if (editing && draft.id) {
        run((current) =>
          updateMembership(current, draft.id as string, {
            individualId,
            classId,
          }),
        );
      } else {
        run((current) =>
          addMembership(
            current,
            { individualId, classId },
            defaultEnv,
          ),
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save");
    }
  };

  return (
    <EditorPanel
      title={editing ? "Edit membership" : "Add membership"}
      anchor={draft.anchor}
      onRequestClose={() => {
        void requestCloseDraft();
      }}
      onSubmit={handleSubmit}
      error={missing ? "That item no longer exists." : error}
      hideSubmit={missing}
      submitDisabled={blocked}
    >
      {blocked ? (
        <p className={panelStyles.hint}>
          Add an individual and a class first.
        </p>
      ) : (
        <>
          <label htmlFor={`${baseId}-individual`}>Individual</label>
          <select
            id={`${baseId}-individual`}
            autoFocus
            value={individualId}
            onChange={(event) => {
              setIndividualId(event.target.value);
              setError("");
              touch();
            }}
          >
            {doc.individuals.map((record) => (
              <option key={record.id} value={record.id}>
                {record.name}
              </option>
            ))}
          </select>
          <label htmlFor={`${baseId}-class`}>Class</label>
          <select
            id={`${baseId}-class`}
            value={classId}
            onChange={(event) => {
              setClassId(event.target.value);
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
        </>
      )}
    </EditorPanel>
  );
}
