import type { InputHTMLAttributes } from "react";

type TextInputProps = InputHTMLAttributes<HTMLInputElement> & {
  /** "address" is a mono, growable field for a 0x address. */
  variant?: "text" | "address";
};

const ADDRESS_DEFAULTS = { spellCheck: false, autoComplete: "off", placeholder: "0x…" } as const;

export function TextInput({ variant = "text", className, ...props }: TextInputProps) {
  const classes = ["text-input", variant === "address" && "text-input-address", className].filter(Boolean).join(" ");
  return <input type="text" {...(variant === "address" ? ADDRESS_DEFAULTS : null)} {...props} className={classes} />;
}
