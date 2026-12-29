# Ontobob
A stupidly simple knowledge graph building thingy.

![ontobob-screenshot.png](docs/ontobob-screenshot.png)

Ontobob is a canvas-first ontology editor with a warm visual
language: a flat ivory canvas and soft-clay top controls whose wells are
pressed into it. It stores one local v5 graph in IndexedDB, lets you build
classes, individuals, properties and shared-property connections by
direct manipulation, offers independent **Classes** / **Individuals**
layers, colour-coded individuals, and a quiet selection state with an
optional one-hop **highlight connections** mode, runs a small rule
reasoner over the stated model (inferred facts appear as green dotted
animated curves by default, or red when the inference takes part in a
contradiction), lists every stated statement in a **Stated facts**
card, and serializes the stated model to OWL Turtle. There is no undo
history: edits are saved immediately. The bundled sample is **Example**.
Everything is a static client: no server, accounts, or cloud storage are
involved.

## Quick start

Requirements: Node.js 20+ and pnpm 10+ (tested with Node 26.7.0 and pnpm
11.5.1), plus Chrome/Chromium for the browser test suite.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:3070`. On a fresh origin the app boots an empty
`Untitled` graph and shows the Welcome card with **Add class**,
**Try Example**, and **Open JSON**.

## Explore the Example graph

1. Start from the empty graph and choose **Try Example** in the title menu
   (or the Welcome button). The preview shows `6 classes · 6 individuals ·
   3 properties · 4 class connections · 14 facts` and loading replaces the
   current graph. The bundled sample is a fresh independent copy every
   time.
2. The Example opens with **Classes** and **Individuals** both on: the six
   class cards (`Person`, `Pet`, `Dog`, `Cat`, `Water`, `Car`) and the six
   individual capsules (`Peter`, `Tap Water`, `Sparkly`, `Rex`, `Fluffy`,
   `Hundu Deluxe`) show together with their rose membership and fact wires —
   12 nodes and 18 wires, framed by the load. Toggle either layer off to see
   the classes-only (six cards, seven class-level wires) or individuals-only
   view; use **Fit graph** to reframe after you change the layers.
3. Click a node or wire for its selection bar; use the Eye button to
   highlight connections or drag a node to move it. Removal previews show
   what will be removed and are permanent (no undo).
4. Click **Stated facts** in the top tools to list the 14 stated
   statements (Facts · 5, Types · 6, Class relations · 3). Click a row to
   reveal its layers, select it and centre it; inferred facts and rules
   are not listed here.
5. Click the **Reason** button in the top bar and click **Start reasoner**.
   It reveals both layers and draws three dotted curves with moving dots:
   `Rex is a Pet` is green, while `Fluffy is a Pet` and `Fluffy is a
   Person` are red because they take part in the two contradictions (the
   Issues tab; the contradictions are part of the sample, caused by
   `Fluffy drives Hundu Deluxe` against the domain of `drives`). It
   reports 3 new facts and 2 contradictions. Expand an
   inferred item for its explanation; **Stop reasoner** removes the
   inferred overlay. The Reasoner card is non-modal: the canvas stays
   undimmed and interactive while it is open. Close it with X, Escape,
   the Reason button, or by opening OWL.
6. Click the **OWL** button in the top bar to inspect stated-only Turtle,
   copy it, or download `example.ttl`; the drawer reports pairing extras
   and IRI slug collisions.
7. Use **Recover previous save** in the title menu or **Export JSON** if
   you need a backup; there is no undo/redo.

The title menu's sample section contains **Try Example** with the
`DiagramFlowVertical` icon. Loading the sample is read as a fresh
independent copy and shows a preview before replacing the current graph.

## Feature overview

- **Design and canvas** — ivory paper background with no grid, flat white
  Class cards with the Lucide `Box` glyph, orange Individual capsules
  (`#FF6A3D` face, `#A84425` rim, ink text and an ink Lucide `Dog` glyph
  directly on the face — no white disc), rose fact and membership wires,
  rounded orthogonal stated wires ending in closed triangle arrowheads
  filled with the colour of the line (disjoint links keep bars at both
  ends; a nearly straight stated wire — ≤24 px lateral spread and ≤10° off
  its axis — is one gentle cubic S with axis-aligned tangents instead of a
  tiny step), salmon fact/membership pill labels (white for class-level
  wires), and orange also marking Individuals alongside selection,
  highlight/focus and primary actions. Membership (`type`) wires are solid
  rose like the fact wires, with the same filled triangle, and a selected
  Individual becomes `#C2410C` with white text.
  Inferred facts are green by default: single gently bowed cubic
  arcs drawn from one card boundary to the other, dotted, with dots moving
  toward the arrowhead and pale-green `is a` pills, green terminal marks and green
  port dots. When an inference takes part in a contradiction its curve,
  terminal marks, port dots and dotted pill label turn red. Wire strokes,
  terminals and port dots are zoom-compensated so hairlines stay 1.25–1.5
  px on screen at any zoom.
  There is no header band: the canvas fills the window, and the controls
  float over the top of it with transparent gaps. The left cluster holds
  the logo, wordmark and title dropdown; the centred tools pill holds Add
  class, Properties, Stated facts and Find; the right cluster holds the
  Classes/Individuals switch (both dots always visible: orange when on,
  taupe when off), Reason, OWL and Fit graph. All three clusters are
  borderless, opaque soft-clay wells pressed into the canvas: a warm
  gradient fill with an inset top shadow, a light bottom edge and no
  outer drop shadow. Every top control sits on its own resting clay
  pebble, so it is visibly a button before hover: hover brightens and
  lifts the pebble, pressing pushes it in, and latched states become
  raised keys — white for an active layer, the open title menu, or an
  open Reasoner or OWL card, and solid orange for an open tool and
  selected SelectionBar toggles. The Reason button carries a right-hand
  dot that is taupe while the reasoner is idle and green while it runs.
  The title trigger and the error-only save
  warning are matching
  standalone pebbles; the logo, wordmark, sizes, positions and
  breakpoints are unchanged, and every button keeps its existing
  behaviour and accessible name. Properties, Stated facts, Find, Reasoner,
  OWL and the Add class form are non-modal cards in one right-hand drawer
  that starts below the chrome, slides in from the right edge and slides
  back out on close; switching among the tool panels (and into Add class)
  swaps its content in place. There is no dimming layer: the canvas keeps
  its colours and remains clickable, draggable and zoomable beside an
  open card. A click on the canvas closes the card and still performs that
  canvas selection; panning and wheel/pinch zoom leave it open. Floating
  cards (the drawer, Welcome/Hidden-layers, the selection bar, anchored
  editor forms, the title menu and dialogs) cast a stronger warm shadow so
  they hover over the canvas. Export JSON lives in the title menu, zoom is wheel/pinch or
  Fit graph, and there is no saved status chip while autosave is healthy.
  Inter and Crimson Pro are bundled locally under `public/fonts/` (no CDN
  requests).
