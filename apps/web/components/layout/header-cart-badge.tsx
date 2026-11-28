"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { readRawCookieValue } from "@/lib/cookie-consent";

const CART_QTY_HINT_COOKIE = "mnt_cart_qty";
export const CART_UPDATED_EVENT = "store:cart-updated";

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
  if (!raw || !/^[0-9]{1,6}$/.test(raw)) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

export function HeaderCartBadge() {
  const hintCount = useSyncExternalStore(subscribeCartHint, readHintCount, () => 0);
  const [serverCount, setServerCount] = useState<number | null>(null);

  const syncFromServer = useCallback(() => {
    void fetch("/api/cart/summary", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { itemCount?: unknown };
        if (typeof data.itemCount === "number" && Number.isSafeInteger(data.itemCount)) {
          setServerCount(Math.max(0, data.itemCount));
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (hintCount > 0) {
      syncFromServer();
    }
    const handleUpdate = () => {
      syncFromServer();
    };
    window.addEventListener("store:cart-add", handleUpdate);
    window.addEventListener(CART_UPDATED_EVENT, handleUpdate);
    return () => {
      window.removeEventListener("store:cart-add", handleUpdate);
      window.removeEventListener(CART_UPDATED_EVENT, handleUpdate);
    };
  }, [hintCount, syncFromServer]);

  const count = serverCount ?? hintCount;
  if (count <= 0) return null;

  return (
    <span
      aria-label={`${count} ${count === 1 ? "producto en el carrito" : "productos en el carrito"}`}
      className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand-cyan px-1.5 py-0.5 font-mono text-[11px] leading-none font-bold text-brand-cyan-foreground tabular-nums"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
