import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Box,
  Dog,
  Eye,
  EyeOff,
  Link2,
  Pencil,
  Plus,
  Trash,
} from "lucide-react";
import { useEditor } from "../../app/EditorContext";
import { clamp, topChromeHeight } from "../../app/form-helpers";
import {
  toScreen,
  type Camera,
  type Viewport,
} from "../../canvas/camera";
import type { GraphNode } from "../../canvas/project";
import type { RoutedEdge } from "../../canvas/route";
import { freeSpot } from "../../domain/placement";
import type { Point } from "../../domain/types";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import styles from "./SelectionBar.module.css";

export type SelectionTarget =
  | { kind: "class"; id: string; node: GraphNode }
  | { kind: "individual"; id: string; node: GraphNode }
  | { kind: "property"; id: string; edge: RoutedEdge }
  | { kind: "link"; id: string; edge: RoutedEdge }
  | { kind: "assertion"; id: string; edge: RoutedEdge }
  | { kind: "membership"; id: string; edge: RoutedEdge };

export type SelectionBarProps = {
  target: SelectionTarget;
  anchor: Point;
  camera: Camera;
  viewport: Viewport;
};

export function SelectionBar({
  target,
  anchor,
  camera,
  viewport,
}: SelectionBarProps) {
  const { doc, openDraft, session, updateSession } = useEditor();
  const [menu, setMenu] = useState<"add" | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenu(null);
  }, [target.id]);

  useEffect(() => {
    if (!menu) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        barRef.current &&
        event.target instanceof Node &&
        !barRef.current.contains(event.target)
      ) {
        setMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMenu(null);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [menu]);

  const viewportWidth =
    typeof window === "undefined" ? 1440 : window.innerWidth;
  const viewportHeight =
    typeof window === "undefined" ? 900 : window.innerHeight;
  const chromeTop = topChromeHeight();
  const node = "node" in target ? target.node : undefined;
  const highlighted = session.highlightNodeId === target.id;
  const left = clamp(
    anchor.x,
    110,
    Math.max(110, viewportWidth - 110),
  );
  const top = clamp(
    anchor.y - (node ? 32 : 19) * camera.z - 56,
    chromeTop + 8,
    Math.max(chromeTop + 8, viewportHeight - 110),
  );

  const openClassConnection = () => {
    if (target.kind === "class") {
      const at = freeSpot(doc.positions, {
        x: target.node.x + (viewport.width <= 640 ? 0 : 380),
        y: target.node.y + (viewport.width <= 640 ? 210 : 0),
      });
      void openDraft({
        kind: "connection",
        domainId: target.id,
        at,
        anchor,
      });
    } else if (target.kind === "property") {
      const edge = target.edge;
      if (!edge.propertyId) return;
      const sourcePosition = doc.positions.find(
        (position) => position.nodeId === edge.a,
      );
      const base = sourcePosition ?? { x: edge.x, y: edge.y };
      const at = freeSpot(doc.positions, {
        x:
          base.x +
          (viewport.width <= 640 ? 0 : 380),
        y:
          base.y +
          (viewport.width <= 640 ? 210 : 0),
      });
      void openDraft({
        kind: "connection",
        propertyId: edge.propertyId,
        domainId: edge.a,
        at,
        anchor,
      });
    }
    setMenu(null);
  };

  const openIndividual = () => {
    if (!node) return;
    const marginX = Math.min(100, viewport.width * 0.22);
    const marginY = 60;
    const isVisible = (spot: Point) => {
      const screen = toScreen(spot, camera, viewport);
      return (
        screen.x >= marginX &&
        screen.x <= viewport.width - marginX &&
        screen.y >= marginY &&
        screen.y <= viewport.height - marginY
      );
    };
    const compact = viewport.width <= 640;
    const preferences: Point[] = [
      { x: node.x, y: node.y + 180 },
      {
        x: node.x + (compact ? 0 : 300),
        y: node.y + (compact ? 210 : 180),
      },
      { x: node.x + (compact ? 0 : 320), y: node.y },
      { x: node.x, y: node.y - (compact ? 210 : 200) },
      {
        x: node.x - (compact ? 0 : 300),
        y: node.y + 180,
      },
    ];
    let at = freeSpot(doc.positions, preferences[0]);
    for (const preferred of preferences) {
      const spot = freeSpot(doc.positions, preferred);
      if (isVisible(spot)) {
        at = spot;
        break;
      }
    }
    void openDraft({
      kind: "individual",
      classId: target.id,
      at,
      anchor,
    });
    setMenu(null);
  };

  const openNearbyClass = () => {
    if (!node) return;
    const at = freeSpot(doc.positions, {
      x: node.x + 340,
      y: node.y,
    });
    void openDraft({ kind: "class", at, anchor });
    setMenu(null);
  };

  const openAddFact = () => {
    void openDraft({ kind: "fact", subjectId: target.id, anchor });
    setMenu(null);
  };

  const openAddMembership = () => {
    void openDraft({ kind: "membership", individualId: target.id, anchor });
    setMenu(null);
  };

  const openEdit = () => {
    if (target.kind === "class") {
      void openDraft({
        kind: "class",
        id: target.id,
        at: { x: target.node.x, y: target.node.y },
        anchor,
      });
    } else if (target.kind === "individual") {
      void openDraft({
        kind: "individual",
        id: target.id,
        at: { x: target.node.x, y: target.node.y },
        anchor,
      });
    } else if (target.kind === "property") {
      if (!target.edge.propertyId) return;
      void openDraft({
        kind: "property",
        propertyId: target.edge.propertyId,
        focusConnectionId: target.edge.id,
        anchor,
      });
    } else if (target.kind === "link") {
      void openDraft({
        kind: "link",
        id: target.edge.id,
        sourceId: target.edge.a,
        at: { x: target.edge.x, y: target.edge.y },
        anchor,
      });
    } else if (target.kind === "assertion") {
      void openDraft({ kind: "fact", id: target.edge.id, anchor });
    } else {
      void openDraft({ kind: "membership", id: target.edge.id, anchor });
    }
  };

  const openRemove = () => {
    const removal =
      target.kind === "class"
        ? { kind: "class" as const, id: target.id }
        : target.kind === "individual"
          ? { kind: "individual" as const, id: target.id }
          : target.kind === "property"
            ? { kind: "connection" as const, id: target.edge.id }
            : target.kind === "link"
              ? { kind: "classLink" as const, id: target.edge.id }
              : target.kind === "assertion"
                ? { kind: "assertion" as const, id: target.edge.id }
                : { kind: "membership" as const, id: target.edge.id };
    void openDraft({ kind: "remove", target: removal, anchor });
  };

  return (
    <div
      ref={barRef}
      className={`panel ${styles.bar}`}
      style={{ left, top }}
    >
      {target.kind === "property" ? (
        <IconButton
          label={`Add connection to ${target.edge.name}`}
          onClick={openClassConnection}
        >
          <Plus aria-hidden="true" />
        </IconButton>
      ) : (
        "node" in target && (
          <IconButton
            label="Add connection"
            active={menu === "add"}
            onClick={() =>
              setMenu((current) => (current === "add" ? null : "add"))
            }
          >
            <Plus aria-hidden="true" />
          </IconButton>
        )
      )}
      <IconButton label="Edit" onClick={openEdit}>
        <Pencil aria-hidden="true" />
      </IconButton>
      {node && (
        <IconButton
          label="Highlight connections"
          title={
            highlighted
              ? "Stop highlighting connections"
              : "Highlight connections"
          }
          active={highlighted}
          aria-pressed={highlighted}
          onClick={() =>
            updateSession({ type: "setHighlight", on: !highlighted })
          }
        >
          {highlighted ? (
            <EyeOff aria-hidden="true" />
          ) : (
            <Eye aria-hidden="true" />
          )}
        </IconButton>
      )}
      <IconButton label="Remove" onClick={openRemove}>
        <Trash aria-hidden="true" />
      </IconButton>

      {menu === "add" && node && (
        <div className={`panel ${styles.popover}`}>
          {target.kind === "class" ? (
            <>
              <Button
                variant="ghost"
                className={styles.popoverButton}
                onClick={openClassConnection}
              >
                <ArrowUpRight aria-hidden="true" />
                Connect class
              </Button>
              <Button
                variant="ghost"
                className={styles.popoverButton}
                onClick={openIndividual}
              >
                <Dog aria-hidden="true" />
                Add individual
              </Button>
              <Button
                variant="ghost"
                className={styles.popoverButton}
                onClick={openNearbyClass}
              >
                <Box aria-hidden="true" />
                Add nearby class
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                className={styles.popoverButton}
                onClick={openAddFact}
              >
                <Link2 aria-hidden="true" />
                Add fact
              </Button>
              <Button
                variant="ghost"
                className={styles.popoverButton}
                onClick={openAddMembership}
              >
                <Dog aria-hidden="true" />
                Add membership
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
