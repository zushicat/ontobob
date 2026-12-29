import { Sparkles, TriangleAlert } from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { GraphNode } from "../../canvas/project";
import { ClassGlyph, IndividualGlyph } from "../ui/Glyphs";
import styles from "./NodePlate.module.css";

export type NodePlateProps = {
  node: GraphNode;
  selected: boolean;
  focusNode?: boolean;
  dimmed?: boolean;
  untyped?: boolean;
  onPointerDown(event: ReactPointerEvent<HTMLButtonElement>): void;
  onSelect(id: string): void;
  onOpen(id: string): void;
};

export function NodePlate({
  node,
  selected,
  focusNode = false,
  dimmed = false,
  untyped = false,
  onPointerDown,
  onSelect,
  onOpen,
}: NodePlateProps) {
  const classes = [
    "plate",
    node.kind,
    styles.plate,
    node.kind === "individual" ? styles.individual : undefined,
    selected ? "selected" : undefined,
    selected ? styles.selected : undefined,
    focusNode ? styles.focusNode : undefined,
    dimmed ? styles.dimmed : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={classes}
      style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
      aria-label={`${node.kind} ${node.name}`}
      title={node.name}
      data-node-id={node.id}
      data-dimmed={dimmed ? "true" : undefined}
      data-focus-node={focusNode ? "true" : undefined}
      onPointerDown={onPointerDown}
      onClick={(event) => {
        if (!event.detail) {
          event.stopPropagation();
          onSelect(node.id);
        }
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onOpen(node.id);
      }}
    >
      <span className={styles.glyphTile} aria-hidden="true">
        {node.kind === "class" ? <ClassGlyph /> : <IndividualGlyph />}
      </span>
      <span className={styles.name}>{node.name}</span>
      {node.kind === "individual" && untyped && <small>No class</small>}
      {node.badges?.includes("contradiction") && (
        <span
          className={`${styles.badge} ${styles.contradiction}`}
          title="Contradiction — see Reasoner"
          aria-label="Contradiction"
        >
          <TriangleAlert aria-hidden="true" />
        </span>
      )}
      {node.badges?.includes("constraint") && (
        <span
          className={`${styles.badge} ${styles.constraint}`}
          title="Type constraint — see Reasoner"
          aria-label="Type constraint"
        >
          <Sparkles aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
