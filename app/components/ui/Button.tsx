import { clsx } from "clsx";
import type { ComponentProps } from "react";
import { Link } from "react-router";

type Variant = "primary" | "secondary" | "dark" | "text";

const base =
  "inline-flex items-center justify-center gap-xs rounded-md text-button transition-colors disabled:cursor-not-allowed select-none";

const variants: Record<Variant, string> = {
  primary:
    "h-11 px-5 bg-primary text-on-primary active:bg-primary-active disabled:bg-primary-disabled disabled:text-muted",
  secondary: "h-11 px-5 bg-canvas text-ink border border-hairline active:bg-surface-soft",
  dark: "h-11 px-5 bg-surface-dark-elevated text-on-dark active:bg-surface-dark-soft",
  text: "h-11 px-0 bg-transparent text-ink underline-offset-4 hover:underline",
};

function buttonClass(variant: Variant = "primary", className?: string) {
  return clsx(base, variants[variant], className);
}

type ButtonProps = ComponentProps<"button"> & { variant?: Variant };

export function Button({ variant = "primary", className, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={buttonClass(variant, className)} {...props} />;
}

type ButtonLinkProps = ComponentProps<typeof Link> & { variant?: Variant };

export function ButtonLink({ variant = "primary", className, ...props }: ButtonLinkProps) {
  return <Link className={buttonClass(variant, className)} {...props} />;
}
