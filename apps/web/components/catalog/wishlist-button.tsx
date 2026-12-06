"use client";

import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

interface WishlistStoreState {
  readonly loaded: boolean;
  readonly authenticated: boolean;
  readonly variantIds: readonly string[];
}

let storeState: WishlistStoreState = {
  loaded: false,
  authenticated: false,
  variantIds: [],
};

let inflightFetch: Promise<WishlistStoreState> | null = null;
let idleScheduled = false;
let lastFetchedAt = 0;
const WISHLIST_STALE_MS = 2_000;
const listeners = new Set<() => void>();

function scheduleIdleWishlistLoad(): void {
  if (typeof window === "undefined") return;
  if (idleScheduled || inflightFetch) return;
  const isFresh = storeState.loaded && Date.now() - lastFetchedAt < WISHLIST_STALE_MS;
  if (isFresh || (storeState.loaded && storeState.authenticated)) return;
  idleScheduled = true;
  const run = () => {
    idleScheduled = false;
    void ensureWishlistLoaded();
  };
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(run, { timeout: 1200 });
  } else {
    window.setTimeout(run, 250);
  }
}

function emitStoreChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function syncWishlistStore(variantIds: readonly string[]): void {
  storeState = {
    loaded: true,
    authenticated: true,
    variantIds: [...new Set(variantIds)],
  };
  lastFetchedAt = Date.now();
  emitStoreChange();
}

export function resetWishlistStore(): void {
  inflightFetch = null;
  idleScheduled = false;
  lastFetchedAt = 0;
  storeState = {
    loaded: false,
    authenticated: false,
    variantIds: [],
  };
  emitStoreChange();
}

function subscribeStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getServerSavedSnapshot(): boolean {
  return false;
}

async function ensureWishlistLoaded(options?: {
  readonly force?: boolean;
}): Promise<WishlistStoreState> {
  const isFresh = storeState.loaded && Date.now() - lastFetchedAt < WISHLIST_STALE_MS;
  if (!options?.force && isFresh) return storeState;
  if (!options?.force && storeState.loaded && storeState.authenticated) return storeState;
  if (inflightFetch) return inflightFetch;

  inflightFetch = fetch("/api/wishlist", {
    method: "GET",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  })
    .then(async (response) => {
      if (!response.ok) {
        return null;
      }
      const data = (await response.json()) as {
        authenticated?: unknown;
        variantIds?: unknown;
      };
      const authenticated = data.authenticated === true;
      const variantIds = Array.isArray(data.variantIds)
        ? data.variantIds.filter((item): item is string => typeof item === "string")
        : [];
      return { loaded: true, authenticated, variantIds } satisfies WishlistStoreState;
    })
    .catch(() => null)
    .then((next) => {
      inflightFetch = null;
      if (next) {
        const previous = storeState;
        storeState = next;
        lastFetchedAt = Date.now();
        const unchangedEmptyGuest =
          !previous.authenticated &&
          !next.authenticated &&
          previous.variantIds.length === 0 &&
          next.variantIds.length === 0;
        if (!unchangedEmptyGuest) {
          emitStoreChange();
        }
        return next;
      }
      return storeState;
    });

  return inflightFetch;
}

function setVariantSavedState(variantId: string, saved: boolean): void {
  const nextSet = new Set(storeState.variantIds);
  if (saved) {
    nextSet.add(variantId);
  } else {
    nextSet.delete(variantId);
  }
  storeState = {
    loaded: true,
    authenticated: true,
    variantIds: [...nextSet],
  };
  lastFetchedAt = Date.now();
  emitStoreChange();
}

function currentReturnPath(): string {
  if (typeof window === "undefined") return "/productos";
  return `${window.location.pathname}${window.location.search}`;
}