- **Layers** — independent top-bar toggles **Classes** and **Individuals**
  (Classes on, Individuals off by default; the bundled **Example** opens with
  both on). A node shows iff its layer is on;
  an edge shows iff both endpoints are visible, so memberships and inferred
  types need both layers while facts between individuals appear in
  Individuals only. With both off, a quiet empty-state card offers
  **Show classes** / **Show individuals**. Counts, editors, removal
  previews and exports always include all records. Navigation and
  successful create/edit commits reveal the layers they need. Layer state
  is session-only: not persisted, no dirty/autosave change, and toggles
  never move the camera.
- **Selection and highlight** — clicking a node darkens only that node.
  The Eye/EyeOff **Highlight connections** button in the selection bar
  enables a one-hop neighbourhood emphasis: the highlighted node, visible
  incident edges and direct neighbours stay at full strength while
  everything else fades. Highlight mode is session-only, follows
  node-to-node selection while on, and is suppressed by reasoner
  explanation focus. Clicking the empty canvas clears the selection and
  hides its bar but keeps the highlight on: the highlighted node stays
  emphasised and its neighbourhood stays at full strength. Click that node
  again for its bar (EyeOff is still pressed) and press EyeOff to end
  highlighting; selecting an edge, pressing Escape, hiding/removing the
  node or replacing the graph also ends it. Dimmed items stay clickable,
  draggable and focusable. Selecting an edge never dims.
- **Canvas tools** — no select/pan modes: the canvas has one direct
  interaction mode. Add class, Properties, Stated facts and Find live in
  the top tools pill; drag the empty board to pan, drag nodes to move;
  wheel or pinch to zoom, Fit graph (in the top-right cluster) frames
  visible nodes only, and arrow keys nudge the selected node.
