import { clsx } from "clsx";
import type { ComponentProps } from "react";
import { Link } from "react-router";

type Variant = "primary" | "secondary" | "dark" | "text";

const base =
  "inline-flex items-center justify-center gap-xs rounded-md text-button transition-[background-color,border-color,box-shadow] duration-150 disabled:cursor-not-allowed select-none";

const variants: Record<Variant, string> = {
  primary:
    "h-12 px-6 bg-primary text-on-primary shadow-subtle hover:bg-primary-active disabled:bg-primary-disabled disabled:text-muted disabled:shadow-none",
  secondary: "h-12 px-6 bg-canvas text-ink border border-hairline hover:border-ink/25 active:bg-surface-soft",
  dark: "h-12 px-6 bg-surface-dark text-on-dark hover:bg-surface-dark-elevated",
  text: "h-12 px-0 bg-transparent text-ink underline-offset-4 hover:underline",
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
