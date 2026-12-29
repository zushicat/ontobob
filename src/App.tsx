import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { EditorProvider, useEditor } from "./app/EditorContext";
import {
  usePersistence,
  type BootResult,
} from "./app/persistence";
import { topChromeHeight } from "./app/form-helpers";
import { useCanvasGestures } from "./app/useCanvasGestures";
import { useHotkeys } from "./app/useHotkeys";
import {
  DRAWER_CARD_META,
  drawerCardOf,
  isNewClassDraft,
  type DrawerCard,
} from "./app/drawerCards";
import { initialLayersFor, type EditorDraft } from "./app/sessionReducer";
import {
  centerOn,
  fit,
  toScreen,
  toWorld,
  type Viewport,
} from "./canvas/camera";
import { focusForNode } from "./canvas/focus";
import { project } from "./canvas/project";
import { route } from "./canvas/route";
import { Canvas } from "./components/canvas/Canvas";
import { ClassForm } from "./components/editors/ClassForm";
import { EditorHost } from "./components/editors/EditorHost";
import { FactsPanel } from "./components/panels/FactsPanel";
import factsStyles from "./components/panels/FactsPanel.module.css";
import { FindPanel } from "./components/panels/FindPanel";
import { HelpPanel } from "./components/panels/HelpPanel";
import { LayerEmptyState } from "./components/panels/LayerEmptyState";
import { OwlPanel } from "./components/panels/OwlPanel";
import { PropertiesPanel } from "./components/panels/PropertiesPanel";
import { ReasonerPanel } from "./components/panels/ReasonerPanel";
import {
  ReplaceDialog,
  type Candidate,
} from "./components/panels/ReplaceDialog";
import { Welcome } from "./components/panels/Welcome";
import { AppShell } from "./components/shell/AppShell";
import { Drawer } from "./components/shell/Drawer";
import { FileMenu } from "./components/shell/FileMenu";
import { InfoBar } from "./components/shell/InfoBar";
import {
  SelectionBar,
  type SelectionTarget,
} from "./components/shell/SelectionBar";
import type { SemanticPanel } from "./components/shell/SemanticTabs";
import { TopChrome, type SaveWarning } from "./components/shell/TopChrome";
import {
  createEmptyDocument,
  moveNode,
} from "./domain/commands";
import { freeSpot } from "./domain/placement";
import type {
  Document,
  LayerName,
  Point,
  RemovalTarget,
} from "./domain/types";
import type { FixOption } from "./semantics/fixes";
import {
  constraintNarrows,
  explain,
  factKey,
  reason,
} from "./semantics/reasoner";
import { statedFacts } from "./semantics/labels";
import { countDocument, decodeDocument } from "./storage/codec";
import { downloadJson } from "./storage/download";
import exampleSample from "./samples/example.json";

const noop = () => undefined;

function layersForFact(
  doc: Document,
  fact: { s: string; o: string },
): LayerName[] {
  const layers: LayerName[] = [];
  if (
    doc.classes.some(
      (record) => record.id === fact.s || record.id === fact.o,
    )
  ) {
    layers.push("classes");
  }
  if (
    doc.individuals.some(
      (record) => record.id === fact.s || record.id === fact.o,
    )
  ) {
    layers.push("individuals");
  }
  return layers;
}

function orderedLayers(reveal: ReadonlySet<LayerName>): LayerName[] {
  return (["classes", "individuals"] as const).filter((layer) =>
    reveal.has(layer),
  );
}

export function App({ boot }: { boot: BootResult }) {
  return (
    <EditorProvider initialDoc={boot.initialDoc}>
      <EditorView boot={boot} />
    </EditorProvider>
  );
}

