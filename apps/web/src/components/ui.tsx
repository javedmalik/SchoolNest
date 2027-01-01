import type { ReactNode, ButtonHTMLAttributes } from "react";

export function Panel({ children, className = "" }: Readonly<{ children: ReactNode; className?: string }>) {
  return <section className={"panel " + className}>{children}</section>;
}
export function StatusBadge({ children, tone }: Readonly<{ children: ReactNode; tone: "success" | "warning" | "info" | "danger" }>) {
  return <span className="badge" data-tone={tone}>{children}</span>;
}
export function Button({ className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={"primary-button " + className} {...props} />;
}
