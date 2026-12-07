"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { readRawCookieValue } from "@/lib/cookie-consent";

const CART_QTY_HINT_COOKIE = "mnt_cart_qty";
const CART_UPDATED_EVENT = "store:cart-updated";

export function dispatchCartUpdated(itemCount?: number): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ readonly itemCount?: number }>(CART_UPDATED_EVENT, {
      detail: typeof itemCount === "number" ? { itemCount } : {},
    }),
  );
}

function subscribeCartHint(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("store:cart-add", listener);
  window.addEventListener(CART_UPDATED_EVENT, listener);
  return () => {
    window.removeEventListener("store:cart-add", listener);
    window.removeEventListener(CART_UPDATED_EVENT, listener);
  };
}

function readHintCount(): number {
  if (typeof document === "undefined") return 0;
  const raw = readRawCookieValue(document.cookie, CART_QTY_HINT_COOKIE);
  if (!raw || !/^[0-9]{1,7}$/.test(raw)) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

export function HeaderCartBadge() {
  const hintCount = useSyncExternalStore(subscribeCartHint, readHintCount, () => 0);
  const [serverCount, setServerCount] = useState<number | null>(null);
  const activeControllerRef = useRef<AbortController | null>(null);

  const syncFromServer = useCallback(() => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    void fetch("/api/cart/summary", {
      method: "GET",
      credentials: "same-origin",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok || controller.signal.aborted) return;
        const data = (await response.json()) as { itemCount?: unknown };
        if (
          !controller.signal.aborted &&
          typeof data.itemCount === "number" &&
          Number.isSafeInteger(data.itemCount)
        ) {
          setServerCount(Math.max(0, data.itemCount));
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (readHintCount() > 0) {
      syncFromServer();
    }
    const handleAdd = () => {
      syncFromServer();
    };
    const handleUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ itemCount?: unknown }>).detail;
      if (typeof detail?.itemCount === "number" && Number.isSafeInteger(detail.itemCount)) {
        activeControllerRef.current?.abort();
        setServerCount(Math.max(0, detail.itemCount));
        return;
      }
      syncFromServer();
    };
    window.addEventListener("store:cart-add", handleAdd);
    window.addEventListener(CART_UPDATED_EVENT, handleUpdated);
    return () => {
      activeControllerRef.current?.abort();
      window.removeEventListener("store:cart-add", handleAdd);
      window.removeEventListener(CART_UPDATED_EVENT, handleUpdated);
    };
  }, [syncFromServer]);

  const count = serverCount ?? hintCount;
  if (count <= 0) return null;

  return (
    <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand-cyan px-1.5 py-0.5 font-mono text-[11px] leading-none font-bold text-brand-cyan-foreground tabular-nums">
      <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
      <span className="sr-only">
        {`${count} ${count === 1 ? "producto en el carrito" : "productos en el carrito"}`}
      </span>
    </span>
  );
}
