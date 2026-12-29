import type { CSSProperties } from "react";
import type { EdgeKind } from "../../canvas/project";
import type { RoutedEdge } from "../../canvas/route";
import type { Point } from "../../domain/types";
import styles from "./Wire.module.css";

export type WireProps = {
  edge: RoutedEdge;
  zoom: number;
  selected: boolean;
  sibling: boolean;
  connected?: boolean;
  dimmed?: boolean;
  highlighted?: boolean;
  focused?: boolean;
  onSelect(id: string): void;
  onOpen?(id: string): void;
};

const BASE_WIDTH: Record<EdgeKind, number> = {
  property: 1.5,
  subclass: 1.25,
  disjoint: 1.25,
  membership: 1.25,
  assertion: 1.25,
  "inferred-type": 1.4,
  "inferred-assertion": 1.4,
  "inferred-subclass": 1.4,
  "inferred-disjoint": 1.4,
};

const kindClass: Record<EdgeKind, string> = {
  property: styles.property,
  subclass: styles.subclass,
  disjoint: styles.disjoint,
  membership: styles.membership,
  assertion: styles.assertion,
  "inferred-type": styles.inferred,
  "inferred-assertion": styles.inferred,
  "inferred-subclass": styles.inferred,
  "inferred-disjoint": styles.inferred,
};

const INFERRED_DOT_LENGTH = 0.01; // near-zero dash + round cap = dot
const INFERRED_DOT_GAP = 8; // screen px between dots; tune 7–10

function finitePoint(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function trianglePath(
  end: Point,
  angle: number,
  zoom: number,
): string | null {
  if (!finitePoint(end) || !Number.isFinite(angle)) return null;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const nx = -dy;
  const ny = dx;
  const back = 8 / zoom;
  const half = 4 / zoom;
  const baseX = end.x - dx * back;
  const baseY = end.y - dy * back;
  const b1x = baseX + nx * half;
  const b1y = baseY + ny * half;
  const b2x = baseX - nx * half;
  const b2y = baseY - ny * half;
  return `M${round2(end.x)} ${round2(end.y)} L${round2(b1x)} ${round2(b1y)} L${round2(b2x)} ${round2(b2y)} Z`;
}

function barSegment(
  center: Point,
  angle: number,
  zoom: number,
): string | null {
  if (!finitePoint(center) || !Number.isFinite(angle)) return null;
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  const half = 5 / zoom;
  const x1 = center.x - nx * half;
  const y1 = center.y - ny * half;
  const x2 = center.x + nx * half;
  const y2 = center.y + ny * half;
  return `M${round2(x1)} ${round2(y1)} L${round2(x2)} ${round2(y2)}`;
}

function TerminalMark({
  edge,
  zoom,
}: {
  edge: RoutedEdge;
  zoom: number;
}) {
  if (edge.kind === "disjoint" || edge.kind === "inferred-disjoint") {
    const parts = [
      barSegment(edge.start, edge.startAngle, zoom),
      barSegment(edge.end, edge.endAngle, zoom),
    ].filter((part): part is string => part !== null);
    if (parts.length === 0) return null;
    return (
      <path
        d={parts.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5 / zoom}
        strokeLinecap="round"
      />
    );
  }
  const d = trianglePath(edge.end, edge.endAngle, zoom);
  if (!d) return null;
  const subclass =
    edge.kind === "subclass" || edge.kind === "inferred-subclass";
  return (
    <path
      d={d}
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={(subclass ? 1.25 : 1.5) / zoom}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

export function Wire({
  edge,
  zoom,
  selected,
  sibling,
  connected = false,
  dimmed = false,
  highlighted = false,
  focused = false,
  onSelect,
  onOpen,
}: WireProps) {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const inferred = edge.kind.startsWith("inferred");
  const issue = inferred && edge.hasIssue === true;
  const classes = [
    "wire",
    edge.kind,
    styles.wire,
    kindClass[edge.kind],
    inferred ? "inferred" : undefined,
    issue ? "issue" : undefined,
    issue ? styles.issue : undefined,
    selected ? "selected" : undefined,
    selected ? styles.selected : undefined,
    sibling ? "sibling" : undefined,
    sibling ? styles.sibling : undefined,
    highlighted ? "highlighted" : undefined,
    highlighted ? styles.highlighted : undefined,
    focused ? "focused" : undefined,
    focused ? styles.focused : undefined,
    connected ? styles.connected : undefined,
    dimmed ? styles.dimmed : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  const extra =
    (selected ? 0.75 : connected ? 0.5 : sibling ? 0.5 : 0) +
    (inferred && (highlighted || focused) ? 0.35 : 0);
  const strokeWidth = (BASE_WIDTH[edge.kind] + extra) / z;
  const dashArray = inferred
    ? `${INFERRED_DOT_LENGTH / z} ${INFERRED_DOT_GAP / z}`
    : undefined;
  const inferredPeriod = (INFERRED_DOT_LENGTH + INFERRED_DOT_GAP) / z;
  const traceStyle = inferred
    ? ({
        "--inferred-period": `${inferredPeriod}px`,
        "--inferred-offset": `${-inferredPeriod}px`,
      } as CSSProperties)
    : undefined;

  const showPorts =
    connected && finitePoint(edge.start) && finitePoint(edge.end);

  return (
    <g
      className={classes}
      data-edge-id={edge.id}
      data-connected={connected ? "true" : undefined}
      data-dimmed={dimmed ? "true" : undefined}
      data-issue={issue ? "true" : undefined}
    >
      <path
        className={styles.trace}
        data-part="trace"
        d={edge.d}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={strokeWidth}
        strokeDasharray={dashArray}
        style={traceStyle}
      />
      <g className={styles.terminals} aria-hidden="true">
        <TerminalMark edge={edge} zoom={z} />
      </g>
      {showPorts && (
        <g className={styles.ports} aria-hidden="true" data-part="ports">
          <circle
            cx={edge.start.x}
            cy={edge.start.y}
            r={2.5 / z}
            fill={inferred ? "currentColor" : "var(--accent)"}
            stroke="var(--surface)"
            strokeWidth={1.2 / z}
          />
          <circle
            cx={edge.end.x}
            cy={edge.end.y}
            r={2.5 / z}
            fill={inferred ? "currentColor" : "var(--accent)"}
            stroke="var(--surface)"
            strokeWidth={1.2 / z}
          />
        </g>
      )}
      <path
        className={styles.hit}
        d={edge.d}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onSelect(edge.id);
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          onOpen?.(edge.id);
        }}
      />
    </g>
  );
}
