import { ArrowLeftRight, ArrowRightLeft } from "lucide-react";
import type { EdgeKind } from "../../canvas/project";
import type { RoutedEdge } from "../../canvas/route";
import styles from "./WireLabel.module.css";

export type WireLabelProps = {
  edge: RoutedEdge;
  fromName: string;
  toName: string;
  selected: boolean;
  sibling: boolean;
  connected?: boolean;
  dimmed?: boolean;
  highlighted?: boolean;
  focused?: boolean;
  onSelect(id: string): void;
  onOpen(id: string): void;
  onHoverProperty(propertyId: string | null): void;
};

const kindClass: Record<EdgeKind, string | undefined> = {
  property: styles.property,
  subclass: undefined,
  disjoint: undefined,
  membership: styles.membership,
  assertion: styles.assertion,
  "inferred-type": undefined,
  "inferred-assertion": undefined,
  "inferred-subclass": undefined,
  "inferred-disjoint": undefined,
};

function ariaLabelFor(
  edge: RoutedEdge,
  fromName: string,
  toName: string,
): string {
  switch (edge.kind) {
    case "property":
      return `property ${fromName} ${edge.name} ${toName}`;
    case "subclass":
      return `subclass ${fromName} ${toName}`;
    case "disjoint":
      return `disjoint ${fromName} ${toName}`;
    case "membership":
      return `membership ${fromName} ${toName}`;
    case "assertion":
      return `fact ${fromName} ${edge.name} ${toName}`;
    case "inferred-type":
      return `inferred type ${fromName} ${toName}`;
    case "inferred-assertion":
      return `inferred fact ${fromName} ${edge.name} ${toName}`;
    case "inferred-subclass":
      return `inferred subclass ${fromName} ${toName}`;
    case "inferred-disjoint":
      return `inferred disjoint ${fromName} ${toName}`;
  }
}

export function WireLabel({
  edge,
  fromName,
  toName,
  selected,
  sibling,
  connected = false,
  dimmed = false,
  highlighted = false,
  focused = false,
  onSelect,
  onOpen,
  onHoverProperty,
}: WireLabelProps) {
  const inferred = edge.kind.startsWith("inferred");
  const issue = inferred && edge.hasIssue === true;
  const classes = [
    "edge",
    edge.kind,
    styles.label,
    kindClass[edge.kind],
    selected ? "selected" : undefined,
    selected ? styles.selected : undefined,
    sibling ? "sibling" : undefined,
    sibling ? styles.sibling : undefined,
    highlighted ? "highlighted" : undefined,
    highlighted ? styles.highlighted : undefined,
    focused ? "focused" : undefined,
    focused ? styles.focused : undefined,
    inferred ? "inferred" : undefined,
    inferred ? styles.inferred : undefined,
    issue ? "issue" : undefined,
    issue ? styles.issue : undefined,
    connected ? styles.connected : undefined,
    dimmed ? styles.dimmed : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={classes}
      style={{ left: edge.x, top: edge.y }}
      aria-label={ariaLabelFor(edge, fromName, toName)}
      title={edge.name}
      data-property-id={edge.propertyId}
      data-edge-id={edge.id}
      data-connected={connected ? "true" : undefined}
      data-dimmed={dimmed ? "true" : undefined}
      data-issue={issue ? "true" : undefined}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(edge.id);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onOpen(edge.id);
      }}
      onMouseEnter={() => {
        if (edge.propertyId) onHoverProperty(edge.propertyId);
      }}
      onMouseLeave={() => {
        if (edge.propertyId) onHoverProperty(null);
      }}
    >
      <span className={styles.name}>{edge.name}</span>
      {edge.transitive && (
        <span
          className={styles.rule}
          title="Transitive"
          aria-label="Transitive"
        >
          <ArrowRightLeft aria-hidden="true" />
        </span>
      )}
      {edge.inverseLabel && (
        <span
          className={styles.rule}
          title={`Inverse of ${edge.inverseLabel}`}
          aria-label={`Inverse of ${edge.inverseLabel}`}
        >
          <ArrowLeftRight aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
