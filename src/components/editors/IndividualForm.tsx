import { useId, useState } from "react";
import { useEditor } from "../../app/EditorContext";
import type { EditorDraft } from "../../app/sessionReducer";
import { addIndividual, renameEntity } from "../../domain/commands";
import { defaultEnv } from "../../domain/ids";
import { nameOf } from "../../domain/queries";
import { Button } from "../ui/Button";
import { EditorPanel } from "./EditorPanel";
import panelStyles from "./EditorPanel.module.css";
import styles from "./IndividualForm.module.css";

type IndividualDraft = Extract<EditorDraft, { kind: "individual" }>;

export function IndividualForm({ draft }: { draft: IndividualDraft }) {
  const { doc, run, updateSession, requestCloseDraft, openDraft } =
    useEditor();
  const baseId = useId();
  const editing = draft.id !== undefined;
  const existing = editing
    ? doc.individuals.find((record) => record.id === draft.id)
    : undefined;
  const missing = editing && !existing;
  const [name, setName] = useState(existing?.name ?? "");
  const [classId, setClassId] = useState(draft.classId ?? "");
  const [error, setError] = useState("");

  const touch = () => {
    updateSession({ type: "setDraftDirty", dirty: true });
  };

  const handleSubmit = () => {
    setError("");
    try {
      if (editing && draft.id) {
        run((current) => renameEntity(current, draft.id as string, name));
      } else {
        run((current) =>
          addIndividual(
            current,
            {
              name,
              at: draft.at,
              classId: classId || undefined,
            },
            defaultEnv,
          ),
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save");
    }
  };

  const memberships = existing
    ? doc.memberships.filter(
        (membership) => membership.individualId === existing.id,
      )
    : [];

  return (
    <EditorPanel
      title={
        editing
          ? `Edit individual · ${existing?.name ?? ""}`
          : "Add individual"
      }
      anchor={draft.anchor}
      onRequestClose={() => {
        void requestCloseDraft();
      }}
      onSubmit={handleSubmit}
      error={missing ? "That item no longer exists." : error}
      hideSubmit={missing}
    >
      <label>
        Name
        <input
          autoFocus
          value={name}
          placeholder="Tom"
          onChange={(event) => {
            setName(event.target.value);
            setError("");
            touch();
          }}
        />
      </label>

      {editing && existing ? (
        <div className={styles.classes}>
          <span className={panelStyles.sectionTitle}>Classes</span>
          {memberships.length === 0 && (
            <span className={panelStyles.hint}>No class memberships.</span>
          )}
          <div className={styles.membershipList}>
            {memberships.map((membership) => (
              <Button
                key={membership.id}
                variant="outline"
                className={styles.membershipButton}
                onClick={() => {
                  void openDraft({
                    kind: "membership",
                    id: membership.id,
                    anchor: draft.anchor,
                  });
                }}
              >
                {nameOf(doc, membership.classId) ?? membership.classId}
              </Button>
            ))}
          </div>
          <Button
            variant="outline"
            className={styles.addMembership}
            onClick={() => {
              void openDraft({
                kind: "membership",
                individualId: existing.id,
                anchor: draft.anchor,
              });
            }}
          >
            Add membership
          </Button>
        </div>
      ) : (
        <>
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
            <option value="">No class</option>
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
