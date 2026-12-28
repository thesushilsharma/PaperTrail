import { ViewTransition } from "react";

/**
 * Explicit variant component for Suspense content arrival reveals.
 * Keeps `default="none"` so unrelated background updates stay silent.
 */
export function SuspenseReveal({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="vt-fade-in" exit="vt-fade-out" default="none">
      {children}
    </ViewTransition>
  );
}

/**
 * Explicit variant component for hierarchical list → detail navigation.
 * Reacts strictly to `nav-forward` and `nav-back` transition types.
 */
export function DirectionalPage({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition
      enter={{
        "nav-forward": "nav-forward",
        "nav-back": "nav-back",
        default: "vt-fade-in",
      }}
      exit={{
        "nav-forward": "nav-forward",
        "nav-back": "nav-back",
        default: "vt-fade-out",
      }}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}
