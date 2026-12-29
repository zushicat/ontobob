import { useEditor } from "../../app/EditorContext";
import { centerOn, type Viewport } from "../../canvas/camera";
import { project } from "../../canvas/project";
import { route } from "../../canvas/route";
import { statedFacts, type StatedFactEntry } from "../../semantics/labels";
import styles from "./FactsPanel.module.css";

const GROUPS: Array<{ label: string; kinds: StatedFactEntry["kind"][] }> = [
  { label: "Facts", kinds: ["assertion"] },
  { label: "Types", kinds: ["membership"] },
  { label: "Class relations", kinds: ["subclass", "disjoint"] },
];

export function FactsPanel({ viewport }: { viewport: Viewport }) {
  const { doc, session, updateSession } = useEditor();
  const entries = statedFacts(doc);

  const show = (entry: StatedFactEntry) => {
    const all = project(doc, {
      layers: { classes: true, individuals: true },
    });
    const line = route(all.nodes, all.edges).find(
      (item) => item.id === entry.id,
    );
    updateSession({ type: "showLayers", layers: entry.layers });
    updateSession({ type: "select", id: entry.id });
    if (line) {
      updateSession({
        type: "setCamera",
        camera: centerOn(session.camera, { x: line.x, y: line.y }, viewport),
      });
    }
    updateSession({ type: "setPanel", panel: null });
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>("button.edge.selected")?.focus();
    });
  };

  return (
    <div className={styles.content}>
      <p className={styles.note}>
        Facts stated in the graph. Inferred facts are not listed here; class
        connections live in Properties.
      </p>
      <div className={styles.scroll}>
        {entries.length === 0 ? (
          <p className={styles.empty}>
            No stated facts yet. Add a type, a class relation or a fact on the
            canvas.
          </p>
        ) : (
          GROUPS.map((group) => {
            const rows = entries.filter((entry) =>
              group.kinds.includes(entry.kind),
            );
            if (rows.length === 0) return null;
            return (
              <section
                key={group.label}
                className={styles.group}
                aria-label={group.label}
              >
                <h3 className={styles.groupHead}>
                  {group.label} · {rows.length}
                </h3>
                {rows.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={styles.row}
                    data-fact-kind={entry.kind}
                    onClick={() => show(entry)}
                  >
                    {entry.sentence}
                  </button>
                ))}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
