import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * "irreversible" is reserved for the one confirm button that burns legacy tokens.
 * Nothing else on the site uses the red. "text" is an inline action set like a link.
 */
export type ButtonVariant = "primary" | "secondary" | "irreversible" | "text";

export const buttonClass = (variant: ButtonVariant = "secondary") =>
  variant === "text" ? "btn-text" : `btn btn-${variant}`;

type ButtonLinkProps = { href: string; variant?: ButtonVariant; children: ReactNode };

export function ButtonLink({ href, variant, children }: ButtonLinkProps) {
  return (
    <Link className={buttonClass(variant)} href={href}>
      {children}
    </Link>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant };

export function Button({ variant, className, type = "button", ...props }: ButtonProps) {
  const classes = className ? `${buttonClass(variant)} ${className}` : buttonClass(variant);
  return <button type={type} className={classes} {...props} />;
}
