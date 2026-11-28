import { readCart } from "@/lib/cart";

const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...headers, Allow: "GET" } },
  );
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
}

export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

export async function GET() {
  try {
    const cart = await readCart();
    const itemCount = cart ? cart.items.reduce((sum, item) => sum + item.quantity, 0) : 0;
    return Response.json({ itemCount }, { status: 200, headers });
  } catch {
    return Response.json({ itemCount: 0 }, { status: 200, headers });
  }
}