export function WishlistButton({
  variantId,
  productName,
  variant = "icon",
  size = "sm",
  className = "",
  testId,
}: {
  readonly variantId: string;
  readonly productName: string;
  readonly variant?: "icon" | "button";
  readonly size?: "sm" | "lg";
  readonly className?: string;
  readonly testId?: string;
}) {
  const router = useRouter();
  const saved = useSyncExternalStore(
    subscribeStore,
    () => storeState.authenticated && storeState.variantIds.includes(variantId),
    getServerSavedSnapshot,
  );
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    scheduleIdleWishlistLoad();
  }, []);

  async function handleClick() {
    if (pending) return;
    setErrorMessage(null);
    setPending(true);
    const nextPath = currentReturnPath();
    try {
      const current =
        !storeState.loaded || !storeState.authenticated
          ? await ensureWishlistLoaded({ force: !storeState.authenticated })
          : storeState;
      if (!current.loaded) {
        setErrorMessage("No pudimos verificar tu sesión. Inténtalo de nuevo.");
        return;
      }
      if (!current.authenticated) {
        router.push(`/ingresar?next=${encodeURIComponent(nextPath)}`);
        return;
      }
      const isCurrentlySaved = current.variantIds.includes(variantId);

      const response = await fetch("/api/wishlist", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          variantId,
          mode: isCurrentlySaved ? "remove" : "add",
        }),
      });

      if (response.status === 401) {
        resetWishlistStore();
        router.push(`/ingresar?next=${encodeURIComponent(nextPath)}`);
        return;
      }

      const payload = (await response.json().catch(() => null)) as {
        ok?: unknown;
        saved?: unknown;
        error?: unknown;
      } | null;

      if (!response.ok || payload?.ok !== true) {
        setErrorMessage(
          typeof payload?.error === "string"
            ? payload.error
            : "No pudimos actualizar tus favoritos.",
        );
        return;
      }

      setVariantSavedState(variantId, payload.saved === true);
    } catch {
      setErrorMessage("No pudimos actualizar tus favoritos. Inténtalo de nuevo.");
    } finally {
      setPending(false);
    }
  }

  const label = saved
    ? `Quitar ${productName} de favoritos`
    : `Guardar ${productName} en favoritos`;

  if (variant === "icon") {
    const iconButtonSize = size === "lg" ? "size-11" : "size-11 sm:size-9";
    const iconGlyphSize = size === "lg" ? "size-5" : "size-4";
    return (
      <div className="relative inline-flex shrink-0 flex-col items-end">
        <button
          type="button"
          onClick={() => void handleClick()}
          disabled={pending}
          aria-pressed={saved}
          aria-label={label}
          title={saved ? "En tus favoritos" : "Guardar en favoritos"}
          data-testid={testId ?? `wishlist-toggle-${variantId}`}
          className={`inline-flex ${iconButtonSize} shrink-0 items-center justify-center rounded-full border border-input bg-background/95 text-foreground shadow-xs outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-primary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
            saved ? "border-primary/40 bg-accent text-primary" : ""
          } ${className}`}
        >
          <Heart className={`${iconGlyphSize} ${saved ? "fill-current" : ""}`} aria-hidden="true" />
        </button>
        {errorMessage ? (
          <p
            role="alert"
            className="mt-1 max-w-44 rounded-md border border-destructive bg-background px-2 py-1 text-right text-[11px] font-medium text-destructive shadow-xs"
          >
            {errorMessage}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={pending}
        aria-pressed={saved}
        data-testid={testId ?? "pdp-wishlist-button"}
        className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-sm font-semibold outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
          saved
            ? "border-primary bg-accent text-primary"
            : "border-border bg-studio-canvas text-foreground hover:border-primary/60 hover:bg-card hover:text-primary"
        } ${className}`}
      >
        <Heart className={`size-4 shrink-0 ${saved ? "fill-current" : ""}`} aria-hidden="true" />
        <span>
          {pending ? "Actualizando…" : saved ? "Guardado en favoritos" : "Guardar en favoritos"}
          <span className="sr-only">: {productName}</span>
        </span>
      </button>
      {errorMessage ? (
        <p role="alert" className="text-xs text-destructive">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
