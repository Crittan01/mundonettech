import "server-only";

import { verifyTimeoutToken } from "@mundonettech/core";
import { CartService, type CartSnapshot } from "@mundonettech/db";
import { cookies } from "next/headers";

import { hashCartToken, createCartToken } from "@/lib/cart-token";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { getSessionHmacSecret } from "@/lib/env";
import {
  cartQtyHintCookie,
  cartTokenCookie,
  customerAbsoluteSeconds,
  customerActivityCookie,
  customerIdleSeconds,
  sessionCookieOptions,
} from "@/lib/security/session-policy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const cartLifetimeSeconds = 30 * 24 * 60 * 60;

export async function setCartQuantityHintCookie(itemCount: number): Promise<void> {
  const store = await cookies();
  const safeCount = Number.isSafeInteger(itemCount) && itemCount > 0 ? itemCount : 0;
  if (safeCount === 0) {
    store.set(cartQtyHintCookie, "", {
      httpOnly: false,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });
    return;
  }
  store.set(cartQtyHintCookie, String(safeCount), {
    httpOnly: false,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: cartLifetimeSeconds,
    expires: new Date(Date.now() + cartLifetimeSeconds * 1000),
  });
}

interface OptionalCustomer {
  readonly id: string;
}

async function optionalCustomer(): Promise<OptionalCustomer | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const store = await cookies();
  const activity = store.get(customerActivityCookie)?.value;
  try {
    if (!activity) return null;
    verifyTimeoutToken({
      token: activity,
      expectedKind: "customer",
      expectedSubject: data.user.id,
      secret: getSessionHmacSecret(),
      idleSeconds: customerIdleSeconds,
      maximumAbsoluteSeconds: customerAbsoluteSeconds,
    });
  } catch {
    return null;
  }
  const profile = await getDatabase().customer.findFirst({
    where: { authUserId: data.user.id, deletedAt: null, status: "ACTIVE" },
    select: { id: true },
  });
  return profile;
}

function cartService(): CartService {
  return new CartService(getDatabase());
}

async function tokenFromCookie(): Promise<string | null> {
  const store = await cookies();
  const token = store.get(cartTokenCookie)?.value;
  if (!token) return null;
  try {
    hashCartToken(token);
    return token;
  } catch {
    return null;
  }
}

async function setCartCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(cartTokenCookie, token, {
    ...sessionCookieOptions,
    sameSite: "lax",
    maxAge: cartLifetimeSeconds,
    expires: new Date(Date.now() + cartLifetimeSeconds * 1000),
  });
}

export async function optionalCustomerId(): Promise<string | null> {
  const customer = await optionalCustomer();
  return customer?.id ?? null;
}

export async function readCart(): Promise<CartSnapshot | null> {
  const token = await tokenFromCookie();
  if (!token) return null;
  const hash = hashCartToken(token);
  const service = cartService();
  const cart = await service.getByAccessToken(hash);
  if (!cart) return null;
  const customer = await optionalCustomer();
  if (cart.customerId !== null) {
    return customer && customer.id === cart.customerId ? cart : null;
  }
  if (customer) {
    return service.assignCustomer({ accessTokenHash: hash }, customer.id);
  }
  return cart;
}

export async function cartForMutation(): Promise<{ accessTokenHash: Uint8Array<ArrayBuffer> }> {
  const existing = await readCart();
  if (existing) return { accessTokenHash: hashCartToken((await tokenFromCookie())!) };
  const generated = createCartToken();
  const customer = await optionalCustomer();
  await cartService().createStorefrontCart({
    accessTokenHash: generated.hash,
    expiresAt: new Date(Date.now() + cartLifetimeSeconds * 1000),
    ...(customer ? { customerId: customer.id } : {}),
  });
  await setCartCookie(generated.token);
  return { accessTokenHash: generated.hash };
}

