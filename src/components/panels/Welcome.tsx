import { Button } from "../ui/Button";
import styles from "./Welcome.module.css";

export type WelcomeProps = {
  onAddClass: () => void;
  onTryExample: () => void;
  onOpenJson: () => void;
};

export function Welcome({
  onAddClass,
  onTryExample,
  onOpenJson,
}: WelcomeProps) {
  return (
    <div className={styles.welcome}>
      <section className={styles.card} aria-label="Welcome">
        <img
          className={styles.art}
          src="/graph-motif.svg"
          alt=""
          aria-hidden="true"
        />
        <h2>Start your graph</h2>
        <p>Add class to begin, or explore a sample graph.</p>
        <div className={styles.actions}>
          <Button variant="primary" onClick={onAddClass}>
            Add class
          </Button>
          <Button variant="outline" onClick={onTryExample}>
            Try Example
          </Button>
          <Button
            variant="ghost"
            className={styles.linkButton}
            onClick={onOpenJson}
          >
            Open JSON
          </Button>
        </div>
      </section>
    </div>
  );
}