- **Contextual editor** — floating selection bar for classes, individuals,
  property wires, class links, memberships and assertions, anchored forms
  for every edit path, and a live removal preview. Node selections show
  `+`, Edit, Eye/EyeOff and Remove (Trash); edge selections omit the Eye.
  There is no Move button: drag nodes or nudge them with the arrow keys.
  Documents change only through the command layer; edits are saved
  immediately and there is no undo history — removal dialogs preview
  changes, and Recover previous save / Export JSON provide backups.
- **Shared properties** — one property can have several class connections;
  the property form edits connections, transitive/inverse rules, and
  reports fact usage; **Show facts** reveals Individuals and selects the
  first fact.
- **Individuals and facts** — multiple class memberships and a `No class`
  state; fact forms show applicable connections and advisory type warnings.
- **Panels** — Properties search with nested connections, Stated facts
  (grouped assertions, types and class relations with click-to-navigate),
  Find with camera centering and layer auto-reveal, Help, the title menu
  for New/Rename/Open/Export, previous-save recovery and samples.
  Properties, Stated facts, Find, Reasoner, OWL and the Add class form
  share one non-modal right-hand drawer (480 px, OWL 600 px); floating
  cards use the lifted `--shadow-card` shadow.
- **Reasoner** — subclass chains, inheritance, domain/range rules and
  union constraints, inverse and transitive rules, disjoint and constraint
  contradictions. Inferred facts appear as single gently bowed cubic
  arcs — green by default, dotted and animated, drawn from card to card
  without following the stated wires' corridor; an inference that takes
  part in a contradiction turns red (curve, terminals, ports and label).
  The drawer's **Start reasoner** / **Stop reasoner** toggle and its
  **Inferred** / **Issues** switch are soft-clay controls, and an issue
  rule badge carries a red warning triangle. The drawer lists inferred
  facts with explanations, narrowing constraints, contradictions and
  single-step fixes. Reasoning never modifies the document. On `Example`
  it derives 3 new facts and reports 2 contradictions; two of the three
  inferences take part in those contradictions.
- **OWL drawer** — deterministic stated-only Turtle with fixed `ex:`
  prefix, direct/union domains and ranges, symmetric inverse axioms emitted
  once, transitive declarations, types, assertions and
  `owl:NamedIndividual` fallback. Copy and Download `.ttl` are provided.
- **Persistence and migration** — debounced autosave, previous-save
  recovery, cross-tab revision conflict detection, v5 JSON export/import,
  read-as-copy v0.3/v0.4 migration with preview and warnings, and a
  memory-only fallback when local storage is unavailable.
- **Samples** — `Example` is the only bundled sample: a validated v5
  document copied verbatim from the supplied asset. Test-only v5 fixtures
  for Drinks, Pets and the data pipeline live under `tests/fixtures/` and
  are not shipped in the app.

## Keyboard and touch shortcuts

- There is no app-level undo/redo; text fields still use the browser's
  native undo. Use removal previews, Recover previous save or Export JSON
  before destructive edits.
- **F2** — edit the selected object; **Enter** also edits when the
  selected canvas item or document body has focus.
- **Delete** — open removal confirmation for the selection.
- **Alt+ArrowLeft / Alt+ArrowRight** — cycle selection across visible
  plates and wires; landing on a node selects it (highlight mode stays off
  unless already on), landing on an edge ends highlight.
- **Arrow keys** — nudge a selected node by 24 world units.
- **Escape** — cancel picking, close the active form (discard confirmation
  when dirty), close a panel/drawer/menu, clear selection, in that order.
  Escape also ends highlighting: with a selection it clears both; after an
  empty-canvas click it ends the lingering highlight. With an anchored
  editor form open above a drawer card, Escape closes the form first and
  the card on the next press; closing a card from the canvas leaves focus
  on the canvas.
- **Layer toggles** — the top-bar **Classes** / **Individuals** buttons are
  keyboard-reachable, toggle with Space/Enter, and expose `aria-pressed`.
- **Empty canvas click** clears the selection and hides its bar but keeps
  the highlight on; click the highlighted node again, then EyeOff, to end
  it.
