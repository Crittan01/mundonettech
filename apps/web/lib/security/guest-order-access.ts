import "server-only";

import type { PostSaleActor } from "@mundonettech/db";
import { GuestOrderAccessError } from "@mundonettech/integrations";
import { cookies } from "next/headers";
import { connection } from "next/server";

import { guestOrderAccessService } from "@/lib/integrations";
import { guestOrderCookie, sessionCookieOptions } from "@/lib/security/session-policy";

const guestOrderSessionMaxAgeSeconds = 30 * 60;

export async function establishGuestOrderSession(
  sessionToken: string,
  expiresAt: Date,
): Promise<void> {
  const store = await cookies();
  const previousToken = store.get(guestOrderCookie)?.value;
  if (previousToken && previousToken !== sessionToken) {
    try {
      await guestOrderAccessService().revokeSession(previousToken);
    } catch {
      // Best-effort revocation of previous guest session before replacing cookie.
    }
  }
  const remainingSeconds = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  const maxAge =
    Number.isFinite(remainingSeconds) && remainingSeconds > 60
      ? Math.min(guestOrderSessionMaxAgeSeconds, remainingSeconds)
      : guestOrderSessionMaxAgeSeconds;
  store.set(guestOrderCookie, sessionToken, {
    ...sessionCookieOptions,
    maxAge,
  });
}

export async function clearGuestOrderSession(): Promise<void> {
  const store = await cookies();
  store.set(guestOrderCookie, "", { ...sessionCookieOptions, maxAge: 0, expires: new Date(0) });
}

export async function getGuestOrderAccess(
  token: string,
): Promise<{ actor: PostSaleActor; orderId: string } | null> {
  await connection();
  const store = await cookies();
  const sessionToken = store.get(guestOrderCookie)?.value;
  if (!sessionToken) return null;
  try {
    const session = await guestOrderAccessService().getSession({ token, sessionToken });
    return {
      actor: { kind: "GUEST", guestSessionId: session.sessionId },
      orderId: session.orderId,
    };
  } catch (error) {
    if (error instanceof GuestOrderAccessError && ["INVALID", "EXPIRED"].includes(error.code)) {
      return null;
    }
    throw error;
  }
}

export async function getGuestOrderTrackingAccess(): Promise<{
  actor: PostSaleActor;
  orderId: string;
  orderNumber: string;
} | null> {
  await connection();
  const store = await cookies();
  const sessionToken = store.get(guestOrderCookie)?.value;
  if (!sessionToken) return null;
  try {
    const session = await guestOrderAccessService().getSessionByToken(sessionToken);
    return {
      actor: { kind: "GUEST", guestSessionId: session.sessionId },
      orderId: session.orderId,
      orderNumber: session.orderNumber,
    };
  } catch (error) {
    if (error instanceof GuestOrderAccessError && ["INVALID", "EXPIRED"].includes(error.code)) {
      return null;
    }
    throw error;
  }
}