export async function existingCartReference(): Promise<{
  accessTokenHash: Uint8Array<ArrayBuffer>;
} | null> {
  const token = await tokenFromCookie();
  if (!token) return null;
  const accessTokenHash = hashCartToken(token);
  const db = getDatabase();
  const [record, now] = await Promise.all([
    db.cart.findUnique({
      where: { accessTokenHash },
      select: { customerId: true, status: true, expiresAt: true },
    }),
    getDatabaseClock(db),
  ]);
  if (!record || record.status !== "ACTIVE" || record.expiresAt <= now) return null;
  const customer = await optionalCustomer();
  if (record.customerId !== null) {
    return customer && customer.id === record.customerId ? { accessTokenHash } : null;
  }
  if (customer) {
    await cartService().assignCustomer({ accessTokenHash }, customer.id);
  }
  return { accessTokenHash };
}

export async function claimAssistedCart(token: string): Promise<CartSnapshot> {
  const generated = createCartToken();
  const customer = await optionalCustomer();
  const snapshot = await cartService().claimAssistedCart({
    assistedTokenHash: hashCartToken(token),
    accessTokenHash: generated.hash,
    expiresAt: new Date(Date.now() + cartLifetimeSeconds * 1000),
    customerId: customer?.id ?? null,
  });
  await setCartCookie(generated.token);
  const count = snapshot.items.reduce((sum, item) => sum + item.quantity, 0);
  await setCartQuantityHintCookie(count);
  return snapshot;
}

export async function checkoutCartReference(): Promise<{
  accessTokenHash: Uint8Array<ArrayBuffer>;
} | null> {
  const token = await tokenFromCookie();
  if (!token) return null;
  const accessTokenHash = hashCartToken(token);
  const record = await getDatabase().cart.findUnique({
    where: { accessTokenHash },
    select: { customerId: true, status: true },
  });
  if (!record || !["ACTIVE", "CONVERTED"].includes(record.status)) return null;
  const customer = await optionalCustomer();
  if (record.customerId !== null) {
    return customer && customer.id === record.customerId ? { accessTokenHash } : null;
  }
  if (customer && record.status === "ACTIVE") {
    await cartService().assignCustomer({ accessTokenHash }, customer.id);
  }
  return { accessTokenHash };
}

export async function transferGuestCartToCustomer(customerId: string): Promise<void> {
  const token = await tokenFromCookie();
  if (!token) return;
  const accessTokenHash = hashCartToken(token);
  const record = await getDatabase().cart.findUnique({
    where: { accessTokenHash },
    select: { customerId: true, status: true, kind: true },
  });
  if (
    !record ||
    record.status !== "ACTIVE" ||
    record.kind === "B2B" ||
    record.customerId !== null
  ) {
    return;
  }
  await cartService()
    .assignCustomer({ accessTokenHash }, customerId)
    .catch(() => undefined);
}

export async function readCartItemCountReadOnly(): Promise<{
  readonly itemCount: number;
  readonly hasStaleHint: boolean;
}> {
  const store = await cookies();
  const hasHint = Boolean(store.get(cartQtyHintCookie)?.value);
  const token = await tokenFromCookie();
  if (!token) {
    return { itemCount: 0, hasStaleHint: hasHint };
  }
  const accessTokenHash = hashCartToken(token);
  const record = await getDatabase().cart.findUnique({
    where: { accessTokenHash },
    select: {
      customerId: true,
      status: true,
      expiresAt: true,
      items: { select: { quantity: true } },
    },
  });
  if (!record || record.status !== "ACTIVE" || record.expiresAt <= new Date()) {
    return { itemCount: 0, hasStaleHint: hasHint };
  }
  if (record.customerId !== null) {
    const customer = await optionalCustomer();
    if (!customer || customer.id !== record.customerId) {
      return { itemCount: 0, hasStaleHint: hasHint };
    }
  }
  const itemCount = record.items.reduce((sum, item) => sum + item.quantity, 0);
  const rawHint = store.get(cartQtyHintCookie)?.value ?? "";
  const hintMatches = rawHint === (itemCount > 0 ? String(itemCount) : "");
  return { itemCount, hasStaleHint: hasHint ? !hintMatches : itemCount > 0 };
}

export async function clearCartAccessToken(): Promise<void> {
  const store = await cookies();
  store.set(cartTokenCookie, "", {
    ...sessionCookieOptions,
    sameSite: "lax",
    maxAge: 0,
    expires: new Date(0),
  });
  await setCartQuantityHintCookie(0);
}
