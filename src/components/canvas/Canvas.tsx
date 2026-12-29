import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Camera, Viewport } from "../../canvas/camera";
import type { NodeFocus } from "../../canvas/focus";
import type { GraphNode } from "../../canvas/project";
import type { RoutedEdge } from "../../canvas/route";
import type { GestureHandlers } from "../../app/useCanvasGestures";
import { NodePlate } from "./NodePlate";
import { Wire } from "./Wire";
import { WireLabel } from "./WireLabel";
import styles from "./Canvas.module.css";

export type CanvasProps = {
  boardRef: RefObject<HTMLElement | null>;
  handlers: GestureHandlers;
  nodes: GraphNode[];
  lines: RoutedEdge[];
  focus: NodeFocus | null;
  selected: string | null;
  camera: Camera;
  untypedIds: Set<string>;
  focusedInferredId?: string | null;
  highlightFactKeys?: Set<string>;
  onSelect(id: string | null): void;
  onOpen(id: string): void;
  onViewportChange(viewport: Viewport): void;
};

export function Canvas({
  boardRef,
  handlers,
  nodes,
  lines,
  focus,
  selected,
  camera,
  untypedIds,
  focusedInferredId = null,
  highlightFactKeys,
  onSelect,
  onOpen,
  onViewportChange,
}: CanvasProps) {
  const [hoveredPropertyId, setHoveredPropertyId] = useState<string | null>(
    null,
  );
  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const report = () => {
      const rect = board.getBoundingClientRect();
      onViewportChangeRef.current({
        width: rect.width,
        height: rect.height,
      });
    };
    report();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", report);
      return () => window.removeEventListener("resize", report);
    }
    const observer = new ResizeObserver(report);
    observer.observe(board);
    return () => observer.disconnect();
  }, [boardRef]);

  const nodeNames = useMemo(
    () => new Map(nodes.map((node) => [node.id, node.name])),
    [nodes],
  );

  const selectedLine = selected
    ? lines.find((line) => line.id === selected)
    : undefined;
  const activePropertyId = hoveredPropertyId ?? selectedLine?.propertyId ?? null;

  const isSibling = (line: RoutedEdge) =>
    activePropertyId !== null && line.propertyId === activePropertyId;
  const isHighlighted = (line: RoutedEdge) =>
    Boolean(highlightFactKeys?.has(line.factKey ?? ""));
  const isFocused = (line: RoutedEdge) =>
    focusedInferredId !== null && line.id === focusedInferredId;
  const isConnected = (line: RoutedEdge) =>
    focus !== null && focus.edgeIds.has(line.id);
  const isDimmedEdge = (line: RoutedEdge) =>
    focus !== null && !focus.edgeIds.has(line.id);
  const isDimmedNode = (node: GraphNode) =>
    focus !== null && !focus.nodeIds.has(node.id);

  const orderedLines = useMemo(() => {
    if (!focus) return lines;
    return [...lines].sort(
      (a, b) =>
        Number(focus.edgeIds.has(a.id)) - Number(focus.edgeIds.has(b.id)),
    );
  }, [lines, focus]);

  return (
    <main
      ref={boardRef}
      className={styles.board}
      onPointerDown={handlers.onPointerDown}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      onWheel={handlers.onWheel}
      onContextMenu={handlers.onContextMenu}
    >
      <div
        className={styles.world}
        style={{
          transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.z})`,
        }}
      >
        <svg
          className={styles.wires}
          width="1"
          height="1"
          aria-hidden="true"
        >
          {orderedLines.map((line) => (
            <Wire
              key={line.id}
              edge={line}
              zoom={camera.z}
              selected={selected === line.id}
              sibling={isSibling(line)}
              connected={isConnected(line)}
              dimmed={isDimmedEdge(line)}
              highlighted={isHighlighted(line)}
              focused={isFocused(line)}
              onSelect={onSelect}
              onOpen={onOpen}
            />
          ))}
        </svg>
        {orderedLines.map((line) => (
          <WireLabel
            key={line.id}
            edge={line}
            fromName={nodeNames.get(line.a) ?? line.a}
            toName={nodeNames.get(line.b) ?? line.b}
            selected={selected === line.id}
            sibling={isSibling(line)}
            connected={isConnected(line)}
            dimmed={isDimmedEdge(line)}
            highlighted={isHighlighted(line)}
            focused={isFocused(line)}
            onSelect={onSelect}
            onOpen={onOpen}
            onHoverProperty={setHoveredPropertyId}
          />
        ))}
        {nodes.map((node) => (
          <NodePlate
            key={node.id}
            node={node}
            selected={selected === node.id}
            focusNode={focus !== null && focus.nodeId === node.id}
            dimmed={isDimmedNode(node)}
            untyped={
              node.kind === "individual" && untypedIds.has(node.id)
            }
            onPointerDown={(event) =>
              handlers.onPointerDown(event, node.id)
            }
            onSelect={onSelect}
            onOpen={onOpen}
          />
        ))}
      </div>
    </main>
  );
}
