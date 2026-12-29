import type { LayerName, LayerVisibility } from "../../domain/types";
import { ClassGlyph, IndividualGlyph } from "../ui/Glyphs";
import styles from "./LayerSwitch.module.css";

export type LayerSwitchProps = {
  layers: LayerVisibility;
  onToggle(layer: LayerName): void;
};

export function LayerSwitch({ layers, onToggle }: LayerSwitchProps) {
  return (
    <div
      className={styles.group}
      role="group"
      aria-label="Visible layers"
      data-top-cluster="layers"
    >
      <button
        type="button"
        className={styles.segment}
        aria-label="Classes"
        aria-pressed={layers.classes}
        title={layers.classes ? "Hide classes" : "Show classes"}
        data-layer="classes"
        onClick={() => onToggle("classes")}
      >
        <span className={styles.icon} aria-hidden="true">
          <ClassGlyph />
        </span>
        <span className={styles.label}>Classes</span>
        <span className={styles.dot} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={styles.segment}
        aria-label="Individuals"
        aria-pressed={layers.individuals}
        title={layers.individuals ? "Hide individuals" : "Show individuals"}
        data-layer="individuals"
        onClick={() => onToggle("individuals")}
      >
        <span className={styles.icon} aria-hidden="true">
          <IndividualGlyph />
        </span>
        <span className={styles.label}>Individuals</span>
        <span className={styles.dot} aria-hidden="true" />
      </button>
    </div>
  );
}
