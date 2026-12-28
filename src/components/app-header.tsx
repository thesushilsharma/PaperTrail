"use client";

import { SignatureIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOptimistic, useTransition, ViewTransition } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/utils";

const PUBLIC_NAV_ITEMS = [{ href: "/verify", label: "Verify" }] as const;

const WORKSPACE_NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/docs", label: "Docs" },
  { href: "/envelopes", label: "Envelopes" },
  { href: "/audit", label: "Audit" },
  { href: "/verify", label: "Verify" },
] as const;

interface AppHeaderProps {
  /** Optional right-side actions (e.g., Sign Out, user name) */
  actions?: React.ReactNode;
  /** Optional compact status badge next to brand mark */
  badge?: React.ReactNode;
  /** Constrain inner row width to match page content when true */
  contained?: boolean;
  /** Set true on auth-protected pages to avoid any nav flicker on SSR */
  authenticated?: boolean;
}

function getActiveHref(
  pathname: string,
  items: ReadonlyArray<{ href: string }>,
): string | null {
  for (const item of items) {
    if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
      return item.href;
    }
  }
  return null;
}

export function AppHeader({
  actions,
  badge,
  contained = false,
  authenticated = false,
}: AppHeaderProps) {
  const pathname = usePathname();
  const { data: session } = authClient.useSession();
  const isSignedIn = authenticated || Boolean(session?.user);
  const navItems = isSignedIn ? WORKSPACE_NAV_ITEMS : PUBLIC_NAV_ITEMS;

  const committedActive = getActiveHref(pathname, navItems);
  const [optimisticActive, setOptimisticActive] =
    useOptimistic(committedActive);
  const [, startTransition] = useTransition();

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

          {badge && isSignedIn && (
            <div className="hidden shrink-0 sm:flex">{badge}</div>
          )}

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 md:flex"
          >
            {navItems.map((item) => {
              const isHighlighted = optimisticActive === item.href;
              const isCommitted = committedActive === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isHighlighted ? "page" : undefined}
                  onNavigate={() => {
                    startTransition(() => setOptimisticActive(item.href));
                  }}
                  className={cn(
                    "relative inline-flex h-14 items-center px-2.5 text-xs font-medium transition-colors duration-150 ease-[var(--ease-out)] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    isHighlighted
                      ? "text-foreground"
                      : "text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground",
                  )}
                >
                  <span>{item.label}</span>
                  {isCommitted && (
                    <ViewTransition
                      name="app-nav-indicator"
                      share="tab-underline"
                      default="none"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-2.5 bottom-0 h-[1.5px] bg-foreground"
                      />
                    </ViewTransition>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {actions ? (
            actions
          ) : isSignedIn ? null : (
            <>
              <Button
                variant="ghost"
                size="sm"
                render={<Link href="/auth/sign-in" />}
                nativeButton={false}
              >
                Sign In
              </Button>
              <Button
                size="sm"
                render={<Link href="/auth/sign-up" />}
                nativeButton={false}
              >
                Get Started
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Compact mobile nav strip (only shown when signed in with multiple workspace destinations) */}
      {isSignedIn && (
        <nav
          aria-label="Mobile navigation"
          className="scroll-fade-x flex items-center gap-1 overflow-x-auto border-t border-border/60 px-3 py-1 md:hidden"
        >
          {navItems.map((item) => {
            const isHighlighted = optimisticActive === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isHighlighted ? "page" : undefined}
                onNavigate={() => {
                  startTransition(() => setOptimisticActive(item.href));
                }}
                className={cn(
                  "shrink-0 px-2.5 py-1.5 text-xs font-medium transition-colors",
                  isHighlighted
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}
