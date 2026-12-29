import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  toWorld,
  zoomAt,
  type Camera,
  type Viewport,
} from "../canvas/camera";
import type { GraphNode } from "../canvas/project";
import type { Point } from "../domain/types";

export type GestureHandlers = {
  onPointerDown: (
    event: ReactPointerEvent<HTMLElement>,
    nodeId?: string,
  ) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  onWheel: (event: ReactWheelEvent<HTMLElement>) => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
};

export type GestureOptions = {
  boardRef: RefObject<HTMLElement | null>;
  viewport: Viewport;
  camera: Camera;
  nodes: GraphNode[];
  selected: string | null;
  picking: boolean;
  onSelect(id: string | null): void;
  onPick(nodeId: string): void;
  onMoveNode(id: string, point: Point): void;
  onCamera(camera: Camera): void;
  onOpenContextMenu(point: Point): void;
};

type PreviewNode = { id: string; x: number; y: number };

type DragState = {
  start: Point;
  base: Point;
  nodeId?: string;
  moved: boolean;
  pointer: number;
  preview?: Point;
};

type TouchPoint = { x: number; y: number };
type PinchState = { distance: number; point: Point; z: number };

export function useCanvasGestures(options: GestureOptions): {
  handlers: GestureHandlers;
  previewNode: PreviewNode | null;
} {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [previewNode, setPreviewNode] = useState<PreviewNode | null>(null);
  const drag = useRef<DragState | null>(null);
  const touches = useRef(new Map<number, TouchPoint>());
  const pinch = useRef<PinchState | null>(null);

  useEffect(() => {
    const board = options.boardRef.current;
    if (!board) return;
    const preventWheelScroll = (event: WheelEvent) => {
      event.preventDefault();
    };
    board.addEventListener("wheel", preventWheelScroll, { passive: false });
    return () => board.removeEventListener("wheel", preventWheelScroll);
  }, [options.boardRef]);

  const localPoint = (clientX: number, clientY: number): Point => {
    const rect = optionsRef.current.boardRef.current?.getBoundingClientRect();
    return {
      x: clientX - (rect?.left ?? 0),
      y: clientY - (rect?.top ?? 0),
    };
  };

  const touchPair = () => {
    const points = [...touches.current.values()];
    const [a, b] = points;
    return {
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  };

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>, nodeId?: string) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      const opts = optionsRef.current;

      if (event.pointerType === "touch") {
        touches.current.set(event.pointerId, {
          x: event.clientX,
          y: event.clientY,
        });
        if (touches.current.size >= 2) {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          const { distance, mid } = touchPair();
          pinch.current = {
            distance,
            point: toWorld(
              localPoint(mid.x, mid.y),
              opts.camera,
              opts.viewport,
            ),
            z: opts.camera.z,
          };
          drag.current = null;
          setPreviewNode(null);
          return;
        }
      }

      const node = nodeId
        ? opts.nodes.find((candidate) => candidate.id === nodeId)
        : undefined;

      if (opts.picking && node) {
        opts.onPick(node.id);
        return;
      }

      const draggingNode = !opts.picking && node ? node : undefined;

      drag.current = {
        start: { x: event.clientX, y: event.clientY },
        base: draggingNode
          ? { x: draggingNode.x, y: draggingNode.y }
          : { x: opts.camera.x, y: opts.camera.y },
        nodeId: draggingNode?.id,
        moved: false,
        pointer: event.pointerId,
      };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    [],
  );

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const opts = optionsRef.current;
    if (touches.current.has(event.pointerId)) {
      touches.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
    }

    if (pinch.current && touches.current.size >= 2) {
      const { distance, mid } = touchPair();
      const start = pinch.current;
      const localMid = localPoint(mid.x, mid.y);
      const z = Math.min(
        3,
        Math.max(0.25, start.z * (distance / start.distance)),
      );
      opts.onCamera({
        x: localMid.x - opts.viewport.width / 2 - start.point.x * z,
        y: localMid.y - opts.viewport.height / 2 - start.point.y * z,
        z,
      });
      return;
    }

    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const dx = event.clientX - current.start.x;
    const dy = event.clientY - current.start.y;
    if (!current.moved && Math.hypot(dx, dy) < 5) return;
    current.moved = true;

    if (current.nodeId) {
      const point = {
        x: current.base.x + dx / opts.camera.z,
        y: current.base.y + dy / opts.camera.z,
      };
      current.preview = point;
      setPreviewNode({ id: current.nodeId, ...point });
    } else {
      opts.onCamera({
        ...opts.camera,
        x: current.base.x + dx,
        y: current.base.y + dy,
      });
    }
  }, []);

  const finish = useCallback(
    (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      touches.current.delete(event.pointerId);

      if (pinch.current) {
        pinch.current = null;
        drag.current = null;
        setPreviewNode(null);
        return;
      }

      const current = drag.current;
      if (!current || current.pointer !== event.pointerId) return;
      drag.current = null;
      const opts = optionsRef.current;

      if (!cancelled) {
        if (current.nodeId && current.moved && current.preview) {
          opts.onMoveNode(current.nodeId, current.preview);
        }
        if (!opts.picking && (!current.moved || current.nodeId)) {
          opts.onSelect(current.nodeId ?? null);
        }
      }
      setPreviewNode(null);
    },
    [],
  );

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => finish(event, false),
    [finish],
  );

  const onPointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      touches.current.delete(event.pointerId);
      if (touches.current.size < 2) pinch.current = null;
      if (event.pointerType !== "touch" || drag.current?.pointer === event.pointerId) {
        drag.current = null;
        setPreviewNode(null);
      }
    },
    [],
  );

  const onWheel = useCallback((event: ReactWheelEvent<HTMLElement>) => {
    if (event.deltaY === 0) return;
    const opts = optionsRef.current;
    const point = localPoint(event.clientX, event.clientY);
    const factor = Math.exp(-event.deltaY * 0.0015);
    opts.onCamera(zoomAt(opts.camera, factor, point, opts.viewport));
  }, []);

  const onContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      const opts = optionsRef.current;
      const local = localPoint(event.clientX, event.clientY);
      opts.onOpenContextMenu(
        toWorld(local, opts.camera, opts.viewport),
      );
    },
    [],
  );

  const handlers = useMemo<GestureHandlers>(
    () => ({
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onWheel,
      onContextMenu,
    }),
    [
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onWheel,
      onContextMenu,
    ],
  );

  return { handlers, previewNode };
}