- **Double-click** a plate or wire — edit it.
- **Touch** — tap to select (including dimmed nodes) and turn highlight on
  with the Eye button; drag a plate to move it, drag empty board to pan,
  pinch to zoom. Anchored editor forms become a bottom sheet at narrow
  widths. Properties, Stated facts, Find, Reasoner, OWL and Add class share
  one right-hand drawer that slides in from the right and back out on
  close without dimming or blocking the uncovered canvas.
- **Wheel** — zoom around the pointer when the board is hovered.

View state (layers, selection, highlight and camera) is not saved in the
document. Opening a graph applies its initial layers — both layers for the
bundled Example, Classes-only for any other graph — so a reload of the
Example shows both layers again.

## Files and data

- **Local store** — IndexedDB database `ontobob5`, version 1, object store
  `graphs` with keys `active` and `previous`; each value is
  `{ doc, revision, savedAt }`. Saves are serialized and guarded by the
  expected revision; a saved snapshot moves into `previous` unless the save
  explicitly preserves it (recovery).
- **Autosave** — edits are debounced for 400 ms and saved silently; no
  saved-status chip is shown while saving is healthy. If saving stops
  (`Unsaved`, e.g. after a revision conflict) or local storage is
  unavailable (`Memory only`), a danger-toned warning with that text
  appears in the top-left cluster after the title. Unsaved work can always
  be exported; a conflict stops further autosaves.
- **JSON format** — schema v5 documents carry `schemaVersion: 5`, `id`,
  `name`, `classes`, `individuals`, `properties`, `propertyConnections`,
  `classLinks`, `memberships`, `assertions` and `positions`. No history,
  camera, reasoner, layer, selection, highlight or Turtle data is exported.
  v0.6 introduces no document format change.
- **Legacy imports** — v0.3 (`world` shape) and v0.4 (`schemaVersion: 4`)
  files convert into v5 documents with new IDs where needed. The preview
  shows counts and every warning (normalized one-sided inverses, incomplete
  connections, duplicate facts/links, automatic placement). The original
  file is never modified; importing replaces the current browser graph
  after confirmation.
- **OWL** — generated from stated records only with the fixed `ex:`
  namespace and no inferred facts. OWL unions are a pairwise
  over-approximation of canvas connections; the drawer lists extra class
  pairs. IRI local names are allocated in class, property, individual order
  with suffixes for collisions.
- **Memory mode** — if IndexedDB cannot be opened, the app runs with a
  `Memory only` warning in the top bar: editing, samples, import and
  export still work, but changes are not retained after reload.

## Scripts

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start Vite on `http://localhost:3070`. |
| `pnpm typecheck` | TypeScript project check. |
| `pnpm lint` | ESLint over `src` and `tests`. |
| `pnpm test` | Vitest domain, canvas, app, storage and semantics unit tests. |
| `pnpm build` | Typecheck and production Vite build. |
| `pnpm browser` | Playwright scenarios A–O against a running `pnpm dev`; writes screenshots to `/tmp/onto7-*.png`. Requires Chrome. |

## Architecture

- **Pure domain** (`src/domain/`) — types, schema validation, names/IRIs,
  placement, queries, command mutations, removal impact and layer reveal
  hints. Documents are immutable.
- **Canvas** (`src/canvas/`) — endpoint-based layer projection
  (`project.ts`), shared node geometry (`nodeGeometry.ts`), rounded
  orthogonal routing with side ports, obstacle candidates and label
  placement for stated edges, plus an independent overlay for inferred
  edges (`route.ts`): each inferred edge is one gently bowed cubic arc
  drawn between ports chosen on its source and target cards, with side and
  bounded-bow selection to clear cards (the bow is capped at 0.28 of the
  chord) and with its own ports spread clear of stated ports; inferred
  labels are placed after stated labels, so toggling the
  reasoner never moves a stated wire. Near-straight stated skeletons
  (≤24 px lateral spread, ≤10° off the axis, monotone along it) are joined
  by a single symmetric cubic with axis-aligned port tangents and a
  sampled obstacle check; every other stated edge keeps the rounded
  orthogonal path. One-hop focus derivation (`focus.ts`) and camera math.
- **Semantics** (`src/semantics/`) — pure reasoner, explanation/fixes,
  label copy (including stated-fact sentences) and OWL Turtle
  serialization.
- **Storage** (`src/storage/`) — v5 codec, legacy converters, IndexedDB and
  memory local stores, download/clipboard helpers.
