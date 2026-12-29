import { useId, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { useEditor } from "../../app/EditorContext";
import type { EditorDraft } from "../../app/sessionReducer";
import { updateProperty } from "../../domain/commands";
import { defaultEnv } from "../../domain/ids";
import {
  connectionsOf,
  factsOfProperty,
  nameOf,
} from "../../domain/queries";
import type { ConnectionId } from "../../domain/types";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { EditorPanel } from "./EditorPanel";
import panelStyles from "./EditorPanel.module.css";
import styles from "./PropertyForm.module.css";

type PropertyDraft = Extract<EditorDraft, { kind: "property" }>;
type Row = {
  key: string;
  id?: ConnectionId;
  domainId: string;
  rangeId: string;
};

export function PropertyForm({ draft }: { draft: PropertyDraft }) {
  const {
    doc,
    run,
    updateSession,
    requestCloseDraft,
    openDraft,
  } = useEditor();
  const baseId = useId();
  const property = doc.properties.find(
    (record) => record.id === draft.propertyId,
  );
  const initialRows: Row[] = property
    ? connectionsOf(doc, property.id).map((connection) => ({
        key: connection.id,
        id: connection.id,
        domainId: connection.domainId ?? "",
        rangeId: connection.rangeId ?? "",
      }))
    : [];

  const [name, setName] = useState(property?.name ?? "");
  const [transitive, setTransitive] = useState(
    property?.transitive === true,
  );
  const [inverseOfId, setInverseOfId] = useState(
    property?.inverseOfId ?? "",
  );
  const [rows, setRows] = useState<Row[]>(initialRows);
  const [expandedKey, setExpandedKey] = useState<string | null>(() => {
    if (
      draft.focusConnectionId &&
      initialRows.some((row) => row.key === draft.focusConnectionId)
    ) {
      return draft.focusConnectionId;
    }
    return initialRows[0]?.key ?? null;
  });
  const newRowCounter = useRef(0);
  const [error, setError] = useState("");

  const touch = () => {
    updateSession({ type: "setDraftDirty", dirty: true });
  };

  const classLabel = (id: string) =>
    id ? (nameOf(doc, id) ?? id) : "No class";

  const updateRow = (key: string, patch: Partial<Row>) => {
    setRows((previous) =>
      previous.map((row) =>
        row.key === key ? { ...row, ...patch } : row,
      ),
    );
    setError("");
    touch();
  };

  const removeRow = (key: string) => {
    setRows((previous) => previous.filter((row) => row.key !== key));
    setExpandedKey((previous) => (previous === key ? null : previous));
    setError("");
    touch();
  };

  const addRow = () => {
    newRowCounter.current += 1;
    const key = `new-${newRowCounter.current}`;
    setRows((previous) => [
      ...previous,
      { key, domainId: "", rangeId: "" },
    ]);
    setExpandedKey(key);
    setError("");
    touch();
  };

  const swapRow = (key: string) => {
    setRows((previous) =>
      previous.map((row) =>
        row.key === key
          ? { ...row, domainId: row.rangeId, rangeId: row.domainId }
          : row,
      ),
    );
    setError("");
    touch();
  };

  if (!property) {
    return (
      <EditorPanel
        title="Edit property"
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

  const facts = factsOfProperty(doc, draft.propertyId);

  const inverseOptions = doc.properties
    .filter((record) => record.id !== draft.propertyId)
    .map((record) => {
      const conflicting =
        record.inverseOfId !== undefined &&
        record.inverseOfId !== draft.propertyId;
      const otherName =
        conflicting && record.inverseOfId
          ? (nameOf(doc, record.inverseOfId) ?? record.inverseOfId)
          : "";
      return {
        id: record.id,
        label: conflicting
          ? `${record.name} (inverse of ${otherName})`
          : record.name,
        disabled: conflicting,
      };
    });

  const handleSubmit = () => {
    setError("");
    const submitted: Array<{
      id?: ConnectionId;
      domainId?: string;
      rangeId?: string;
    }> = [];
    for (const row of rows) {
      if (!row.id && !row.domainId && !row.rangeId) continue;
      if (!row.id && (!row.domainId || !row.rangeId)) {
        setError("Choose both classes for a new connection.");
        return;
      }
      if (!row.domainId && !row.rangeId) continue;
      submitted.push({
        id: row.id,
        domainId: row.domainId || undefined,
        rangeId: row.rangeId || undefined,
      });
    }
    const seen = new Set<string>();
    for (const row of submitted) {
      const key = `${row.domainId ?? ""}|${row.rangeId ?? ""}`;
      if (seen.has(key)) {
        setError("This connection already exists.");
        return;
      }
      seen.add(key);
    }
    try {
      run((current) =>
        updateProperty(
          current,
          {
            propertyId: draft.propertyId,
            name,
            transitive,
            inverseOfId: inverseOfId || undefined,
            connections: submitted,
            focusConnectionId: draft.focusConnectionId,
          },
          defaultEnv,
        ),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save");
    }
  };

  return (
    <EditorPanel
      title={`Edit property · ${property.name}`}
      anchor={draft.anchor}
      onRequestClose={() => {
        void requestCloseDraft();
      }}
      onSubmit={handleSubmit}
      error={error}
      footerStart={
        <Button
          type="button"
          variant="ghost"
          tone="danger"
          onClick={() => {
            void openDraft({
              kind: "remove",
              target: { kind: "property", id: draft.propertyId },
              anchor: draft.anchor,
            });
          }}
        >
          Delete property
        </Button>
      }
    >
      <label>
        Name
        <input
          autoFocus
          value={name}
          placeholder="drinks"
          onChange={(event) => {
            setName(event.target.value);
            setError("");
            touch();
          }}
        />
      </label>

      <div className={styles.section}>
        <span className={panelStyles.sectionTitle}>
          Class connections ({rows.length})
        </span>
        {rows.length === 0 && (
          <span className={panelStyles.hint}>No class connections</span>
        )}
        {rows.map((row) =>
          expandedKey === row.key ? (
            <div key={row.key} className={`${styles.connectionRow} ${styles.expanded}`}>
              <div className={styles.rowControls}>
                <div className={styles.selectField}>
                  <label htmlFor={`${baseId}-from-${row.key}`}>
                    From
                  </label>
                  <select
                    id={`${baseId}-from-${row.key}`}
                    value={row.domainId}
                    onChange={(event) =>
                      updateRow(row.key, {
                        domainId: event.target.value,
                      })
                    }
                  >
                    <option value="">No class</option>
                    {doc.classes.map((record) => (
                      <option key={record.id} value={record.id}>
                        {record.name}
                      </option>
                    ))}
                  </select>
                </div>
                <span className={styles.arrow} aria-hidden="true">
                  →
                </span>
                <div className={styles.selectField}>
                  <label htmlFor={`${baseId}-to-${row.key}`}>To</label>
                  <select
                    id={`${baseId}-to-${row.key}`}
                    value={row.rangeId}
                    onChange={(event) =>
                      updateRow(row.key, {
                        rangeId: event.target.value,
                      })
                    }
                  >
                    <option value="">No class</option>
                    {doc.classes.map((record) => (
                      <option key={record.id} value={record.id}>
                        {record.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className={styles.rowActions}>
                <Button
                  type="button"
                  variant="outline"
                  className={styles.smallButton}
                  onClick={() => swapRow(row.key)}
                >
                  Swap
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className={styles.smallButton}
                  onClick={() => setExpandedKey(null)}
                >
                  Done
                </Button>
                <IconButton
                  label="Remove connection"
                  onClick={() => removeRow(row.key)}
                >
                  <X aria-hidden="true" />
                </IconButton>
              </div>
            </div>
          ) : (
            <div key={row.key} className={styles.connectionRow}>
              <button
                type="button"
                className={styles.summary}
                onClick={() => setExpandedKey(row.key)}
              >
                {classLabel(row.domainId)} → {classLabel(row.rangeId)}
              </button>
              <Button
                type="button"
                variant="ghost"
                className={styles.smallButton}
                onClick={() => setExpandedKey(row.key)}
              >
                Edit
              </Button>
              <IconButton
                label="Remove connection"
                onClick={() => removeRow(row.key)}
              >
                <X aria-hidden="true" />
              </IconButton>
            </div>
          ),
        )}
        <Button
          type="button"
          variant="outline"
          className={styles.addButton}
          onClick={addRow}
        >
          <Plus aria-hidden="true" />
          Add class connection
        </Button>
      </div>

      <div className={styles.section}>
        <span className={panelStyles.sectionTitle}>
          Rules (stored in the model; the reasoner uses them)
        </span>
        <label className={panelStyles.checkbox}>
          <input
            type="checkbox"
            checked={transitive}
            onChange={(event) => {
              setTransitive(event.target.checked);
              setError("");
              touch();
            }}
          />
          Transitive
        </label>
        <label htmlFor={`${baseId}-inverse`}>Inverse of</label>
        <select
          id={`${baseId}-inverse`}
          value={inverseOfId}
          onChange={(event) => {
            setInverseOfId(event.target.value);
            setError("");
            touch();
          }}
        >
          <option value="">None</option>
          {inverseOptions.map((option) => (
            <option
              key={option.id}
              value={option.id}
              disabled={option.disabled}
            >
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className={styles.facts}>
        <span>
          {facts.length}{" "}
          {facts.length === 1 ? "fact uses" : "facts use"}{" "}
          {property.name}
        </span>
        <Button
          type="button"
          variant="outline"
          className={styles.smallButton}
          disabled={facts.length === 0}
          onClick={() => {
            updateSession({ type: "showLayers", layers: ["individuals"] });
            if (facts[0]) {
              updateSession({ type: "select", id: facts[0].id });
            }
          }}
        >
          Show facts
        </Button>
      </div>
    </EditorPanel>
  );
}
