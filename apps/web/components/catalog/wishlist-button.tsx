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
const listeners = new Set<() => void>();

function emitStoreChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribeStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getStoreSnapshot(): WishlistStoreState {
  return storeState;
}

const serverSnapshot: WishlistStoreState = {
  loaded: false,
  authenticated: false,
  variantIds: [],
};

function getServerSnapshot(): WishlistStoreState {
  return serverSnapshot;
}

async function ensureWishlistLoaded(): Promise<WishlistStoreState> {
  if (storeState.loaded) return storeState;
  if (inflightFetch) return inflightFetch;

  inflightFetch = fetch("/api/wishlist", {
    method: "GET",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  })
    .then(async (response) => {
      if (!response.ok) {
        return { loaded: true, authenticated: false, variantIds: [] } satisfies WishlistStoreState;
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
    .catch(
      () => ({ loaded: true, authenticated: false, variantIds: [] }) satisfies WishlistStoreState,
    )
    .then((next) => {
      storeState = next;
      inflightFetch = null;
      emitStoreChange();
      return next;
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
  className = "",
  testId,
}: {
  readonly variantId: string;
  readonly productName: string;
  readonly variant?: "icon" | "button";
  readonly className?: string;
  readonly testId?: string;
}) {
  const router = useRouter();
  const state = useSyncExternalStore(subscribeStore, getStoreSnapshot, getServerSnapshot);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void ensureWishlistLoaded();
  }, []);

  const saved = state.authenticated && state.variantIds.includes(variantId);

  async function handleClick() {
    if (pending) return;
    setErrorMessage(null);
    setPending(true);
    const nextPath = currentReturnPath();
    try {
      const current = state.loaded ? state : await ensureWishlistLoaded();
      if (!current.authenticated) {
        router.push(`/ingresar?next=${encodeURIComponent(nextPath)}`);
        return;
      }

      const response = await fetch("/api/wishlist", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          variantId,
          mode: saved ? "remove" : "add",
        }),
      });

      if (response.status === 401) {
        storeState = { loaded: true, authenticated: false, variantIds: [] };
        emitStoreChange();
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
    return (
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={pending}
        aria-pressed={saved}
        aria-label={label}
        title={saved ? "En tus favoritos" : "Guardar en favoritos"}
        data-testid={testId ?? `wishlist-toggle-${variantId}`}
        className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-input bg-background/95 text-foreground shadow-xs outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-primary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
          saved ? "border-primary/40 bg-accent text-primary" : ""
        } ${className}`}
      >
        <Heart className={`size-4 ${saved ? "fill-current" : ""}`} aria-hidden="true" />
      </button>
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
        className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
          saved
            ? "border-primary bg-accent text-primary"
            : "border-input bg-secondary/70 text-foreground hover:border-primary hover:bg-accent hover:text-accent-foreground"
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
