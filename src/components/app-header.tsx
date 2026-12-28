"use client";

import { SignatureIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/docs", label: "Docs" },
  { href: "/envelopes", label: "Envelopes" },
  { href: "/audit", label: "Audit" },
  { href: "/verify", label: "Verify" },
] as const;

interface AppHeaderProps {
  /** Optional right-side actions (e.g., Sign Out, Live badge, Add Signer) */
  actions?: React.ReactNode;
  /** Optional compact status badge next to brand mark */
  badge?: React.ReactNode;
  /** Constrain inner row width to match page content when true */
  contained?: boolean;
}

export function AppHeader({
  actions,
  badge,
  contained = false,
}: AppHeaderProps) {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-border bg-card/95 pt-[env(safe-area-inset-top,0px)] backdrop-blur-sm">
      <div
        className={cn(
          "flex h-14 items-center justify-between gap-3 px-4 sm:px-6",
          contained && "mx-auto w-full max-w-6xl",
        )}
      >
        <div className="flex min-w-0 items-center gap-3 sm:gap-5">
          <Link
            href="/"
            className="inline-flex shrink-0 items-center gap-2 rounded-none text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SignatureIcon className="size-5 shrink-0" aria-hidden="true" />
            <span
              translate="no"
              className="font-heading text-lg font-semibold tracking-tight"
            >
              PaperTrail
            </span>
          </Link>

          {badge && <div className="hidden shrink-0 sm:flex">{badge}</div>}

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "relative inline-flex h-14 items-center px-2.5 text-xs font-medium transition-colors duration-150 ease-[var(--ease-out)] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    isActive
                      ? "text-foreground"
                      : "text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground",
                  )}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-2.5 bottom-0 h-[1.5px] bg-foreground"
                    />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      </div>

      {/* Compact mobile nav strip (zero wrapping, edge-faded horizontal scroll) */}
      <nav
        aria-label="Mobile navigation"
        className="scroll-fade-x flex items-center gap-1 overflow-x-auto border-t border-border/60 px-3 py-1 md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "shrink-0 px-2.5 py-1.5 text-xs font-medium transition-colors",
                isActive ? "bg-muted text-foreground" : "text-muted-foreground",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
