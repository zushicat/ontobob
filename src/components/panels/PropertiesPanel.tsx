import { useState, type Ref } from "react";
import { useEditor } from "../../app/EditorContext";
import { countLabel } from "../../app/form-helpers";
import {
  connectionSummary,
  connectionsOf,
  factsOfProperty,
  nameOf,
} from "../../domain/queries";
import styles from "./PropertiesPanel.module.css";

export function PropertiesPanel({
  searchRef,
}: {
  searchRef?: Ref<HTMLInputElement>;
}) {
  const { doc, updateSession, openDraft } = useEditor();
  const [query, setQuery] = useState("");
  const lower = query.trim().toLowerCase();

  const properties = doc.properties.filter((property) => {
    if (!lower) return true;
    if (property.name.toLowerCase().includes(lower)) return true;
    return connectionsOf(doc, property.id).some((connection) => {
      const from = connection.domainId
        ? (nameOf(doc, connection.domainId) ?? "").toLowerCase()
        : "";
      const to = connection.rangeId
        ? (nameOf(doc, connection.rangeId) ?? "").toLowerCase()
        : "";
      return from.includes(lower) || to.includes(lower);
    });
  });

  return (
    <div className={styles.content}>
      <label className={styles.search}>
        <span className={styles.visuallyHidden}>Search properties</span>
        <input
          ref={searchRef}
          aria-label="Search properties"
          placeholder="Search by property or class"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className={styles.scroll}>
        {doc.properties.length === 0 ? (
          <p className={styles.empty}>
            Select a class and choose + → Connect class to create a
            property.
          </p>
        ) : properties.length === 0 ? (
          <p className={styles.empty}>No matches</p>
        ) : (
          properties.map((property) => {
            const connections = connectionsOf(doc, property.id);
            const facts = factsOfProperty(doc, property.id);
            const inverseName =
              property.inverseOfId !== undefined
                ? (nameOf(doc, property.inverseOfId) ??
                  property.inverseOfId)
                : null;
            const secondary =
              connections.length === 0
                ? "No class connections"
                : `${countLabel(connections.length, "connection", "connections")} · ${countLabel(facts.length, "fact", "facts")}`;
            return (
              <div key={property.id} className={styles.property}>
                <button
                  type="button"
                  className={styles.propertyRow}
                  onClick={() => {
                    void openDraft({
                      kind: "property",
                      propertyId: property.id,
                    });
                  }}
                >
                  <span className={styles.propertyHead}>
                    <span className={styles.propertyName}>
                      {property.name}
                    </span>
                    {property.transitive === true && (
                      <span
                        className={styles.badge}
                        title="Transitive"
                      >
                        Transitive
                      </span>
                    )}
                    {inverseName && (
                      <span
                        className={styles.badge}
                        title={`Inverse of ${inverseName}`}
                      >
                        Inverse of {inverseName}
                      </span>
                    )}
                  </span>
                  <small>{secondary}</small>
                </button>
                {connections.length > 0 && (
                  <div className={styles.connections}>
                    {connections.map((connection) => {
                      const complete =
                        connection.domainId !== undefined &&
                        connection.rangeId !== undefined;
                      const partialLabel =
                        connection.domainId === undefined
                          ? "No domain"
                          : connection.rangeId === undefined
                            ? "No range"
                            : "";
                      return (
                        <button
                          key={connection.id}
                          type="button"
                          className={styles.connectionRow}
                          onClick={() => {
                            if (complete) {
                              updateSession({
                                type: "select",
                                id: connection.id,
                              });
                              updateSession({
                                type: "setPanel",
                                panel: null,
                              });
                            } else {
                              void openDraft({
                                kind: "property",
                                propertyId: property.id,
                                focusConnectionId: connection.id,
                              });
                            }
                          }}
                        >
                          <span>{connectionSummary(doc, connection)}</span>
                          {partialLabel && <small>{partialLabel}</small>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
