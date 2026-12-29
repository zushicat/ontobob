import { useId, useState } from "react";
import { useEditor } from "../../app/EditorContext";
import type { EditorDraft } from "../../app/sessionReducer";
import { addAssertion, updateAssertion } from "../../domain/commands";
import { defaultEnv } from "../../domain/ids";
import {
  completeConnectionsOf,
  matchingConnections,
  propertyConnectionSummaries,
} from "../../domain/queries";
import { EditorPanel } from "./EditorPanel";
import panelStyles from "./EditorPanel.module.css";
import styles from "./FactForm.module.css";

type FactDraft = Extract<EditorDraft, { kind: "fact" }>;

export function FactForm({ draft }: { draft: FactDraft }) {
  const { doc, run, updateSession, requestCloseDraft } = useEditor();
  const baseId = useId();
  const editing = draft.id !== undefined;
  const existing = editing
    ? doc.assertions.find((record) => record.id === draft.id)
    : undefined;
  const missing = editing && !existing;
  const [subjectId, setSubjectId] = useState(
    existing?.subjectId ??
      draft.subjectId ??
      doc.individuals[0]?.id ??
      "",
  );
  const [propertyId, setPropertyId] = useState(
    existing?.propertyId ?? doc.properties[0]?.id ?? "",
  );
  const [objectId, setObjectId] = useState(
    existing?.objectId ?? doc.individuals[0]?.id ?? "",
  );
  const [error, setError] = useState("");

  const touch = () => {
    updateSession({ type: "setDraftDirty", dirty: true });
  };

  const missingData =
    doc.individuals.length === 0 || doc.properties.length === 0;

  const property = doc.properties.find((record) => record.id === propertyId);
  const complete = propertyId
    ? completeConnectionsOf(doc, propertyId)
    : [];
  const summaries = propertyId
    ? propertyConnectionSummaries(doc, propertyId)
    : [];
  const subjectName =
    doc.individuals.find((record) => record.id === subjectId)?.name ?? "";
  const objectName =
    doc.individuals.find((record) => record.id === objectId)?.name ?? "";
  const propertyName = property?.name ?? "";
  const hasWarning = Boolean(
    propertyId &&
      subjectId &&
      objectId &&
      matchingConnections(doc, { subjectId, propertyId, objectId })
        .length === 0,
  );

  const handleSubmit = () => {
    setError("");
    try {
      if (editing && draft.id) {
        run((current) =>
          updateAssertion(current, draft.id as string, {
            subjectId,
            propertyId,
            objectId,
          }),
        );
      } else {
        run((current) =>
          addAssertion(
            current,
            { subjectId, propertyId, objectId },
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
      title={editing ? "Edit fact" : "Add fact"}
      anchor={draft.anchor}
      onRequestClose={() => {
        void requestCloseDraft();
      }}
      onSubmit={handleSubmit}
      error={missing ? "That item no longer exists." : error}
      hideSubmit={missing || missingData}
    >
      {missingData ? (
        <p className={panelStyles.hint}>
          Add an individual and a property first.
        </p>
      ) : (
        <>
          <label htmlFor={`${baseId}-subject`}>Subject</label>
          <select
            id={`${baseId}-subject`}
            autoFocus
            value={subjectId}
            onChange={(event) => {
              setSubjectId(event.target.value);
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

          <label htmlFor={`${baseId}-property`}>Property</label>
          <select
            id={`${baseId}-property`}
            value={propertyId}
            onChange={(event) => {
              setPropertyId(event.target.value);
              setError("");
              touch();
            }}
          >
            {doc.properties.map((record) => (
              <option key={record.id} value={record.id}>
                {record.name}
              </option>
            ))}
          </select>

          <label htmlFor={`${baseId}-object`}>Object</label>
          <select
            id={`${baseId}-object`}
            value={objectId}
            onChange={(event) => {
              setObjectId(event.target.value);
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

          {property && (
            <div className={styles.hintBox}>
              {complete.length === 0 ? (
                <p>
                  {`"${propertyName}" has no complete class connections yet. The fact can still be saved.`}
                </p>
              ) : (
                <p>
                  {`"${propertyName}" applies to: ${summaries.join(" · ")}.`}
                </p>
              )}
              {hasWarning && (
                <div className={panelStyles.warning}>
                  {`Expected ${subjectName} → ${propertyName} → ${objectName} on one of the listed connections. Types differ or are missing. You can still save.`}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </EditorPanel>
  );
}
