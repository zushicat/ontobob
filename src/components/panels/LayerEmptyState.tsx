import type { LayerName, LayerVisibility } from "../../domain/types";
import { Button } from "../ui/Button";
import styles from "./LayerEmptyState.module.css";

export type LayerEmptyStateProps = {
  layers: LayerVisibility;
  hasClasses: boolean;
  hasIndividuals: boolean;
  onShowLayer(layer: LayerName): void;
};

export function LayerEmptyState({
  layers,
  hasClasses,
  hasIndividuals,
  onShowLayer,
}: LayerEmptyStateProps) {
  const bothHidden = !layers.classes && !layers.individuals;
  const actions: LayerName[] = [];
  if (!layers.classes && hasClasses) actions.push("classes");
  if (!layers.individuals && hasIndividuals) actions.push("individuals");
  return (
    <div className={styles.wrap}>
      <section className={styles.card} aria-label="Hidden layers">
        <h2>{bothHidden ? "Both layers are hidden" : "Nothing visible in these layers"}</h2>
        <p>Turn a layer on to see your graph.</p>
        <div className={styles.actions}>
          {actions.map((layer) => (
            <Button
              key={layer}
              variant="outline"
              onClick={() => onShowLayer(layer)}
            >
              {layer === "classes" ? "Show classes" : "Show individuals"}
            </Button>
          ))}
        </div>
      </section>
    </div>
  );
}
