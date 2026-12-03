import type { ReactNode } from "react";
import { asset } from "../links";

export function ResourceLink({ href, label }: { href: string; label: ReactNode }) {
  if (href.startsWith("mailto:")) {
    return <a href={href}>{label}</a>;
  }
  if (href.startsWith("https://")) {
    return <a href={href} target="_blank" rel="noopener noreferrer">{label}</a>;
  }
  return <a href={asset(href)} target="_blank" rel="noopener">{label}</a>;
}
