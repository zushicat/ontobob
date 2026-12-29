import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import styles from "./IconButton.module.css";

export type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-label"
> & {
  label: string;
  active?: boolean;
  tone?: "default" | "danger";
  variant?: "default" | "clay";
  children: ReactNode;
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      label,
      active = false,
      tone = "default",
      variant = "default",
      type = "button",
      className,
      children,
      ...rest
    },
    ref,
  ) {
    const classes = [
      styles.iconButton,
      variant === "clay" ? styles.clay : undefined,
      active ? styles.active : undefined,
      tone === "danger" ? styles.danger : undefined,
      className,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        title={label}
        className={classes}
        {...rest}
      >
        {children}
      </button>
    );
  },
);
