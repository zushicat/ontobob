import { forwardRef, type ButtonHTMLAttributes } from "react";
import styles from "./Button.module.css";

export type ButtonVariant =
  | "ghost"
  | "primary"
  | "dark"
  | "danger"
  | "outline"
  | "clay";
export type ButtonTone = "default" | "teal" | "amber" | "danger";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  active?: boolean;
  tone?: ButtonTone;
  variant?: ButtonVariant;
};

const variantClass: Record<ButtonVariant, string | undefined> = {
  ghost: undefined,
  primary: styles.primary,
  dark: styles.dark,
  danger: styles.danger,
  outline: styles.outline,
  clay: styles.clay,
};

const toneClass: Record<ButtonTone, string | undefined> = {
  default: undefined,
  teal: styles.toneTeal,
  amber: styles.toneAmber,
  danger: styles.toneDanger,
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      active = false,
      tone = "default",
      variant = "ghost",
      type = "button",
      className,
      children,
      ...rest
    },
    ref,
  ) {
    const classes = [
      styles.button,
      variantClass[variant],
      toneClass[tone],
      active ? styles.active : undefined,
      className,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <button ref={ref} type={type} className={classes} {...rest}>
        {children}
      </button>
    );
  },
);