function EditorView({ boot }: { boot: BootResult }) {
  const {
    doc,
    session,
    run,
    updateSession,
    reset,
    notify,
    openDraft,
    requestCloseDraft,
  } = useEditor();

  const boardRef = useRef<HTMLElement | null>(null);
  const reasonTabRef = useRef<HTMLButtonElement>(null);
  const owlTabRef = useRef<HTMLButtonElement>(null);
  const propertiesButtonRef = useRef<HTMLButtonElement>(null);
  const factsButtonRef = useRef<HTMLButtonElement>(null);
  const findButtonRef = useRef<HTMLButtonElement>(null);
  const addClassButtonRef = useRef<HTMLButtonElement>(null);
  const propertiesSearchRef = useRef<HTMLInputElement>(null);
  const findSearchRef = useRef<HTMLInputElement>(null);
  const addClassNameRef = useRef<HTMLInputElement>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const titleButtonRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const [viewport, setViewport] = useState<Viewport>({
    width: 0,
    height: 0,
  });
  const fittedRef = useRef(false);
  const [persistenceEnabled, setPersistenceEnabled] = useState(
    boot.persistenceEnabled,
  );
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const bootFailureShown = useRef(false);
  const knownNodeIdsRef = useRef<Set<string> | null>(null);

  // TopChrome's aria-expanded needs the semantic panel value (not a boolean).
  const semanticPanel: SemanticPanel | null =
    session.activePanel === "reason" || session.activePanel === "owl"
      ? session.activePanel
      : null;

  const addClassDraft = isNewClassDraft(session.draft) ? session.draft : null;
  const openCard = drawerCardOf(session.activePanel, session.draft);

  const [shownCard, setShownCard] = useState<DrawerCard | null>(openCard);
  const [shownAddClassDraft, setShownAddClassDraft] =
    useState<Extract<EditorDraft, { kind: "class" }> | null>(addClassDraft);
  useEffect(() => {
    if (openCard) setShownCard(openCard);
  }, [openCard]);
  useEffect(() => {
    if (addClassDraft) setShownAddClassDraft(addClassDraft);
  }, [addClassDraft]);

  const openCardRef = useRef(openCard);
  openCardRef.current = openCard;

  const card = openCard ?? shownCard;
  const cardOpen = openCard !== null;
  const classDraftForDrawer = addClassDraft ?? shownAddClassDraft;

  const persistence = usePersistence({
    doc,
    store: boot.store,
    enabled: persistenceEnabled,
    initialRevision: boot.revision,
    onError: notify,
  });

  useEffect(() => {
    if (boot.failure && !bootFailureShown.current) {
      bootFailureShown.current = true;
      notify(boot.failure, "error");
    }
  }, [boot.failure, notify]);

  const reasoner = useMemo(() => reason(doc), [doc]);
  const factsCount = useMemo(() => statedFacts(doc).length, [doc]);

  const projection = useMemo(
    () =>
      project(doc, {
        layers: session.layers,
        reasoner,
        inferencesVisible: session.reasonerOn,
      }),
    [doc, session.layers, reasoner, session.reasonerOn],
  );

  const handleViewport = useCallback((next: Viewport) => {
    setViewport((previous) =>
      previous.width === next.width && previous.height === next.height
        ? previous
        : next,
    );
  }, []);

  useEffect(() => {
    if (
      fittedRef.current ||
      viewport.width <= 0 ||
      viewport.height <= 0
    ) {
      return;
    }
    fittedRef.current = true;
    updateSession({
      type: "setCamera",
      camera: fit(projection.nodes, viewport, topChromeHeight()),
    });
  }, [projection.nodes, updateSession, viewport]);

  useEffect(() => {
    const currentNodeIds = new Set([
      ...doc.classes.map((record) => record.id),
      ...doc.individuals.map((record) => record.id),
    ]);
    const previousNodeIds = knownNodeIdsRef.current;
    knownNodeIdsRef.current = currentNodeIds;
    if (!previousNodeIds) return;
    const newIds = [...currentNodeIds].filter(
      (id) => !previousNodeIds.has(id),
    );
    if (newIds.length === 0) return;
    const selected = session.selection;
    if (!selected || !newIds.includes(selected)) return;
    if (viewport.width <= 0 || viewport.height <= 0) return;
    const node = projection.nodes.find(
      (candidate) => candidate.id === selected,
    );
    if (!node) return;
    const screen = toScreen(
      { x: node.x, y: node.y },
      session.camera,
      viewport,
    );
    const marginX = 120;
    const marginY = 80;
    const visible =
      screen.x >= marginX &&
      screen.x <= viewport.width - marginX &&
      screen.y >= marginY &&
      screen.y <= viewport.height - marginY;
    if (!visible) {
      updateSession({
        type: "setCamera",
        camera: centerOn(
          session.camera,
          { x: node.x, y: node.y },
          viewport,
        ),
      });
    }
  }, [
    doc,
    projection.nodes,
    session.camera,
    session.selection,
    updateSession,
    viewport,
  ]);

  const fitVisible = useCallback(() => {
    if (projection.nodes.length === 0) return;
    updateSession({
      type: "setCamera",
      camera: fit(projection.nodes, viewport, topChromeHeight()),
    });
  }, [projection.nodes, updateSession, viewport]);

  const handleToggleLayer = useCallback(
    (layer: LayerName) => {
      const next = !session.layers[layer];
      updateSession({ type: "setLayer", layer, visible: next });
      if (layer === "classes" && !next && session.picking) {
        updateSession({ type: "cancelPicking" });
      }
    },
    [session.layers, session.picking, updateSession],
  );

  const handleSelect = useCallback(
    (id: string | null) => {
      if (id && id.startsWith("inferred:")) {
        const activate = () => {
          updateSession({ type: "setPanel", panel: "reason" });
          updateSession({
            type: "setInferredFocus",
            key: id.slice("inferred:".length),
          });
        };
        if (isNewClassDraft(sessionRef.current.draft)) {
          void (async () => {
            await requestCloseDraft();
            await new Promise<void>((r) => window.setTimeout(r, 0));
            if (!isNewClassDraft(sessionRef.current.draft)) activate();
          })();
        } else {
          activate();
        }
        return;
      }
      const current = sessionRef.current; // read BEFORE dispatching
      if (isNewClassDraft(current.draft)) void requestCloseDraft();
      if (current.activePanel !== null) {
        updateSession({ type: "setPanel", panel: null });
      }
      updateSession({ type: "select", id });
    },
    [updateSession, requestCloseDraft],
  );

  const handlePick = useCallback(
    (nodeId: string) => {
      const node = projection.nodes.find((item) => item.id === nodeId);
      if (node?.kind === "class") {
        updateSession({ type: "pick", nodeId });
      }
    },
    [projection.nodes, updateSession],
  );

  const handleMoveNode = useCallback(
    (id: string, point: Point) => {
      run((current) => moveNode(current, id, point));
    },
    [run],
  );

  const handleCamera = useCallback(
    (camera: { x: number; y: number; z: number }) => {
      updateSession({ type: "setCamera", camera });
    },
    [updateSession],
  );

  const gestures = useCanvasGestures({
    boardRef,
    viewport,
    camera: session.camera,
    nodes: projection.nodes,
    selected: session.selection,
    picking: session.picking !== null,
    onSelect: handleSelect,
    onPick: handlePick,
    onMoveNode: handleMoveNode,
    onCamera: handleCamera,
    onOpenContextMenu: noop,
  });

  const renderedNodes = useMemo(
    () =>
      projection.nodes.map((node) =>
        gestures.previewNode?.id === node.id
          ? {
              ...node,
              x: gestures.previewNode.x,
              y: gestures.previewNode.y,
            }
          : node,
      ),
    [projection.nodes, gestures.previewNode],
  );

  const lines = useMemo(
    () => route(renderedNodes, projection.edges),
    [renderedNodes, projection.edges],
  );

  const rawFocus = useMemo(
    () =>
      session.highlightNodeId === null
        ? null
        : focusForNode(
            projection.nodes,
            projection.edges,
            session.highlightNodeId,
          ),
    [session.highlightNodeId, projection.nodes, projection.edges],
  );
  const focus = session.inferredFocus === null ? rawFocus : null;

  const untypedIds = useMemo(
    () =>
      new Set(
        doc.individuals
          .filter(
            (individual) =>
              !doc.memberships.some(
                (membership) => membership.individualId === individual.id,
              ),
          )
          .map((individual) => individual.id),
      ),
    [doc.individuals, doc.memberships],
  );

  const selectedNode = useMemo(
    () => projection.nodes.find((node) => node.id === session.selection),
    [projection.nodes, session.selection],
  );

  const selectedTarget = useMemo<SelectionTarget | null>(() => {
    const id = session.selection;
    if (!id || id.startsWith("inferred:")) return null;
    const node = projection.nodes.find((item) => item.id === id);
    if (node) {
      return node.kind === "class"
        ? { kind: "class", id, node }
        : { kind: "individual", id, node };
    }
    const line = lines.find((item) => item.id === id);
    if (!line) return null;
    if (line.kind === "property") {
      return { kind: "property", id, edge: line };
    }
    if (line.kind === "subclass" || line.kind === "disjoint") {
      return { kind: "link", id, edge: line };
    }
    if (line.kind === "assertion") {
      return { kind: "assertion", id, edge: line };
    }
    if (line.kind === "membership") {
      return { kind: "membership", id, edge: line };
    }
    return null;
  }, [session.selection, projection.nodes, lines]);

  const selectionAnchor = useMemo<Point | null>(() => {
    if (!selectedTarget) return null;
    if ("node" in selectedTarget) {
      return toScreen(
        { x: selectedTarget.node.x, y: selectedTarget.node.y },
        session.camera,
        viewport,
      );
    }
    return toScreen(
      { x: selectedTarget.edge.x, y: selectedTarget.edge.y },
      session.camera,
      viewport,
    );
  }, [selectedTarget, session.camera, viewport]);

  useEffect(() => {
    const id = session.selection;
    if (!id) return;
    const exists =
      projection.nodes.some((node) => node.id === id) ||
      projection.edges.some((edge) => edge.id === id);
    if (!exists) updateSession({ type: "select", id: null });
  }, [projection.nodes, projection.edges, session.selection, updateSession]);

  useEffect(() => {
    const id = session.highlightNodeId;
    if (id === null) return;
    if (!projection.nodes.some((node) => node.id === id)) {
      updateSession({ type: "setHighlight", on: false });
    }
  }, [projection.nodes, session.highlightNodeId, updateSession]);

  const closeActivePanel = useCallback(() => {
    const panel = sessionRef.current.activePanel;
    updateSession({ type: "setPanel", panel: null });
    if (panel === "help") helpButtonRef.current?.focus();
    else if (panel === "file") titleButtonRef.current?.focus();
  }, [updateSession]);

  const closeCard = useCallback(() => {
    if (card === "addClass") {
      void requestCloseDraft();
      return;
    }
    updateSession({ type: "setPanel", panel: null });
  }, [card, requestCloseDraft, updateSession]);

  const togglePanel = async (
    panel: "properties" | "find" | "help" | "file" | "facts",
  ) => {
    if (sessionRef.current.activePanel === panel) {
      closeActivePanel();
      return;
    }
    if (sessionRef.current.draft) {
      await requestCloseDraft();
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      if (sessionRef.current.draft) return;
    }
    updateSession({ type: "setPanel", panel });
  };

  const closeFileMenu = useCallback(() => {
    updateSession({ type: "setPanel", panel: null });
  }, [updateSession]);

  const offerCandidate = useCallback(
    (input: unknown, originLabel: string, preservePrevious = false) => {
      try {
        const result = decodeDocument(input);
        setCandidate({
          ...result,
          name: result.doc.name,
          originLabel,
          preservePrevious,
        });
        updateSession({ type: "setPanel", panel: null });
      } catch (error) {
        notify(
          "Cannot open · " +
            (error instanceof Error ? error.message : "Unknown error"),
          "error",
        );
      }
    },
    [notify, updateSession],
  );

  const handleFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch (error) {
        notify(
          "Cannot open · " +
            (error instanceof Error ? error.message : "Invalid JSON"),
          "error",
        );
        return;
      }
      offerCandidate(parsed, "JSON file");
    },
    [notify, offerCandidate],
  );

  const handleOpenJson = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleNewGraph = useCallback(() => {
    const empty = createEmptyDocument();
    setCandidate({
      doc: empty,
      name: empty.name,
      source: "v5",
      warnings: [],
      counts: countDocument(empty),
      originLabel: "New graph",
      preservePrevious: false,
    });
    updateSession({ type: "setPanel", panel: null });
  }, [updateSession]);

  const handleRenameGraph = useCallback(() => {
    const rect = titleButtonRef.current?.getBoundingClientRect();
    void openDraft({
      kind: "graphName",
      anchor: rect
        ? { x: rect.left, y: rect.bottom }
        : undefined,
    });
  }, [openDraft]);

  const handleRecoverPrevious = useCallback(async () => {
    const previous = await persistence.readPrevious();
    if (!previous) {
      notify("No previous version");
      return;
    }
    try {
      const result = decodeDocument(previous.doc);
      setCandidate({
        ...result,
        name: result.doc.name,
        originLabel: "Previous save",
        preservePrevious: true,
      });
      updateSession({ type: "setPanel", panel: null });
    } catch (error) {
      notify(
        "Cannot open · " +
          (error instanceof Error ? error.message : "Unknown error"),
        "error",
      );
    }
  }, [notify, persistence, updateSession]);

  const applyCandidate = useCallback(async () => {
    const pending = candidate;
    if (!pending) return;
    const next = pending.doc;
    if (persistence.store) {
      const preserve =
        pending.preservePrevious || !persistenceEnabled;
      const ok = await persistence.replaceWith(next, {
        preservePrevious: preserve,
      });
      if (!ok) {
        notify(
          "Could not replace the local graph. Export a copy before trying again.",
          "error",
        );
        return;
      }
      setPersistenceEnabled(true);
    }
    const nextLayers = initialLayersFor(next);
    reset(next);
    setCandidate(null);
    const visibleNodes = project(next, { layers: nextLayers }).nodes;
    if (viewport.width > 0 && viewport.height > 0) {
      fittedRef.current = true;
      updateSession({
        type: "setCamera",
        camera: fit(visibleNodes, viewport, topChromeHeight()),
      });
    } else {
      fittedRef.current = false;
    }
    notify(`Opened "${next.name}"`);
  }, [
    candidate,
    notify,
    persistence,
    persistenceEnabled,
    reset,
    updateSession,
    viewport,
  ]);

  const handleStatusClick = useCallback(async () => {
    const saved = await persistence.saveNow();
    if (saved) return;
    if (!boot.store || !persistenceEnabled) {
      notify(
        boot.failure ??
          "Local data unavailable. Export to keep changes.",
        "error",
      );
    } else {
      notify("Export a copy before reloading.", "error");
    }
  }, [
    boot.failure,
    boot.store,
    notify,
    persistence,
    persistenceEnabled,
  ]);

  const cycleSelection = useCallback(
    (direction: 1 | -1) => {
      const objects = [...projection.nodes, ...lines];
      if (objects.length === 0) return;
      const index = objects.findIndex(
        (object) => object.id === session.selection,
      );
      const nextIndex =
        index === -1
          ? direction === 1
            ? 0
            : objects.length - 1
          : (index + direction + objects.length) % objects.length;
      updateSession({ type: "select", id: objects[nextIndex].id });
    },
    [projection.nodes, lines, session.selection, updateSession],
  );

  const moveSelected = useCallback(
    (dx: number, dy: number) => {
      if (!selectedNode) return;
      run((current) =>
        moveNode(current, selectedNode.id, {
          x: selectedNode.x + dx,
          y: selectedNode.y + dy,
        }),
      );
    },
    [run, selectedNode],
  );

  const editSelection = useCallback(() => {
    if (!selectedTarget) return;
    const anchor = selectionAnchor ?? undefined;
    if (selectedTarget.kind === "class") {
      void openDraft({
        kind: "class",
        id: selectedTarget.id,
        at: { x: selectedTarget.node.x, y: selectedTarget.node.y },
        anchor,
      });
    } else if (selectedTarget.kind === "individual") {
      void openDraft({
        kind: "individual",
        id: selectedTarget.id,
        at: { x: selectedTarget.node.x, y: selectedTarget.node.y },
        anchor,
      });
    } else if (selectedTarget.kind === "property") {
      if (!selectedTarget.edge.propertyId) return;
      void openDraft({
        kind: "property",
        propertyId: selectedTarget.edge.propertyId,
        focusConnectionId: selectedTarget.edge.id,
        anchor,
      });
    } else if (selectedTarget.kind === "link") {
      void openDraft({
        kind: "link",
        id: selectedTarget.edge.id,
        sourceId: selectedTarget.edge.a,
        at: { x: selectedTarget.edge.x, y: selectedTarget.edge.y },
        anchor,
      });
    } else if (selectedTarget.kind === "assertion") {
      void openDraft({ kind: "fact", id: selectedTarget.edge.id, anchor });
    } else {
      void openDraft({
        kind: "membership",
        id: selectedTarget.edge.id,
        anchor,
      });
    }
  }, [selectedTarget, selectionAnchor, openDraft]);

  const handleOpen = useCallback(
    (id: string) => {
      if (id.startsWith("inferred:")) {
        updateSession({ type: "setPanel", panel: "reason" });
        updateSession({
          type: "setInferredFocus",
          key: id.slice("inferred:".length),
        });
        return;
      }
      const node = projection.nodes.find((item) => item.id === id);
      if (node) {
        const anchor = toScreen(
          { x: node.x, y: node.y },
          session.camera,
          viewport,
        );
        if (node.kind === "class") {
          void openDraft({
            kind: "class",
            id,
            at: { x: node.x, y: node.y },
            anchor,
          });
        } else {
          void openDraft({
            kind: "individual",
            id,
            at: { x: node.x, y: node.y },
            anchor,
          });
        }
        return;
      }
      const line = lines.find((item) => item.id === id);
      if (!line) return;
      const anchor = toScreen(
        { x: line.x, y: line.y },
        session.camera,
        viewport,
      );
      if (line.kind === "property" && line.propertyId) {
        void openDraft({
          kind: "property",
          propertyId: line.propertyId,
          focusConnectionId: line.id,
          anchor,
        });
      } else if (line.kind === "subclass" || line.kind === "disjoint") {
        void openDraft({
          kind: "link",
          id: line.id,
          sourceId: line.a,
          at: { x: line.x, y: line.y },
          anchor,
        });
      } else if (line.kind === "assertion") {
        void openDraft({ kind: "fact", id: line.id, anchor });
      } else if (line.kind === "membership") {
        void openDraft({ kind: "membership", id: line.id, anchor });
      }
    },
    [
      lines,
      openDraft,
      projection.nodes,
      session.camera,
      updateSession,
      viewport,
    ],
  );

  const removeSelection = useCallback(() => {
    if (!selectedTarget) return;
    const anchor = selectionAnchor ?? undefined;
    const target: RemovalTarget =
      selectedTarget.kind === "class"
        ? { kind: "class", id: selectedTarget.id }
        : selectedTarget.kind === "individual"
          ? { kind: "individual", id: selectedTarget.id }
          : selectedTarget.kind === "property"
            ? { kind: "connection", id: selectedTarget.edge.id }
            : selectedTarget.kind === "link"
              ? { kind: "classLink", id: selectedTarget.edge.id }
              : selectedTarget.kind === "assertion"
                ? { kind: "assertion", id: selectedTarget.edge.id }
                : { kind: "membership", id: selectedTarget.edge.id };
    void openDraft({ kind: "remove", target, anchor });
  }, [selectedTarget, selectionAnchor, openDraft]);

  const handleEscape = useCallback(() => {
    if (session.picking) {
      updateSession({ type: "cancelPicking" });
      return;
    }
    if (session.draft) {
      void requestCloseDraft();
      return;
    }
    if (session.activePanel) {
      closeActivePanel();
      return;
    }
    if (session.selection) {
      if (session.highlightNodeId !== null) {
        updateSession({ type: "setHighlight", on: false });
      }
      updateSession({ type: "select", id: null });
      return;
    }
    if (session.highlightNodeId !== null) {
      updateSession({ type: "setHighlight", on: false });
    }
  }, [
    session.picking,
    session.draft,
    session.activePanel,
    session.selection,
    session.highlightNodeId,
    closeActivePanel,
    requestCloseDraft,
    updateSession,
  ]);

  const handleToggleRun = useCallback(() => {
    if (session.reasonerOn) {
      updateSession({ type: "setReasonerOn", on: false });
      return;
    }
    updateSession({ type: "setReasonerOn", on: true });
    const inferred = [...reasoner.facts.values()].filter(
      (fact) => fact.inferred,
    );
    const reveal = new Set<LayerName>();
    for (const fact of inferred) {
      for (const layer of layersForFact(doc, fact)) {
        reveal.add(layer);
      }
    }
    if (reasoner.constraints.size > 0) {
      reveal.add("classes");
      reveal.add("individuals");
    }
    if (reveal.size > 0) {
      updateSession({
        type: "showLayers",
        layers: orderedLayers(reveal),
      });
    }
  }, [doc, reasoner, session.reasonerOn, updateSession]);

  const handleFocus = useCallback(
    (key: string | null) => {
      if (key === null || key === session.inferredFocus) {
        updateSession({ type: "setInferredFocus", key: null });
        return;
      }
      updateSession({ type: "setInferredFocus", key });
      updateSession({ type: "setPanel", panel: "reason" });

      let targetId: string | undefined;
      const reveal = new Set<LayerName>();
      if (key.startsWith("constraint:")) {
        const constraint = reasoner.constraints.get(
          key.slice("constraint:".length),
        );
        targetId = constraint?.individualId;
        if (constraint) {
          reveal.add("classes");
          reveal.add("individuals");
        }
      } else {
        const fact = reasoner.facts.get(key);
        if (fact) {
          const endpoints = [fact.s, fact.o];
          targetId =
            endpoints.find((id) =>
              projection.nodes.some((node) => node.id === id),
            ) ??
            endpoints.find(
              (id) =>
                doc.classes.some((record) => record.id === id) ||
                doc.individuals.some((record) => record.id === id),
            );
          for (const layer of layersForFact(doc, fact)) {
            reveal.add(layer);
          }
        }
      }
      if (!targetId) return;
      if (reveal.size > 0) {
        updateSession({
          type: "showLayers",
          layers: orderedLayers(reveal),
        });
      }
      const point =
        projection.nodes.find((node) => node.id === targetId) ??
        doc.positions.find((position) => position.nodeId === targetId);
      if (point) {
        updateSession({
          type: "setCamera",
          camera: centerOn(
            session.camera,
            { x: point.x, y: point.y },
            viewport,
          ),
        });
      }
    },
    [
      doc,
      projection.nodes,
      reasoner,
      session.camera,
      session.inferredFocus,
      updateSession,
      viewport,
    ],
  );

  const handleApplyFix = useCallback(
    (fix: FixOption) => {
      try {
        const next = fix.apply(doc);
        run(() => ({ doc: next }));
        notify("Contradiction fixed · " + fix.label);
      } catch (error) {
        notify(
          error instanceof Error ? error.message : "Could not apply fix",
          "error",
        );
      }
    },
    [doc, notify, run],
  );

  useEffect(() => {
    const key = session.inferredFocus;
    if (!key) return;
    if (key.startsWith("constraint:")) {
      const constraint = reasoner.constraints.get(
        key.slice("constraint:".length),
      );
      if (!constraint || !constraintNarrows(reasoner, constraint)) {
        updateSession({ type: "setInferredFocus", key: null });
      }
      return;
    }
    if (!reasoner.facts.get(key)?.inferred) {
      updateSession({ type: "setInferredFocus", key: null });
    }
  }, [reasoner, session.inferredFocus, updateSession]);

  const highlightKeys = useMemo(() => {
    const focus = session.inferredFocus;
    if (!focus) return undefined;
    if (focus.startsWith("constraint:")) {
      const constraint = reasoner.constraints.get(
        focus.slice("constraint:".length),
      );
      if (!constraint) return undefined;
      return new Set(
        explain(reasoner, [constraint.from]).map((fact) =>
          factKey(fact.s, fact.p, fact.o),
        ),
      );
    }
    const fact = reasoner.facts.get(focus);
    if (!fact?.inferred) return undefined;
    return new Set(
      explain(reasoner, [focus]).map((item) =>
        factKey(item.s, item.p, item.o),
      ),
    );
  }, [reasoner, session.inferredFocus]);

  const focusedInferredId = useMemo(() => {
    const focus = session.inferredFocus;
    if (!focus || focus.startsWith("constraint:")) return null;
    return reasoner.facts.get(focus)?.inferred
      ? `inferred:${focus}`
      : null;
  }, [reasoner, session.inferredFocus]);

  useHotkeys({
    onEscape: handleEscape,
    onEdit: editSelection,
    onRemove: removeSelection,
    onCycle: cycleSelection,
    onMove: moveSelected,
    hasNodeSelection: Boolean(selectedNode),
    hasSelection: session.selection !== null,
  });

  const toggleSemanticPanel = async (panel: SemanticPanel) => {
    if (sessionRef.current.activePanel === panel) {
      updateSession({ type: "setPanel", panel: null });
      return;
    }
    if (isNewClassDraft(sessionRef.current.draft)) {
      await requestCloseDraft();
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      if (isNewClassDraft(sessionRef.current.draft)) return; // user kept it
    }
    updateSession({ type: "setPanel", panel });
  };

  const viewportCenter = {
    x: viewport.width / 2,
    y: viewport.height / 2,
  };

  const handleExport = () => {
    downloadJson(doc.name, doc);
    notify("Exported JSON");
  };

  const openAddClass = () => {
    const center = toWorld(
      viewportCenter,
      session.camera,
      viewport,
    );
    const at = freeSpot(doc.positions, {
      x: center.x + 40,
      y: center.y + 40,
    });
    void openDraft({ kind: "class", at });
  };

  const saveWarning: SaveWarning | null =
    persistence.status === "Unsaved" || persistence.status === "Memory only"
      ? {
          label: persistence.status,
          title:
            persistence.status === "Memory only" && boot.failure
              ? boot.failure
              : persistence.status,
          onClick: () => {
            void handleStatusClick();
          },
        }
      : null;

  return (
    <AppShell
      saveStatus={persistence.status}
      chrome={
        <TopChrome
          title={doc.name}
          titleMenuOpen={session.activePanel === "file"}
          onTitleMenu={() => {
            void togglePanel("file");
          }}
          titleButtonRef={titleButtonRef}
          saveWarning={saveWarning}
          layers={session.layers}
          onToggleLayer={handleToggleLayer}
          tools={{
            propertiesOpen: session.activePanel === "properties",
            factsOpen: session.activePanel === "facts",
            findOpen: session.activePanel === "find",
            onAddClass: openAddClass,
            onToggleProperties: () => {
              void togglePanel("properties");
            },
            onToggleFacts: () => {
              void togglePanel("facts");
            },
            onToggleFind: () => {
              void togglePanel("find");
            },
            propertiesButtonRef,
            factsButtonRef,
            findButtonRef,
            addClassButtonRef,
          }}
          semanticOpen={semanticPanel}
          reasonerActive={session.reasonerOn}
          onToggleSemantic={toggleSemanticPanel}
          reasonTabRef={reasonTabRef}
          owlTabRef={owlTabRef}
          onFit={fitVisible}
        />
      }
      infoBar={
        <InfoBar
          classes={doc.classes.length}
          properties={doc.properties.length}
          connections={
            doc.propertyConnections.filter(
              (connection) =>
                connection.domainId !== undefined &&
                connection.rangeId !== undefined,
            ).length
          }
          individuals={doc.individuals.length}
          onHelp={() => {
            void togglePanel("help");
          }}
          helpButtonRef={helpButtonRef}
        />
      }
      extra={
        <>
          {card ? (
            <Drawer
              open={cardOpen}
              id={DRAWER_CARD_META[card].id}
              title={DRAWER_CARD_META[card].title}
              wide={card === "owl"}
              onClose={closeCard}
              onExited={() => {
                if (!openCardRef.current) {
                  setShownCard(null);
                  setShownAddClassDraft(null);
                }
              }}
              returnFocusTo={
                card === "properties" ? propertiesButtonRef
                : card === "facts" ? factsButtonRef
                : card === "find" ? findButtonRef
                : card === "reason" ? reasonTabRef
                : card === "owl" ? owlTabRef
                : addClassButtonRef
              }
              initialFocusRef={
                card === "properties" ? propertiesSearchRef
                : card === "find" ? findSearchRef
                : card === "addClass" ? addClassNameRef
                : undefined
              }
              titleMeta={
                card === "facts"
                  ? <span className={factsStyles.count} data-facts-count="">{factsCount}</span>
                  : undefined
              }
            >
              {card === "reason" ? (
                <ReasonerPanel
                  result={reasoner}
                  active={session.reasonerOn}
                  focus={session.inferredFocus}
                  onToggleRun={handleToggleRun}
                  onFocus={handleFocus}
                  onApplyFix={handleApplyFix}
                  onClose={() =>
                    updateSession({ type: "setPanel", panel: null })
                  }
                />
              ) : card === "owl" ? (
                <OwlPanel doc={doc} />
              ) : card === "properties" ? (
                <PropertiesPanel searchRef={propertiesSearchRef} />
              ) : card === "facts" ? (
                <FactsPanel viewport={viewport} />
              ) : card === "find" ? (
                <FindPanel viewport={viewport} searchRef={findSearchRef} />
              ) : classDraftForDrawer ? (
                <ClassForm
                  key={JSON.stringify(classDraftForDrawer)}
                  draft={classDraftForDrawer}
                  drawer
                  nameInputRef={addClassNameRef}
                />
              ) : null}
            </Drawer>
          ) : null}
          {session.activePanel === "help" && (
            <HelpPanel onClose={closeActivePanel} />
          )}
          {session.activePanel === "file" && (
            <FileMenu
              triggerRef={titleButtonRef}
              onClose={closeFileMenu}
              onNewGraph={handleNewGraph}
              onRenameGraph={handleRenameGraph}
              onOpenJson={handleOpenJson}
              onExportJson={handleExport}
              onRecoverPrevious={() => {
                void handleRecoverPrevious();
              }}
              onTryExample={() =>
                offerCandidate(exampleSample, "Sample graph")
              }
            />
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(event) => {
              void handleFileChange(event);
            }}
          />
          {candidate ? (
            <ReplaceDialog
              currentName={doc.name}
              candidate={candidate}
              onCancel={() => setCandidate(null)}
              onReplace={() => {
                void applyCandidate();
              }}
              onExportCurrent={handleExport}
            />
          ) : null}
          {!session.draft &&
            session.activePanel === null &&
            !candidate &&
            doc.classes.length === 0 &&
            doc.individuals.length === 0 &&
            doc.properties.length === 0 &&
            !gestures.previewNode && (
              <Welcome
                onAddClass={openAddClass}
                onTryExample={() =>
                  offerCandidate(exampleSample, "Sample graph")
                }
                onOpenJson={handleOpenJson}
              />
            )}
          {!session.draft &&
            session.activePanel === null &&
            !candidate &&
            projection.nodes.length === 0 &&
            (doc.classes.length > 0 || doc.individuals.length > 0) && (
              <LayerEmptyState
                layers={session.layers}
                hasClasses={doc.classes.length > 0}
                hasIndividuals={doc.individuals.length > 0}
                onShowLayer={(layer) =>
                  updateSession({ type: "setLayer", layer, visible: true })
                }
              />
            )}
          {!session.draft &&
            (session.activePanel === null ||
              session.activePanel === "reason" ||
              session.activePanel === "owl") &&
            !session.inferredFocus &&
            selectedTarget &&
            selectionAnchor && (
              <SelectionBar
                target={selectedTarget}
                anchor={selectionAnchor}
                camera={session.camera}
                viewport={viewport}
              />
            )}
          <EditorHost />
        </>
      }
    >
      <Canvas
        boardRef={boardRef}
        handlers={gestures.handlers}
        nodes={renderedNodes}
        lines={lines}
        focus={focus}
        selected={session.selection}
        camera={session.camera}
        untypedIds={untypedIds}
        focusedInferredId={focusedInferredId}
        highlightFactKeys={highlightKeys}
        onSelect={handleSelect}
        onOpen={handleOpen}
        onViewportChange={handleViewport}
      />
    </AppShell>
  );
}
