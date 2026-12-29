import { useEffect, useId, useState } from "react";
import { useEditor } from "../../app/EditorContext";
import type { EditorDraft } from "../../app/sessionReducer";
import { createClassLink, createConnection } from "../../domain/commands";
import { defaultEnv } from "../../domain/ids";
import { cleanName } from "../../domain/names";
import {
  completeConnectionsOf,
  propertyConnectionSummaries,
} from "../../domain/queries";
import { Button } from "../ui/Button";
import { EditorPanel } from "./EditorPanel";
import panelStyles from "./EditorPanel.module.css";
import styles from "./ConnectionForm.module.css";

type ConnectionDraft = Extract<EditorDraft, { kind: "connection" }>;
type Relationship = "property" | "subclass" | "disjoint";

export function ConnectionForm({ draft }: { draft: ConnectionDraft }) {
  const { doc, session, run, updateSession, notify, requestCloseDraft } =
    useEditor();
  const baseId = useId();
  const fieldId = (name: string) => `${baseId}-${name}`;
  const fixed = draft.propertyId !== undefined;
  const fixedProperty = draft.propertyId
    ? doc.properties.find((record) => record.id === draft.propertyId)
    : undefined;
  const missingFixed = fixed && !fixedProperty;

  const [relationship, setRelationship] = useState<Relationship>("property");
  const [sourceId, setSourceId] = useState(
    draft.domainId ?? doc.classes[0]?.id ?? "",
  );
  const [propertyQuery, setPropertyQuery] = useState(
    fixedProperty?.name ?? "",
  );
  const [target, setTarget] = useState("");
  const [newClassName, setNewClassName] = useState("");
  const [error, setError] = useState("");

  const touch = () => {
    updateSession({ type: "setDraftDirty", dirty: true });
  };

  useEffect(() => {
    const pick = session.pick;
    if (!pick || pick.role !== "connection.range") return;
    if (!doc.classes.some((record) => record.id === pick.nodeId)) return;
    setTarget(pick.nodeId);
    setNewClassName("");
    setError("");
    updateSession({ type: "setDraftDirty", dirty: true });
  }, [session.pick, doc.classes, updateSession]);

  const cleanQuery = cleanName(propertyQuery);
  const existingProperty =
    !fixed && cleanQuery
      ? doc.properties.find((record) => record.name === cleanQuery)
      : undefined;
  const resolvedProperty = fixedProperty ?? existingProperty;
  const summaries = resolvedProperty
    ? propertyConnectionSummaries(doc, resolvedProperty.id)
    : [];
  const suggestions =
    !fixed && cleanQuery
      ? doc.properties
          .filter((record) =>
            record.name.toLowerCase().includes(cleanQuery.toLowerCase()),
          )
          .slice(0, 6)
      : [];

  const sourceName =
    doc.classes.find((record) => record.id === sourceId)?.name ?? "";
  const cleanNewName = cleanName(newClassName);
  const targetClass =
    target && target !== ":new"
      ? doc.classes.find((record) => record.id === target)
      : undefined;
  const targetName =
    target === ":new"
      ? cleanNewName || "…"
      : targetClass?.name ?? "…";
  const propertyName =
    resolvedProperty?.name ?? (cleanQuery || "…");

  const duplicateError =
    relationship === "property" &&
    resolvedProperty &&
    sourceId &&
    targetClass &&
    doc.propertyConnections.some(
      (connection) =>
        connection.propertyId === resolvedProperty.id &&
        connection.domainId === sourceId &&
        connection.rangeId === targetClass.id,
    )
      ? `"${resolvedProperty.name}" already applies to ${sourceName} → ${targetClass.name}.`
      : "";

  const propertyNamespaceError =
    relationship === "property" &&
    !fixed &&
    cleanQuery &&
    !existingProperty &&
    (doc.classes.some((record) => record.name === cleanQuery) ||
      doc.individuals.some((record) => record.name === cleanQuery))
      ? `"${cleanQuery}" is already used by a class or individual.`
      : "";

  const newClassExistsError =
    target === ":new" &&
    cleanNewName &&
    (doc.classes.some((record) => record.name === cleanNewName) ||
      doc.individuals.some((record) => record.name === cleanNewName) ||
      doc.properties.some((record) => record.name === cleanNewName))
      ? `"${cleanNewName}" already exists.`
      : "";

  const liveIssue =
    duplicateError || propertyNamespaceError || newClassExistsError;

  const handleSubmit = () => {
    setError("");
    if (missingFixed) {
      setError("That item no longer exists.");
      return;
    }
    if (!sourceId) {
      setError("Choose a from class.");
      return;
    }
    if (!target) {
      setError("Choose or create a target class.");
      return;
    }

    let targetChoice:
      | { kind: "existing"; id: string }
      | { kind: "new"; name: string; at: typeof draft.at };
    let resolvedTargetName: string;
    if (target === ":new") {
      if (!cleanNewName) {
        setError("Enter a name");
        return;
      }
      if (
        doc.classes.some((record) => record.name === cleanNewName) ||
        doc.individuals.some((record) => record.name === cleanNewName) ||
        doc.properties.some((record) => record.name === cleanNewName)
      ) {
        return;
      }
      targetChoice = {
        kind: "new",
        name: cleanNewName,
        at: draft.at,
      };
      resolvedTargetName = cleanNewName;
    } else {
      if (!targetClass) {
        setError("Choose a target class.");
        return;
      }
      targetChoice = { kind: "existing", id: targetClass.id };
      resolvedTargetName = targetClass.name;
    }

    try {
      if (relationship === "property") {
        let propertyChoice:
          | { kind: "existing"; id: string }
          | { kind: "new"; name: string };
        if (fixedProperty) {
          propertyChoice = { kind: "existing", id: fixedProperty.id };
        } else if (existingProperty) {
          propertyChoice = { kind: "existing", id: existingProperty.id };
        } else {
          if (!cleanQuery) {
            setError("Enter a property name.");
            return;
          }
          if (
            doc.classes.some((record) => record.name === cleanQuery) ||
            doc.individuals.some((record) => record.name === cleanQuery)
          ) {
            return;
          }
          propertyChoice = { kind: "new", name: cleanQuery };
        }

        if (resolvedProperty && target !== ":new") {
          const duplicate = doc.propertyConnections.some(
            (connection) =>
              connection.propertyId === resolvedProperty.id &&
              connection.domainId === sourceId &&
              connection.rangeId === target,
          );
          if (duplicate) {
            return;
          }
        }

        const result = run((current) =>
          createConnection(
            current,
            {
              property: propertyChoice,
              domainId: sourceId,
              range: targetChoice,
            },
            defaultEnv,
          ),
        );
        const created = result.doc.propertyConnections.find(
          (connection) => connection.id === result.focus,
        );
        const property = result.doc.properties.find(
          (record) => record.id === created?.propertyId,
        );
        const name =
          property?.name ??
          resolvedProperty?.name ??
          (propertyChoice.kind === "new" ? propertyChoice.name : "");
        const count = created
          ? completeConnectionsOf(result.doc, created.propertyId).length
          : 0;
        let message = `Connected ${sourceName} → ${name} → ${resolvedTargetName}`;
        if (count > 1) {
          message += ` · ${name} now has ${count} class connections`;
        }
        notify(message);
      } else {
        run((current) =>
          createClassLink(
            current,
            {
              kind: relationship,
              sourceId,
              target: targetChoice,
            },
            defaultEnv,
          ),
        );
        notify(
          relationship === "subclass"
            ? `Connected ${sourceName} → ${resolvedTargetName}`
            : `Marked ${sourceName} and ${resolvedTargetName} as disjoint`,
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save");
    }
  };

  const swap = () => {
    if (!targetClass) return;
    setSourceId(targetClass.id);
    setTarget(sourceId);
    setError("");
    touch();
  };

  return (
    <EditorPanel
      title={
        fixed
          ? fixedProperty
            ? `Add connection to ${fixedProperty.name}`
            : "Add connection"
          : "Connect class"
      }
      anchor={draft.anchor}
      onRequestClose={() => {
        void requestCloseDraft();
      }}
      onSubmit={handleSubmit}
      error={missingFixed ? "That item no longer exists." : error}
      hideSubmit={missingFixed}
    >
      <label htmlFor={fieldId("relationship")}>Relationship</label>
      <select
        id={fieldId("relationship")}
        value={relationship}
        disabled={fixed}
        onChange={(event) => {
          setRelationship(event.target.value as Relationship);
          setError("");
          touch();
        }}
      >
        <option value="property">Property</option>
        <option value="subclass">Subclass of</option>
        <option value="disjoint">Disjoint with</option>
      </select>

      <label htmlFor={fieldId("from")}>From</label>
      <select
        id={fieldId("from")}
        value={sourceId}
        onChange={(event) => {
          setSourceId(event.target.value);
          setError("");
          touch();
        }}
      >
        <option value="">Choose…</option>
        {doc.classes.map((record) => (
          <option key={record.id} value={record.id}>
            {record.name}
          </option>
        ))}
      </select>

      {relationship === "property" && (
        <div className={styles.propertyField}>
          <label>
            Property
            <input
              autoFocus={!fixed}
              value={propertyQuery}
              placeholder="owns"
              disabled={fixed}
              onChange={(event) => {
                setPropertyQuery(event.target.value);
                setError("");
                touch();
              }}
            />
          </label>
          {suggestions.length > 0 && (
            <div className={styles.suggestions}>
              {suggestions.map((record) => {
                const recordSummaries = propertyConnectionSummaries(
                  doc,
                  record.id,
                );
                return (
                  <button
                    key={record.id}
                    type="button"
                    className={styles.suggestion}
                    onClick={() => {
                      setPropertyQuery(record.name);
                      setError("");
                      touch();
                    }}
                  >
                    <b>{record.name}</b>{" "}
                    <small>
                      {recordSummaries.join(" · ") || "No class connections"}
                    </small>
                  </button>
                );
              })}
            </div>
          )}
          {resolvedProperty ? (
            <small className={panelStyles.hint}>
              Use existing property "{resolvedProperty.name}" — {summaries.join(
                " · ",
              ) || "No class connections"}. Adds another connection to the
              same property.
            </small>
          ) : cleanQuery ? (
            <small className={panelStyles.hint}>
              Create new property "{cleanQuery}".
            </small>
          ) : null}
        </div>
      )}

      <label htmlFor={fieldId("to")}>To</label>
      <select
        id={fieldId("to")}
        value={target}
        onChange={(event) => {
          setTarget(event.target.value);
          if (event.target.value !== ":new") setNewClassName("");
          setError("");
          touch();
        }}
      >
        <option value="">Choose…</option>
        {doc.classes.map((record) => (
          <option key={record.id} value={record.id}>
            {record.name}
          </option>
        ))}
        <option value=":new">＋ Create new class</option>
      </select>

      {target === ":new" && (
        <label>
          New class name
          <input
            value={newClassName}
            placeholder="Water"
            onChange={(event) => {
              setNewClassName(event.target.value);
              setError("");
              touch();
            }}
          />
        </label>
      )}

      <div className={styles.actionRow}>
        {targetClass &&
          (relationship === "property" || relationship === "subclass") && (
            <Button type="button" variant="outline" onClick={swap}>
              Swap
            </Button>
          )}
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            updateSession({ type: "startPicking", role: "connection.range" });
          }}
        >
          Pick on board
        </Button>
      </div>

      <div className={panelStyles.preview}>
        {relationship === "property" && (
          <>
            <div>
              {sourceName || "…"} —{propertyName}→ {targetName}
            </div>
            {resolvedProperty && summaries.length > 0 && (
              <div className={panelStyles.previewMuted}>
                Adds a second connection to {resolvedProperty.name};{" "}
                {summaries.join(" · ")} stays.
              </div>
            )}
          </>
        )}
        {relationship === "subclass" && (
          <div>
            {sourceName || "…"} is a subclass of {targetName}
          </div>
        )}
        {relationship === "disjoint" && (
          <div>
            Nothing can be both {sourceName || "…"} and {targetName}
          </div>
        )}
      </div>

      {liveIssue && !missingFixed && (
        <small role="alert" className={panelStyles.warning}>
          {liveIssue}
        </small>
      )}
    </EditorPanel>
  );
}
