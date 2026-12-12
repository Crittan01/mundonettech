import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { helpArticles } from "../../config/help-center.config";
import { parseStorefrontConfig } from "../../packages/cms/src/storefront-config";
import { calculateColombianNitVerificationDigit } from "../../packages/core/src/index";
import * as dbModule from "../../packages/db/dist/index.js";
import * as actionState from "../../apps/web/lib/action-state";
import * as adminPresenters from "../../apps/web/lib/admin-presenters";
import {
  normalizePhoneE164,
  optionalTrimmedText,
  phoneInputPattern,
} from "../../apps/web/lib/form-validation";
import robots from "../../apps/web/app/robots";
import { resolveAdminStatusTone } from "../../apps/web/components/admin/ui/admin-status-badge";
import { loadActionModule } from "./a2-action-loader";

type ServerAction = (
  previous: actionState.ActionState,
  formData: FormData,
) => Promise<actionState.ActionState>;

interface FakeResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly cookies: {
    getAll(): Array<{ name: string; value: string }>;
    set(nameOrCookie: string | { name: string; value: string }, value?: string): void;
  };
  readonly rewrittenTo?: string | undefined;
}

function loadProxyForTest(authenticatedUserId: string | null = null) {
  const filename = path.join(process.cwd(), "apps/web/proxy.ts");
  const transpiled = ts.transpileModule(readFileSync(filename, "utf8"), {
    fileName: filename,
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const makeResponse = (
    status = 200,
    rewrittenTo?: string,
    initHeaders?: HeadersInit,
  ): FakeResponse => {
    const cookieList: Array<{ name: string; value: string }> = [];
    return {
      status,
      headers: new Headers(initHeaders),
      rewrittenTo,
      cookies: {
        getAll: () => cookieList,
        set: (nameOrCookie, value) => {
          if (typeof nameOrCookie === "string") {
            cookieList.push({ name: nameOrCookie, value: value ?? "" });
          } else {
            cookieList.push(nameOrCookie);
          }
        },
      },
    };
  };

  class FakeNextResponse {
    status: number;
    headers: Headers;
    cookies: FakeResponse["cookies"];
    rewrittenTo?: string;
    constructor(_body: unknown, init?: { status?: number; headers?: HeadersInit }) {
      const inner = makeResponse(init?.status ?? 200, undefined, init?.headers);
      this.status = inner.status;
      this.headers = inner.headers;
      this.cookies = inner.cookies;
    }
    static next() {
      return makeResponse(200);
    }
    static rewrite(url: URL, init?: { status?: number }) {
      return makeResponse(init?.status ?? 200, url.pathname);
    }
    static redirect(url: URL) {
      return makeResponse(307, undefined, { location: url.toString() });
    }
  }

  const mocks: Record<string, unknown> = {
    "@mundonettech/config/help": { helpArticles: [{ slug: "comprar-y-pagar" }] },
    "@mundonettech/legal-co": {
      requiredLegalSlugs: ["terminos-y-condiciones", "privacidad", "cookies"],
    },
    "@mundonettech/core": {
      isReservedRedirectSource: () => true,
      refreshTimeoutToken: (input: { token: string }) => ({ token: input.token, refreshed: false }),
    },
    "@supabase/ssr": {
      createServerClient: () => ({
        auth: {
          getUser: async () => ({
            data: { user: authenticatedUserId ? { id: authenticatedUserId } : null },
          }),
        },
      }),
    },
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/env": {
      getPublicMediaOrigin: () => null,
      getSessionHmacSecret: () => Buffer.alloc(32, 3),
      getSupabasePublicConfig: () => ({ url: "http://127.0.0.1:54421", key: "anon" }),
    },
    "@/lib/redirects": { resolveCachedUrlRedirect: async () => null },
    "@/lib/security/origin": {
      hasCanonicalSameOrigin: (req: { headers: Headers }) =>
        req.headers.get("origin") === "https://mundonettech.co",
    },
    "@/lib/security/session-policy": {
      adminAbsoluteSeconds: 43200,
      adminActivityCookie: "admin_activity",
      adminIdleSeconds: 1800,
      customerAbsoluteSeconds: 2592000,
      customerActivityCookie: "customer_activity",
      customerIdleSeconds: 2592000,
      guestOrderCookie: "guest_order",
      liveEditCookie: "live_edit",
      liveEditHintCookie: "live_edit_hint",
      liveEditHintCookieOptions: {},
      sessionCookieOptions: {},
    },
  };

  const mod = { exports: {} as { proxy?: (req: unknown) => Promise<FakeResponse> } };
  const fn = new Function("require", "module", "exports", transpiled) as (
    req: (id: string) => unknown,
    m: typeof mod,
    e: typeof mod.exports,
  ) => void;
  fn(
    (id) => {
      if (id in mocks) return mocks[id];
      throw new Error(`Unexpected module require in proxy test: ${id}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports.proxy!;
}

function fakeRequest(
  rawUrl: string,
  options: {
    readonly method?: string;
    readonly headers?: Record<string, string>;
    readonly cookies?: Record<string, string>;
  } = {},
) {
  const url = new URL(rawUrl);
  const cookieMap = new Map(Object.entries(options.cookies ?? {}));
  return {
    method: options.method ?? "GET",
    url: url.toString(),
    headers: new Headers(options.headers),
    nextUrl: Object.assign(new URL(url.toString()), {
      clone: () => new URL(url.toString()),
    }),
    cookies: {
      has: (name: string) => cookieMap.has(name),
      get: (name: string) => {
        const value = cookieMap.get(name);
        return value !== undefined ? { name, value } : undefined;
      },
      getAll: () => [...cookieMap.entries()].map(([name, value]) => ({ name, value })),
    },
  };
}

describe("Corte 4 — proxy.ts 404 rewrites, CSP & Referrer-Policy", () => {
  it("MNT-SEC-009 blocks unnonced inline-script injection on dynamic sensitive routes", async () => {
    const proxy = loadProxyForTest();
    for (const path of ["/admin/login", "/ingresar", "/checkout"]) {
      const response = await proxy(fakeRequest(`https://mundonettech.co${path}`));
      const csp = response.headers.get("content-security-policy") ?? "";
      const script = csp
        .split(";")
        .map((directive) => directive.trim())
        .find((directive) => directive.startsWith("script-src "));
      expect(script, path).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
      expect(script, path).not.toContain("'unsafe-inline'");
    }
  });

  it("MNT-SEC-009 rotates nonces and keeps the PPR exception explicit", async () => {
    const proxy = loadProxyForTest();
    const cspFor = async (path: string) =>
      (await proxy(fakeRequest(`https://mundonettech.co${path}`))).headers.get(
        "content-security-policy",
      ) ?? "";
    const first = cspFor("/admin/login");
    const second = cspFor("/admin/login");
    const nonce = (csp: string) => /'nonce-([A-Za-z0-9+/=]+)'/.exec(csp)?.[1];
    expect(nonce(await first)).toBeTruthy();
    expect(nonce(await second)).not.toBe(nonce(await first));

    const publicPpr = await cspFor("/productos");
    expect(publicPpr).toContain("script-src 'self' 'unsafe-inline'");
    expect(publicPpr).not.toContain("'nonce-");
    expect(publicPpr).not.toContain("'strict-dynamic'");
  });

  it("returns real HTTP 404 with no-store/noindex/no-referrer for malformed /propuesta/* tokens", async () => {
    const proxy = loadProxyForTest();
    const res = await proxy(fakeRequest("https://mundonettech.co/propuesta/bad-token"));
    expect(res.status).toBe(404);
    expect(res.rewrittenTo).toBe("/_not-found");
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("returns real HTTP 404 with no-store/noindex for unknown /legal/* slugs", async () => {
    const proxy = loadProxyForTest();
    const res = await proxy(fakeRequest("https://mundonettech.co/legal/slug-inexistente"));
    expect(res.status).toBe(404);
    expect(res.rewrittenTo).toBe("/_not-found");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");
  });

  it("preserves no-store/noindex on /_not-found re-entry and no-referrer on 403 CSRF capability POST", async () => {
    const proxy = loadProxyForTest();
    const reEntry = await proxy(
      fakeRequest("https://mundonettech.co/_not-found", {
        headers: { "x-mnt-no-referrer": "1" },
      }),
    );
    expect(reEntry.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(reEntry.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");
    expect(reEntry.headers.get("referrer-policy")).toBe("no-referrer");

    const csrf403 = await proxy(
      fakeRequest("https://mundonettech.co/propuesta/" + "A".repeat(43), {
        method: "POST",
        headers: { origin: "https://evil.example", "next-action": "abc" },
      }),
    );
    expect(csrf403.status).toBe(403);
    expect(csrf403.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("preserves strict default-src 'none' CSP on /email/baja/* and /referido/*", async () => {
    const proxy = loadProxyForTest();
    const unsub = await proxy(fakeRequest("https://mundonettech.co/email/baja/tok"));
    expect(unsub.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(unsub.headers.get("content-security-policy")).not.toContain("script-src");

    const ref = await proxy(fakeRequest("https://mundonettech.co/referido/CODE1234"));
    expect(ref.headers.get("content-security-policy")).toContain("default-src 'none'");
  });

  it("applies no-referrer on auth/invitation/referral query paths and noindex,follow on filtered /ayuda", async () => {
    const proxy = loadProxyForTest();
    for (const url of [
      "https://mundonettech.co/admin/invitacion",
      "https://mundonettech.co/admin/login?next=%2Fadmin%2Fcrm",
      "https://mundonettech.co/verificar-correo",
      "https://mundonettech.co/recuperar",
    ]) {
      const res = await proxy(fakeRequest(url));
      expect(res.headers.get("referrer-policy"), url).toBe("no-referrer");
    }

    const filteredHelp = await proxy(fakeRequest("https://mundonettech.co/ayuda?q=garantia"));
    expect(filteredHelp.headers.get("x-robots-tag")).toBe("noindex, follow");
  });

  it("rewrites malformed non-UUID protected detail paths to 404 after authentication while allowing /nuevo", async () => {
    const proxy = loadProxyForTest("11111111-1111-4111-8111-111111111111");
    const authCookies = {
      "sb-127-auth-token": "session",
      customer_activity: "cust-tok",
      admin_activity: "admin-tok",
    };

    for (const p of [
      "/mi-cuenta/pedidos/not-a-uuid",
      "/admin/crm/not-a-uuid",
      "/admin/b2b/not-a-uuid",
      "/admin/mayorista/not-a-uuid",
    ]) {
      const res = await proxy(fakeRequest(`https://mundonettech.co${p}`, { cookies: authCookies }));
      expect(res.status, p).toBe(404);
      expect(res.rewrittenTo, p).toBe("/_not-found");
    }

    const nuevo = await proxy(
      fakeRequest("https://mundonettech.co/admin/mayorista/nuevo", { cookies: authCookies }),
    );
    expect(nuevo.status).toBe(200);
  });
});

describe("Corte 4 — B2B public actions, NIT Modulo 11, honeypot & replay", () => {
  const validToken = "A".repeat(43);
  const proposalId = randomUUID();
  const submissionId = randomUUID();
  const cartId = randomUUID();

  function makeB2bModule() {
    const callOrder: string[] = [];
    const consumeOperationRateLimit = vi.fn(async () => {
      callOrder.push("rateLimit");
    });
    const verifyTurnstileToken = vi.fn(async () => {
      callOrder.push("turnstile");
    });
    const captureOpportunity = vi.fn(async () => ({
      opportunityId: randomUUID(),
      replayed: false,
    }));
    const getPublicProposal = vi.fn();
    const checkout = vi.fn();
    const actions = loadActionModule<Record<string, ServerAction>>("b2b-public", {
      "@mundonettech/config/store": { storeConfig: { modules: { wholesale: true } } },
      "@mundonettech/core": { calculateColombianNitVerificationDigit },
      "@mundonettech/db": { ...dbModule, consumeOperationRateLimit },
      "next/cache": { revalidatePath: vi.fn(), updateTag: vi.fn() },
      "next/navigation": {
        redirect: (url: string) => {
          throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${url}`, url });
        },
      },
      "@/lib/action-state": actionState,
      "@/lib/b2b": {
        b2bService: () => ({ captureOpportunity, getPublicProposal }),
        hashProposalToken: (value: string) => value,
        receiptTokenForProposal: () => "R".repeat(43),
        sha256: (value: string) => createHash("sha256").update(value).digest(),
      },
      "@/lib/checkout": { orderService: () => ({ checkout }) },
      "@/lib/checkout-errors": { checkoutMutationMessage: () => "Error checkout" },
      "@/lib/db": { getDatabase: () => ({}) },
      "@/lib/form-validation": { normalizePhoneE164, optionalTrimmedText, phoneInputPattern },
      "@/lib/legal": {
        getConfiguredLegalDocument: async (slug: string) => ({ slug, version: "1.1.0" }),
      },
      "@/lib/security/request-context": {
        getRequestSecurityContext: async () => ({
          ipHash: new Uint8Array(32).fill(1),
          userAgentHash: new Uint8Array(32).fill(2),
        }),
      },
      "@/lib/security/turnstile": { verifyTurnstileToken },
    });
    return {
      actions,
      callOrder,
      consumeOperationRateLimit,
      verifyTurnstileToken,
      captureOpportunity,
      getPublicProposal,
      checkout,
    };
  }

  it("MNT-SEC-004: consumes rate limit on B2B honeypot submissions without invoking Turnstile or capture", async () => {
    const ctx = makeB2bModule();
    const form = new FormData();
    form.set("website", "https://spam.example");
    const res = await ctx.actions.captureB2bOpportunityAction!(
      actionState.initialActionState,
      form,
    );
    expect(res.status).toBe("success");
    expect(ctx.consumeOperationRateLimit).toHaveBeenCalledTimes(1);
    expect(ctx.consumeOperationRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "b2b.opportunity.capture" }),
    );
    expect(ctx.verifyTurnstileToken).not.toHaveBeenCalled();
    expect(ctx.captureOpportunity).not.toHaveBeenCalled();

    ctx.consumeOperationRateLimit.mockRejectedValueOnce(
      new dbModule.OperationRateLimitError(63, 0),
    );
    const limited = await ctx.actions.captureB2bOpportunityAction!(
      actionState.initialActionState,
      form,
    );
    expect(limited.status).toBe("error");
    expect(ctx.verifyTurnstileToken).not.toHaveBeenCalled();
    expect(ctx.captureOpportunity).not.toHaveBeenCalled();
  });

  it("rejects invalid DIAN Modulo 11 NIT check digit and enforces rate limit before Turnstile", async () => {
    const ctx = makeB2bModule();
    const form = new FormData();
    form.set("submissionId", submissionId);
    form.set("legalName", "Tecnología Ejemplo SAS");
    form.set("commercialName", "");
    form.set("taxId", "900123456-0"); // expected DV is 8
    form.set("givenName", "Ana");
    form.set("familyName", "López");
    form.set("email", "ana@ejemplo.co");
    form.set("phoneE164", "3001234567");
    form.set("requirements", "Diez estaciones de trabajo para ingeniería.");
    form.set("dataProcessingAccepted", "true");
    form.set("turnstileToken", "tok");
    form.set("website", "");

    const bad = await ctx.actions.captureB2bOpportunityAction!(
      actionState.initialActionState,
      form,
    );
    expect(bad.status).toBe("error");
    expect(bad.fieldErrors?.taxId).toBeDefined();

    form.set("taxId", "900.123.456-8");
    const ok = await ctx.actions.captureB2bOpportunityAction!(actionState.initialActionState, form);
    expect(ok.status).toBe("success");
    expect(ctx.callOrder).toEqual(["rateLimit", "turnstile"]);
  });

  it("replays CONVERTED proposal with matching submissionId and collapses newlines in deliveryNotes", async () => {
    const ctx = makeB2bModule();
    ctx.getPublicProposal.mockResolvedValue({
      id: proposalId,
      opportunityId: randomUUID(),
      version: 1,
      status: "CONVERTED",
      available: false,
      cartId,
      contact: {
        email: "compras@ejemplo.co",
        givenName: "Ana",
        familyName: "López",
        phoneE164: "+573001234567",
        documentNumber: "900123456-8",
      },
    });
    ctx.checkout.mockResolvedValueOnce({ replayed: true });

    const form = new FormData();
    form.set("submissionId", submissionId);
    form.set("proposalId", proposalId);
    form.set("token", validToken);
    form.set("reviewFingerprint", "a".repeat(64));
    form.set("recipientName", "Recepción Norte");
    form.set("signerName", "Ana López");
    form.set("signerDocumentType", "13");
    form.set("signerDocumentNumber", "1020304050");
    form.set("buyerDocumentType", "31");
    form.set("buyerTaxRegime", "NO_RESPONSABLE_IVA");
    form.set("departmentCode", "11");
    form.set("municipalityCode", "11001");
    form.set("addressLine1", "Carrera 15 # 90-20");
    form.set("addressLine2", "");
    form.set("neighborhood", "Chicó");
    form.set("postalCode", "110221");
    form.set("deliveryNotes", "Entregar en portería\nTorre B\tPiso 4");
    form.set("termsAccepted", "true");
    form.set("dataProcessingAccepted", "true");
    form.set("signatureAccepted", "true");

    await expect(
      ctx.actions.acceptB2bProposalAction!(actionState.initialActionState, form),
    ).rejects.toMatchObject({ url: `/recibo/${"R".repeat(43)}?confirmado=1&repetido=1` });

    expect(ctx.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        fulfillment: expect.objectContaining({
          deliveryNotes: "Entregar en portería Torre B Piso 4",
        }),
      }),
    );

    ctx.checkout.mockRejectedValueOnce(
      new dbModule.CheckoutConflictError("Cart already converted"),
    );
    const conflict = await ctx.actions.acceptB2bProposalAction!(
      actionState.initialActionState,
      form,
    );
    expect(conflict.status).toBe("error");
    expect(conflict.message).toContain("ya fue aceptada y convertida en pedido");
  });
});

describe("Corte 4 — StoreSettings NIT, admin-postsale closedForm & error copy, SEO & badges", () => {
  it("validates DIAN Modulo 11 check digit in legalIdentity.taxId", () => {
    expect(() => parseStorefrontConfig({ legalIdentity: { taxId: "800197268-9" } })).toThrow();
    expect(
      parseStorefrontConfig({ legalIdentity: { taxId: "800197268-4" } }).legalIdentity?.taxId,
    ).toBe("800197268-4");
    expect(
      parseStorefrontConfig({ legalIdentity: { taxId: "1.012.345.678-9" } }).legalIdentity?.taxId,
    ).toBe("1.012.345.678-9");
  });

  it("blocks __proto__ field injection and differentiates CANCEL vs APPROVE RefundConflictError in admin-postsale", async () => {
    const transitionReturn = vi.fn();
    const actions = loadActionModule<Record<string, ServerAction>>("admin-postsale", {
      "@mundonettech/db": {
        ...dbModule,
        PostSaleAdminService: class {
          transitionReturn = transitionReturn;
        },
      },
      "next/cache": { revalidatePath: vi.fn(), updateTag: vi.fn() },
      "@/lib/action-state": actionState,
      "@/lib/admin-presenters": adminPresenters,
      "@/lib/db": { getDatabase: () => ({}) },
      "@/lib/security/admin-auth": {
        AdminAuthorizationError: class extends Error {},
        getAdminSession: async () => ({ profile: { id: randomUUID() } }),
      },
      "@/lib/security/request-context": {
        getRequestSecurityContext: async () => ({
          ipHash: new Uint8Array(32).fill(1),
          userAgentHash: new Uint8Array(32).fill(2),
        }),
      },
    });

    const protoForm = new FormData();
    protoForm.set("returnRequestId", randomUUID());
    protoForm.set("transition", "APPROVE");
    protoForm.set("expectedVersion", "0");
    protoForm.set("note", "ok");
    protoForm.set("__proto__", "polluted");
    const protoRes = await actions.transitionReturnAction!(
      actionState.initialActionState,
      protoForm,
    );
    expect(protoRes.status).toBe("error");
    expect(transitionReturn).not.toHaveBeenCalled();

    transitionReturn.mockRejectedValueOnce(new dbModule.RefundConflictError("in progress"));
    const cancelForm = new FormData();
    cancelForm.set("returnRequestId", randomUUID());
    cancelForm.set("transition", "CANCEL");
    cancelForm.set("expectedVersion", "1");
    cancelForm.set("note", "Motivo de cancelación");
    const cancelRes = await actions.transitionReturnAction!(
      actionState.initialActionState,
      cancelForm,
    );
    expect(cancelRes.status).toBe("error");
    expect(cancelRes.message).toContain("reembolso vinculado ya está en proceso o completado");
  });

  it("maps WON/SENT/PROPOSAL_SENT/QUALIFYING/NEW badge tones, updates robots.ts and fixes help legal link", () => {
    expect(resolveAdminStatusTone("WON")).toBe("success");
    expect(resolveAdminStatusTone("SENT")).toBe("info");
    expect(resolveAdminStatusTone("PROPOSAL_SENT")).toBe("info");
    expect(resolveAdminStatusTone("QUALIFYING")).toBe("info");
    expect(resolveAdminStatusTone("NEW")).toBe("info");

    const rules = robots().rules;
    const disallow = Array.isArray(rules) ? rules[0]?.disallow : rules.disallow;
    expect(disallow).toContain("/ingresar");
    expect(disallow).toContain("/registro");
    expect(disallow).toContain("/recuperar");
    expect(disallow).toContain("/verificar-correo");
    expect(disallow).toContain("/rastrear");

    const b2bHelp = helpArticles.find((article) => article.slug === "compras-para-empresas");
    const links = b2bHelp?.sections.flatMap((section) => section.links ?? []) ?? [];
    expect(links).toContainEqual({
      label: "Tratamiento de datos",
      href: "/legal/tratamiento-datos-personales",
    });
  });
});
