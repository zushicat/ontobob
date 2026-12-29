import { X } from "lucide-react";
import styles from "./Toast.module.css";

export type ToastTone = "info" | "success" | "error";

export type ToastProps = {
  message: string | null;
  tone?: ToastTone;
  onDismiss?: () => void;
};

export function Toast({ message, tone = "info", onDismiss }: ToastProps) {
  if (!message) return null;
  const classes = [styles.toast, tone !== "info" ? styles[tone] : undefined]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes} role="status">
      <span className={styles.message}>{message}</span>
      <button
        type="button"
        className={styles.dismiss}
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
