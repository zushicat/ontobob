import { X } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import styles from "./HelpPanel.module.css";

export function HelpPanel({ onClose }: { onClose: () => void }) {
  return (
    <section className={`panel ${styles.panel}`} aria-label="Help">
      <div className={styles.head}>
        <h2>Help</h2>
        <IconButton label="Close" onClick={onClose}>
          <X aria-hidden="true" />
        </IconButton>
      </div>
      <div className={styles.scroll}>
        <section>
          <h3>Navigating</h3>
          <p>
            Drag the empty board to pan; drag any node to move it. Scroll or
            pinch to zoom; Fit graph frames every visible plate or capsule.
          </p>
        </section>
        <section>
          <h3>Tools and stated facts</h3>
          <p>
            The tools at the top hold Add class, Properties, Stated facts and
            Find. <strong>Stated facts</strong> lists every statement given in
            the graph — property facts, types and class relations — grouped as
            Facts, Types and Class relations. Click a row to reveal the layers
            it needs, select it and centre the canvas. Inferred facts are not
            listed; the Reasoner covers those. Class connections and property
            rules live in Properties.
          </p>
        </section>
        <section>
          <h3>Editing</h3>
          <p>
            Select a plate or wire to open its contextual tools. Use the plus
            button to connect classes or add individuals and facts. Drag a node
            to move it, or nudge a selected node with the arrow keys. Double-click
            or press F2 to edit, and Delete to remove. The selection bar&apos;s
            Remove button opens a preview of what will be removed. There is no
            undo history: each save is permanent. Removal dialogs preview what
            will be removed, and Recover previous save in the title menu
            restores the previous autosave.
          </p>
        </section>
        <section>
          <h3>Layers</h3>
          <p>
            Use <strong>Classes</strong> and <strong>Individuals</strong>{" "}
            in the top bar to show or hide each layer independently. Edges
            appear only when both endpoints are visible, so memberships
            and inferred types need both layers, while facts between
            individuals appear in Individuals only. Turning both layers
            off hides the canvas but never deletes anything: counts,
            editors, removal previews and exports still include all
            records. Hidden records are revealed automatically when you
            Find, focus the reasoner, or save something that needs their
            layer.
          </p>
        </section>
        <section>
          <h3>Selecting and highlighting</h3>
          <p>
            Click a Class or Individual to select it: its card or capsule
            darkens slightly while the rest of the diagram stays as it is. Press
            the Eye button (<strong>Highlight connections</strong>) in its
            selection bar to bring the node, its direct connections and its
            immediate neighbours to full strength and fade everything else;
            press EyeOff to stop highlighting without clearing the selection.
            While highlighting is on, clicking another node moves the highlight
            there. Click the empty canvas to clear the selection and hide its
            bar: the highlight stays on, and the highlighted node stays
            emphasised. Click the highlighted node again to bring its bar back,
            then press EyeOff to stop highlighting. Selecting an edge or
            pressing Escape also ends highlighting. Dimmed items stay
            clickable and draggable. Selection, highlighting and layer
            switches are view state only; they are not saved in the document.
          </p>
        </section>
        <section>
          <h3>Reading wires</h3>
          <ul>
            <li>
              Stated wires run in rounded horizontal and vertical runs between
              node sides, ending in closed triangle arrowheads filled with the
              colour of the line. A nearly straight horizontal or vertical
              wire eases between its two sides as one gentle curve instead of
              a tiny step.
            </li>
            <li>
              A solid olive line with a closed triangle arrowhead: a property
              from its domain to its range.
            </li>
            <li>
              A solid olive line labelled subclass of: subclass of — the
              triangle points at the superclass.
            </li>
            <li>Bars at both ends: disjoint with.</li>
            <li>
              A solid rose line labelled type: membership (type) of an individual
              in a class.
            </li>
            <li>A solid rose line: a stated fact between individuals.</li>
            <li>
              A dotted green curve whose dots move toward the arrowhead: an
              inferred fact or type from the reasoner. When the inference
              takes part in a contradiction the curve and its label are red.
              With reduced motion the dots are still.
            </li>
          </ul>
        </section>
        <section>
          <h3>Shared properties</h3>
          <p>
            One property can apply to several class pairs. Open either wire
            with the same name to see and edit every class connection, its
            rules and its inverse. The content of a relationship pill is just
            its name (plus rule icons such as transitive or inverse).
          </p>
        </section>
        <section>
          <h3>Saving and export</h3>
          <p>
            Your graph saves locally as you edit. Use Export JSON to download
            a copy, and open the OWL drawer on the right to read or download
            the Turtle serialisation. Layers, selection and highlighting are
            not part of the saved graph. There is no undo/redo history; removal
            previews, Recover previous save and Export JSON are the safety nets.
          </p>
        </section>
      </div>
    </section>
  );
}