- **App layer** (`src/app/`) — provider/reducers (history-free editor state
  and session state with `layers`, selection, `highlightNodeId`, active panel and
  drawer presence), gestures, hotkeys and persistence hooks.
- **UI** (`src/components/`) — a full-window shell: `AppShell` holds the
  transparent fixed `TopChrome` (brand/file cluster, horizontal `ToolDock`,
  `LayerSwitch`, `SemanticTabs` for Reason/OWL, Fit graph, and the
  error-only save warning), the full-window canvas (`NodePlate`, `Wire`,
  `WireLabel`), the bottom-left `InfoBar`, and the contextual `SelectionBar`
  with Eye/EyeOff and Trash. `Drawer` is the one right-hand host for
  Properties, Stated facts, Find, Reasoner, OWL and the Add class form
  (`drawerCards.ts` maps the session's active panel or new-class draft to
  the shown card); `LayerEmptyState` and `HelpPanel` stay floating panels.
  No overlay; the selection bar and anchored editor forms sit above the
  drawer; canvas shortcuts are skipped only while focus is inside a card.
  The file menu keeps its `DiagramFlowVertical` sample entry. `fit()` takes a
  top inset so framing clears the floating chrome. Top-chrome controls
  are skinned with the `--clay-*` tokens (borderless wells, resting
  pebbles, white latched layers/title/open Reasoner and OWL keys, and
  orange open tools); `IconButton` exposes an opt-in `clay` variant used
  by the top chrome and `Button` gained a `clay` variant used by the
  Reasoner Start/Stop control. `--danger-strong` carries the red issue
  text. Forms call commands/queries only. `src/samples/example.json` is
  the single bundled sample.


## Known limitations and out of scope

- No folder sync or multi-graph library; the browser holds one current
  graph plus one previous snapshot. No dark theme, multi-selection,
  multi-hop highlight, automatic layout or edge bundling.
- No undo/redo history. Confirmed edits are permanent; removal dialogs
  preview changes, and Recover previous save / Export JSON are the
  available safety nets.
- The top controls float over the canvas: when you pan or zoom, cards and
  wires can pass beneath them (Fit graph frames below the chrome). On
  narrow widths the top controls become icon-only (their accessible names
  and tooltips stay), and there are no zoom −/+/percentage buttons —
  zoom with the wheel/pinch or Fit graph.
- The right-hand drawer (Properties, Stated facts, Find, Reasoner, OWL,
  Add class; 480 px, OWL 600 px; full width below the chrome on phones)
  covers only its own area and has no dimming layer. A click on the canvas
  closes the card and still performs that canvas selection; clicks on the
  top chrome do not dismiss it. Close it with the canvas click, X, Escape,
  its top-bar button or by opening another card.
- Rounded orthogonal routing is a deterministic heuristic, not a general
  planar graph router; very dense graphs may still route under a card or
  cross other wires. Inferred edges are one gently bowed cubic arc per
  edge: side, bow and port choices are a deterministic heuristic that
  clears cards on normal graphs, but in extremely dense layouts the
  least-hit single cubic may still touch a card; inferred edges are an
  overlay and do not move stated wires. Their dot movement is decorative and disabled
  under `prefers-reduced-motion`. Near-straight smoothing is a whole-route
  rule: a tiny jog inside an otherwise large orthogonal detour is not
  smoothed (no such case exists in the Example or the fixtures).
- Highlight connections is the only highlight mode; dimmed elements stay in
  the tab order intentionally so the view is never a trap.
- Layers, selection, highlight and camera are view state only: reloading or
  opening another graph resets them; they are not part of JSON or autosave.
  The bundled Example always starts with both layers on; no layer state is
  persisted.
- Individuals-only intentionally lacks membership edges and inferred types
  because their Class endpoints are hidden; the Reasoner drawer still
  reports them and running or expanding an inferred item reveals both
  layers.
- No literals, property chains, custom IRIs, or full description-logic
  reasoning; OWL serialization is stated-only and pairwise over-approximated
  for union domains/ranges.
- `Example` intentionally contains two reasoner contradictions (Fluffy is a
  Cat/Pet and Person conflict via the domain of `drives`) so the Issues tab
  and fixes can be tried.
- Tested in Chrome/Chromium. Clipboard copy, download and IndexedDB require
  a normal browser context; without IndexedDB the app falls back to
  memory-only mode.
