import { useState, type Ref } from "react";
import { useEditor } from "../../app/EditorContext";
import { centerOn, type Viewport } from "../../canvas/camera";
import {
  completeConnectionsOf,
  propertyConnectionSummaries,
} from "../../domain/queries";
import styles from "./FindPanel.module.css";

export function FindPanel({
  viewport,
  searchRef,
}: {
  viewport: Viewport;
  searchRef?: Ref<HTMLInputElement>;
}) {
  const { doc, session, updateSession, openDraft } = useEditor();
  const [query, setQuery] = useState("");
  const lower = query.trim().toLowerCase();
  const matches = (name: string) =>
    name.toLowerCase().includes(lower);

  const classes = doc.classes.filter((record) => matches(record.name));
  const individuals = doc.individuals.filter((record) =>
    matches(record.name),
  );
  const properties = doc.properties.filter((record) =>
    matches(record.name),
  );
  const total = classes.length + individuals.length + properties.length;

  const focusCanvasLabel = (label: string) => {
    requestAnimationFrame(() => {
      const element = document.querySelector<HTMLElement>(
        `[aria-label=${JSON.stringify(label)}]`,
      );
      element?.focus();
    });
  };

  const chooseNode = (
    kind: "class" | "individual",
    id: string,
    name: string,
  ) => {
    const position = doc.positions.find(
      (candidate) => candidate.nodeId === id,
    );
    updateSession({
      type: "showLayers",
      layers: [kind === "class" ? "classes" : "individuals"],
    });
    updateSession({ type: "select", id });
    if (position) {
      updateSession({
        type: "setCamera",
        camera: centerOn(
          session.camera,
          { x: position.x, y: position.y },
          viewport,
        ),
      });
    }
    updateSession({ type: "setPanel", panel: null });
    focusCanvasLabel(`${kind} ${name}`);
  };

  const chooseProperty = (id: string) => {
    const property = doc.properties.find((record) => record.id === id);
    if (!property) return;
    const complete = completeConnectionsOf(doc, id);
    if (complete.length === 0) {
      void openDraft({ kind: "property", propertyId: id });
      return;
    }
    const connection = complete[0];
    const endpoint = doc.positions.find(
      (position) =>
        position.nodeId === connection.domainId ||
        position.nodeId === connection.rangeId,
    );
    if (endpoint) {
      updateSession({ type: "showLayers", layers: ["classes"] });
      updateSession({
        type: "setCamera",
        camera: centerOn(
          session.camera,
          { x: endpoint.x, y: endpoint.y },
          viewport,
        ),
      });
    }
    updateSession({ type: "select", id: connection.id });
    updateSession({ type: "setPanel", panel: null });
    const from = doc.classes.find(
      (record) => record.id === connection.domainId,
    )?.name;
    const to = doc.classes.find(
      (record) => record.id === connection.rangeId,
    )?.name;
    if (from && to) {
      focusCanvasLabel(`property ${from} ${property.name} ${to}`);
    }
  };

  return (
    <div className={styles.content}>
      <input
        ref={searchRef}
        aria-label="Search by name"
        placeholder="Search by name"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className={styles.scroll}>
        {total === 0 && <p className={styles.empty}>No matches</p>}
        {classes.map((record) => (
          <button
            key={record.id}
            type="button"
            className={styles.result}
            onClick={() => chooseNode("class", record.id, record.name)}
          >
            <span>{record.name}</span>
            <small>class</small>
          </button>
        ))}
        {individuals.map((record) => (
          <button
            key={record.id}
            type="button"
            className={styles.result}
            onClick={() =>
              chooseNode("individual", record.id, record.name)
            }
          >
            <span>{record.name}</span>
            <small>individual</small>
          </button>
        ))}
        {properties.map((record) => {
          const summaries = propertyConnectionSummaries(doc, record.id);
          return (
            <button
              key={record.id}
              type="button"
              className={styles.result}
              onClick={() => chooseProperty(record.id)}
            >
              <span>{record.name}</span>
              <small>
                {summaries.join(" · ") || "No class connections"}
              </small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
