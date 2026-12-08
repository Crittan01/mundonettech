import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  createElement,
  type ChangeEvent,
  type ClipboardEvent,
  type ComponentProps,
  type DragEvent,
  type InputEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mfaHarness = vi.hoisted(() => ({
  inputs: [] as ComponentProps<"input">[],
  renderModal: false,
  routerRefresh: vi.fn(),
  effects: [] as Array<() => void | (() => void)>,
  stateUpdates: [] as unknown[],
  actionCallbacks: [] as Array<(prev: unknown, formData: FormData) => Promise<unknown>>,
  stepUpAdminAction: vi.fn(),
  captureLifecycle: false,
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
      if (mfaHarness.captureLifecycle) {
        mfaHarness.effects.push(effect);
        return;
      }
      return actual.useEffect(effect, deps);
    },
    useState: <T>(initialState: T | (() => T)) => {
      const [value, setValue] = actual.useState(initialState);
      const wrappedSetValue = ((next: T | ((prev: T) => T)) => {
        if (mfaHarness.captureLifecycle) {
          mfaHarness.stateUpdates.push(next);
          return;
        }
        return setValue(next);
      }) as typeof setValue;
      return [mfaHarness.renderModal && initialState === false ? true : value, wrappedSetValue] as [
        T,
        typeof setValue,
      ];
    },
    useActionState: <State, Payload>(
      action: (prev: Awaited<State>, payload: Payload) => Promise<State> | State,
      initialState: Awaited<State>,
    ): [Awaited<State>, (payload: Payload) => void, boolean] => {
      if (mfaHarness.captureLifecycle) {
        mfaHarness.actionCallbacks.push(
          action as unknown as (prev: unknown, formData: FormData) => Promise<unknown>,
        );
      }
      return actual.useActionState(action, initialState);
    },
  };
});
vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom")>();
  return { ...actual, createPortal: (children: ReactNode) => children };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mfaHarness.routerRefresh, replace: vi.fn() }),
}));
vi.mock("../../apps/web/node_modules/next/navigation.js", () => ({
  useRouter: () => ({ refresh: mfaHarness.routerRefresh, replace: vi.fn() }),
}));
vi.mock("@/components/admin/ui/admin-status-badge", () => ({
  AdminStatusBadge: () => null,
}));
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/components/auth/turnstile-field", () => ({ TurnstileField: () => null }));
vi.mock(
  "@/components/forms/access-utils",
  async () => import("../../apps/web/components/forms/access-utils"),
);
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock("@/components/ui/button", () => ({ Button: () => null }));
vi.mock("@/components/ui/input", () => ({
  Input: (props: ComponentProps<"input">) => {
    mfaHarness.inputs.push(props);
    return null;
  },
}));
vi.mock("@/components/ui/label", () => ({ Label: () => null }));
vi.mock("@/lib/action-state", () => ({ initialActionState: { status: "idle", message: "" } }));
vi.mock("@/lib/actions/admin-catalog", () => ({ adjustCatalogVariantStockAction: vi.fn() }));
vi.mock("@/lib/actions/admin-auth", () => ({
  loginAdminAction: vi.fn(),
  recoverAdminFactorAction: vi.fn(),
  startAdminEnrollmentAction: vi.fn(),
  stepUpAdminAction: mfaHarness.stepUpAdminAction,
  verifyAdminMfaAction: vi.fn(),
}));
vi.mock("@/lib/security/mfa-state", async () => import("../../apps/web/lib/security/mfa-state"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));

import * as core from "../../packages/core/dist/index.js";
import * as media from "../../packages/media/dist/index.js";
import {
  resolveAdminStatusTone,
  resolveProductStorefrontVisibility,
  sortAdminTableRows,
  type AdminDataTableRow,
} from "../../apps/web/components/admin/ui";
import {
  ADMIN_MFA_REAUTH_EVENT,
  requestAdminMfaReauth,
} from "../../apps/web/lib/admin-mfa-reauth-event";
import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  formString,
  type ActionState,
} from "../../apps/web/lib/action-state";
import { AdminMfaForm } from "../../apps/web/components/admin/admin-auth-forms";
import { AdminMfaReauth } from "../../apps/web/components/admin/ui/admin-mfa-reauth";
import { loadActionModule } from "./a2-action-loader";

const root = path.resolve(process.cwd());

function fakeMfaInput(value = ""): HTMLInputElement {
  return {
    value,
    selectionStart: value.length,
    selectionEnd: value.length,
  } as unknown as HTMLInputElement;
}

function expectTotpContract(input: ComponentProps<"input">): void {
  expect(input.type).toBe("text");
  expect(input.inputMode).toBe("numeric");
  expect(input.autoComplete).toBe("one-time-code");
  expect(input.pattern).toBe("[0-9]{6}");
  expect(input.maxLength).toBe(6);
  expect(input.required).toBe(true);

  const validKey = {
    key: "7",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent<HTMLInputElement>;
  input.onKeyDown?.(validKey);
  expect(validKey.preventDefault).not.toHaveBeenCalled();
  for (const key of ["a", "１"]) {
    const event = {
      key,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent<HTMLInputElement>;
    input.onKeyDown?.(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  }

  const validBeforeInput = {
    nativeEvent: { data: "123456" },
    preventDefault: vi.fn(),
  } as unknown as InputEvent<HTMLInputElement>;
  input.onBeforeInput?.(validBeforeInput);
  expect(validBeforeInput.preventDefault).not.toHaveBeenCalled();
  const deletion = {
    nativeEvent: { data: null },
    preventDefault: vi.fn(),
  } as unknown as InputEvent<HTMLInputElement>;
  input.onBeforeInput?.(deletion);
  expect(deletion.preventDefault).not.toHaveBeenCalled();
  for (const data of ["12a", "１２３４５６"]) {
    const event = {
      nativeEvent: { data },
      preventDefault: vi.fn(),
    } as unknown as InputEvent<HTMLInputElement>;
    input.onBeforeInput?.(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  }

  const changed = fakeMfaInput("12a 34-56789");
  input.onChange?.({
    target: changed,
    currentTarget: changed,
  } as unknown as ChangeEvent<HTMLInputElement>);
  expect(changed.value).toBe("123456");
  const invalidChange = fakeMfaInput("１２３abc");
  input.onChange?.({
    target: invalidChange,
    currentTarget: invalidChange,
  } as unknown as ChangeEvent<HTMLInputElement>);
  expect(invalidChange.value).toBe("");
  const selectedInvalidPaste = {
    value: "123456",
    selectionStart: 0,
    selectionEnd: 6,
  } as unknown as HTMLInputElement;
  const invalidPasteEvent = {
    currentTarget: selectedInvalidPaste,
    clipboardData: { getData: () => "abc" },
    preventDefault: vi.fn(),
  } as unknown as ClipboardEvent<HTMLInputElement>;
  input.onPaste?.(invalidPasteEvent);
  expect(invalidPasteEvent.preventDefault).toHaveBeenCalledTimes(1);
  expect(selectedInvalidPaste.value).toBe("123456");

  const pastedInput = fakeMfaInput();
  const pasted = {
    currentTarget: pastedInput,
    clipboardData: { getData: () => "12 34-56" },
    preventDefault: vi.fn(),
  } as unknown as ClipboardEvent<HTMLInputElement>;
  input.onPaste?.(pasted);
  expect(pasted.preventDefault).toHaveBeenCalledTimes(1);
  expect(pastedInput.value).toBe("123456");
  const invalidPastedInput = fakeMfaInput();
  const invalidPaste = {
    currentTarget: invalidPastedInput,
    clipboardData: { getData: () => "abc" },
    preventDefault: vi.fn(),
  } as unknown as ClipboardEvent<HTMLInputElement>;
  input.onPaste?.(invalidPaste);
  expect(invalidPaste.preventDefault).toHaveBeenCalledTimes(1);
  expect(invalidPastedInput.value).toBe("");

  const droppedInput = fakeMfaInput();
  const dropped = {
    currentTarget: droppedInput,
    dataTransfer: { getData: () => "98 76-54" },
    preventDefault: vi.fn(),
  } as unknown as DragEvent<HTMLInputElement>;
  input.onDrop?.(dropped);
  expect(dropped.preventDefault).toHaveBeenCalledTimes(1);
  expect(droppedInput.value).toBe("987654");
  const invalidDroppedInput = fakeMfaInput();
  const invalidDrop = {
    currentTarget: invalidDroppedInput,
    dataTransfer: { getData: () => "１２３abc" },
    preventDefault: vi.fn(),
  } as unknown as DragEvent<HTMLInputElement>;
  input.onDrop?.(invalidDrop);
  expect(invalidDrop.preventDefault).toHaveBeenCalledTimes(1);
  expect(invalidDroppedInput.value).toBe("");
}

function walkAdminPages(directory: string): string[] {
  const entries = readdirSync(directory, { withFileTypes: true });
  return entries
    .flatMap((entry) => {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return walkAdminPages(fullPath);
      return entry.isFile() && entry.name === "page.tsx" ? [fullPath] : [];
    })
    .sort();
}

function walkFiles(directory: string): string[] {
  const entries = readdirSync(directory, { withFileTypes: true });
  return entries
    .flatMap((entry) => {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return walkFiles(fullPath);
      return entry.isFile() ? [fullPath] : [];
    })
    .sort();
}

describe("P5 admin design system primitives & structural coverage", () => {
  it("maps operational statuses to deterministic semantic tones", () => {
    expect(resolveAdminStatusTone("ACTIVE")).toBe("success");
    expect(resolveAdminStatusTone("paid")).toBe("success");
    expect(resolveAdminStatusTone("ACCEPTED")).toBe("success");
    expect(resolveAdminStatusTone("WITHIN_LIMIT")).toBe("success");
    expect(resolveAdminStatusTone("FULFILLED")).toBe("success");
    expect(resolveAdminStatusTone("PENDING")).toBe("warning");
    expect(resolveAdminStatusTone("PENDING_COLLECTION")).toBe("warning");
    expect(resolveAdminStatusTone("UNFULFILLED")).toBe("warning");
    expect(resolveAdminStatusTone("RECONCILE_REQUIRED")).toBe("warning");
    expect(resolveAdminStatusTone("FAILED")).toBe("destructive");
    expect(resolveAdminStatusTone("CANCELLED")).toBe("destructive");
    expect(resolveAdminStatusTone("SHIPPED")).toBe("info");
    expect(resolveAdminStatusTone("TRANSMITTING")).toBe("info");
    expect(resolveAdminStatusTone("AWAITING_RETURN")).toBe("info");
    expect(resolveAdminStatusTone("SOLD")).toBe("info");
    expect(resolveAdminStatusTone("UNKNOWN_STATE")).toBe("neutral");
  });

  it("resolves storefront visibility chips from product status, variants and available stock", () => {
    expect(
      resolveProductStorefrontVisibility({
        status: "ACTIVE",
        activeVariantCount: 2,
        availableStock: 5,
      }),
    ).toBe("LIVE");
    expect(
      resolveProductStorefrontVisibility({
        status: "ACTIVE",
        activeVariantCount: 1,
        availableStock: 0,
      }),
    ).toBe("OUT_OF_STOCK");
    expect(
      resolveProductStorefrontVisibility({
        status: "ACTIVE",
        activeVariantCount: 0,
        availableStock: 10,
      }),
    ).toBe("INACTIVE");
    expect(
      resolveProductStorefrontVisibility({
        status: "DRAFT",
        activeVariantCount: 1,
        availableStock: 10,
      }),
    ).toBe("DRAFT");
    expect(
      resolveProductStorefrontVisibility({
        status: "ARCHIVED",
        activeVariantCount: 0,
        availableStock: 0,
      }),
    ).toBe("ARCHIVED");
  });

  it("sorts AdminDataTable rows numerically and in es-CO locale preserving stability", () => {
    const rows: readonly AdminDataTableRow[] = [
      {
        id: "r1",
        mobileTitle: "Árbol",
        cells: { name: "Árbol", amount: "$20.000" },
        sortValues: { name: "Árbol", amount: 2_000_000 },
      },
      {
        id: "r2",
        mobileTitle: "Beta",
        cells: { name: "Beta", amount: "$5.000" },
        sortValues: { name: "Beta", amount: 500_000 },
      },
      {
        id: "r3",
        mobileTitle: "Alpha",
        cells: { name: "Alpha", amount: "$100.000" },
        sortValues: { name: "Alpha", amount: 10_000_000 },
      },
    ];

    expect(sortAdminTableRows(rows, null).map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
    expect(sortAdminTableRows(rows, { key: "amount", direction: "asc" }).map((r) => r.id)).toEqual([
      "r2",
      "r1",
      "r3",
    ]);
    expect(sortAdminTableRows(rows, { key: "amount", direction: "desc" }).map((r) => r.id)).toEqual(
      ["r3", "r1", "r2"],
    );
    expect(sortAdminTableRows(rows, { key: "name", direction: "asc" }).map((r) => r.id)).toEqual([
      "r3",
      "r1",
      "r2",
    ]);
  });

  it("handles requestAdminMfaReauth safely in node and dispatches event in browser-like window", () => {
    expect(() => requestAdminMfaReauth()).not.toThrow();
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    vi.stubGlobal(
      "CustomEvent",
      class MockCustomEvent {
        constructor(readonly type: string) {}
      },
    );
    try {
      requestAdminMfaReauth();
      expect(dispatchEvent).toHaveBeenCalledTimes(1);
      expect(dispatchEvent.mock.calls[0]?.[0]?.type).toBe(ADMIN_MFA_REAUTH_EVENT);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ensures 100 % of protected /admin routes import @/components/admin/ui (directly or via shared view) and contain zero raw <table>", () => {
    const pages = walkAdminPages(path.join(root, "apps/web/app/admin/(protected)"));
    expect(pages.length).toBe(63);
    const legacyRedirectPages = new Set([
      "apps/web/app/admin/(protected)/dashboard/page.tsx",
      "apps/web/app/admin/(protected)/posventa/page.tsx",
      "apps/web/app/admin/(protected)/precios/page.tsx",
      "apps/web/app/admin/(protected)/precios/nuevo/page.tsx",
      "apps/web/app/admin/(protected)/precios/[tipo]/[id]/page.tsx",
      "apps/web/app/admin/(protected)/contenido/page.tsx",
      "apps/web/app/admin/(protected)/contenido/nuevo/page.tsx",
      "apps/web/app/admin/(protected)/contenido/[id]/page.tsx",
      "apps/web/app/admin/(protected)/contenido/medios/page.tsx",
      "apps/web/app/admin/(protected)/contenido/redirecciones/page.tsx",
    ]);
    for (const file of pages) {
      const content = readFileSync(file, "utf8");
      const rel = path.relative(root, file);
      if (legacyRedirectPages.has(rel)) {
        expect(content, `${rel} must guard session before redirecting`).toContain(
          "requireAdminPage(",
        );
        expect(content, `${rel} must call redirect`).toContain("redirect(");
        continue;
      }
      const usesUiOrSharedView =
        content.includes("@/components/admin/ui") || content.includes("@/components/admin/views/");
      expect(usesUiOrSharedView, `${rel} must import @/components/admin/ui or shared view`).toBe(
        true,
      );
      expect(content, `${rel} must not contain raw <table>`).not.toMatch(/<table\b/i);
    }

    const viewFiles = walkFiles(path.join(root, "apps/web/components/admin/views"));
    expect(viewFiles.length).toBeGreaterThanOrEqual(4);
    for (const file of viewFiles) {
      const content = readFileSync(file, "utf8");
      const rel = path.relative(root, file);
      expect(content, `${rel} must import @/components/admin/ui`).toContain(
        "@/components/admin/ui",
      );
      expect(content, `${rel} must not contain raw <table>`).not.toMatch(/<table\b/i);
    }

    const uiFiles = walkFiles(path.join(root, "apps/web/components/admin/ui"));
    expect(uiFiles.length).toBeGreaterThanOrEqual(12);
    const forbiddenColorPattern =
      /\b(?:bg|text|border|ring)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)\b|\b(?:bg|text)-(?:white|black)\b|#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab)\(/;
    for (const file of uiFiles) {
      const content = readFileSync(file, "utf8");
      const rel = path.relative(root, file);
      expect(content, `${rel} must use semantic CSS tokens only`).not.toMatch(
        forbiddenColorPattern,
      );
    }

    const formMessageSource = readFileSync(
      path.join(root, "apps/web/components/auth/form-message.tsx"),
      "utf8",
    );
    expect(formMessageSource).toContain("@/lib/admin-mfa-reauth-event");
    expect(formMessageSource).not.toContain("@/components/admin/ui/admin-mfa-reauth");
  });
});

describe("P5 admin MFA numeric input contracts", () => {
  it("defends the initial TOTP without changing factorId or recovery mode", () => {
    mfaHarness.renderModal = false;
    mfaHarness.inputs.length = 0;
    const html = renderToStaticMarkup(
      createElement(AdminMfaForm, {
        siteKey: "mfa-site-key",
        nonce: "mfa-nonce",
        verifiedFactorId: "factor-1",
        canUseRecoveryCode: true,
      }),
    );
    const input = mfaHarness.inputs.find((candidate) => candidate.id === "code");
    if (!input) throw new Error("Expected the initial TOTP input.");

    expect(html).toContain('type="hidden" name="factorId" value="factor-1"');
    expect(html).toContain("Usar un código de recuperación");
    expect(html).toContain('aria-expanded="false"');
    expect(input.name).toBe("code");
    expectTotpContract(input);
  });

  it("defends inline step-up MFA and preserves its initial ARIA state", () => {
    mfaHarness.renderModal = false;
    mfaHarness.inputs.length = 0;
    const html = renderToStaticMarkup(createElement(AdminMfaReauth, { factorId: "factor-inline" }));
    expect(mfaHarness.inputs).toHaveLength(1);
    const input = mfaHarness.inputs[0];
    if (!input) throw new Error("Expected the inline step-up input.");

    expect(html).toContain('type="hidden" name="factorId" value="factor-inline"');
    expect(html).toContain('id="admin-step-up-prompt"');
    expect(input["aria-invalid"]).toBeUndefined();
    expect(input["aria-describedby"]).toBeUndefined();
    expectTotpContract(input);
  });

  it("defends both inline and modal step-up inputs with the same real behavior", () => {
    mfaHarness.renderModal = true;
    mfaHarness.inputs.length = 0;
    vi.stubGlobal("document", {});
    try {
      const html = renderToStaticMarkup(
        createElement(AdminMfaReauth, { factorId: "factor-modal" }),
      );
      expect(mfaHarness.inputs).toHaveLength(2);
      const inline = mfaHarness.inputs[0];
      const modal = mfaHarness.inputs[1];
      if (!inline || !modal) throw new Error("Expected inline and modal step-up inputs.");

      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain("Reautenticación TOTP requerida");
      expect(html).toContain('type="hidden" name="factorId" value="factor-modal"');
      expectTotpContract(inline);
      expectTotpContract(modal);
    } finally {
      mfaHarness.renderModal = false;
      vi.unstubAllGlobals();
    }
  });

  it("marks step-up expired locally without calling router.refresh on timer expiry, and refreshes only after confirming TOTP", async () => {
    vi.useFakeTimers();
    const windowListeners = new Map<string, Set<() => void>>();
    const documentListeners = new Map<string, Set<() => void>>();
    const stubWindow = {
      setTimeout: (fn: () => void, ms: number) => globalThis.setTimeout(fn, ms),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(id),
      addEventListener: (event: string, listener: () => void) => {
        const set = windowListeners.get(event) ?? new Set();
        set.add(listener);
        windowListeners.set(event, set);
      },
      removeEventListener: (event: string, listener: () => void) => {
        windowListeners.get(event)?.delete(listener);
      },
    };
    const stubDocument = {
      visibilityState: "visible",
      addEventListener: (event: string, listener: () => void) => {
        const set = documentListeners.get(event) ?? new Set();
        set.add(listener);
        documentListeners.set(event, set);
      },
      removeEventListener: (event: string, listener: () => void) => {
        documentListeners.get(event)?.delete(listener);
      },
    };
    vi.stubGlobal("window", stubWindow);
    vi.stubGlobal("document", stubDocument);
    mfaHarness.captureLifecycle = true;
    mfaHarness.effects.length = 0;
    mfaHarness.stateUpdates.length = 0;
    mfaHarness.actionCallbacks.length = 0;
    mfaHarness.routerRefresh.mockClear();
    mfaHarness.stepUpAdminAction.mockReset();

    const cleanups: Array<() => void> = [];
    try {
      renderToStaticMarkup(
        createElement(AdminMfaReauth, {
          factorId: "factor-expiry",
          initialRemainingMs: 5_000,
          checkedAtMs: 1_000,
        }),
      );
      expect(mfaHarness.effects.length).toBeGreaterThan(0);
      for (const effect of mfaHarness.effects) {
        const cleanup = effect();
        if (typeof cleanup === "function") cleanups.push(cleanup);
      }

      vi.advanceTimersByTime(100);
      expect(mfaHarness.stateUpdates).not.toContain(true);
      expect(mfaHarness.routerRefresh).not.toHaveBeenCalled();

      vi.advanceTimersByTime(5_500);
      for (const listener of windowListeners.get("focus") ?? []) listener();
      for (const listener of documentListeners.get("visibilitychange") ?? []) listener();

      expect(mfaHarness.stateUpdates).toContain(true);
      expect(mfaHarness.routerRefresh).not.toHaveBeenCalled();

      expect(mfaHarness.actionCallbacks).toHaveLength(1);
      mfaHarness.stepUpAdminAction.mockResolvedValueOnce({
        status: "success",
        message: "Identidad confirmada por diez minutos.",
      });
      const stepUpResult = await mfaHarness.actionCallbacks[0]!(
        { status: "idle", message: "" },
        new FormData(),
      );
      expect(stepUpResult).toEqual({
        status: "success",
        message: "Identidad confirmada por diez minutos.",
      });
      expect(mfaHarness.routerRefresh).toHaveBeenCalledTimes(1);
    } finally {
      for (const cleanup of cleanups) cleanup();
      mfaHarness.captureLifecycle = false;
      mfaHarness.effects.length = 0;
      mfaHarness.stateUpdates.length = 0;
      mfaHarness.actionCallbacks.length = 0;
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("P5 adjustCatalogVariantStockAction security, validation and cache invalidation", () => {
  const actorId = randomUUID();
  const productId = randomUUID();
  const variantId = randomUUID();
  const locationId = randomUUID();
  const ipHash = createHash("sha256").update("p5-stock-ip").digest();
  const userAgentHash = createHash("sha256").update("p5-stock-ua").digest();
  const previous: ActionState = { status: "idle", message: "" };

  class AdminAuthorizationError extends Error {
    constructor(readonly code: string) {
      super(code);
      this.name = "AdminAuthorizationError";
    }
  }
  class CatalogConflictError extends Error {
    constructor(
      message: string,
      readonly code: string,
    ) {
      super(message);
      this.name = "CatalogConflictError";
    }
  }
  class CatalogNotFoundError extends Error {}
  class CatalogQueryError extends Error {
    constructor(
      message: string,
      readonly code: string,
    ) {
      super(message);
      this.name = "CatalogQueryError";
    }
  }

  function makeForm(entries: Record<string, string>) {
    const data = new FormData();
    for (const [k, v] of Object.entries(entries)) data.append(k, v);
    return data;
  }

  function loadCatalogActions(overrides: {
    getAdminSession?: ReturnType<typeof vi.fn>;
    adjustVariantStock?: ReturnType<typeof vi.fn>;
  }) {
    const getAdminSession =
      overrides.getAdminSession ??
      vi.fn(async () => ({ profile: { id: actorId, role: "STORE_MANAGER" } }));
    const adjustVariantStock =
      overrides.adjustVariantStock ??
      vi.fn(async () => ({
        productId,
        slug: "laptop-pro",
        variantId,
        locationId,
        onHand: 12,
        committed: 2,
        safetyStock: 1,
        available: 9,
      }));
    const updateTag = vi.fn();
    const revalidatePath = vi.fn();

    class CatalogServiceMock {
      adjustVariantStock = adjustVariantStock;
    }

    const actions = loadActionModule<
      Record<string, (prev: ActionState, formData: FormData) => Promise<ActionState>>
    >("admin-catalog", {
      "@mundonettech/core": core,
      "@mundonettech/media": media,
      "@mundonettech/db": {
        AdminActorAuthorizationError: class AdminActorAuthorizationError extends Error {},
        CatalogConflictError,
        CatalogNotFoundError,
        CatalogQueryError,
        CatalogService: CatalogServiceMock,
      },
      "@/lib/action-state": {
        actionError,
        actionSuccess,
        closedFormObject,
        formSnapshot,
        formString,
      },
      "@/lib/db": { getDatabase: () => ({}) },
      "@/lib/security/admin-auth": { AdminAuthorizationError, getAdminSession },
      "@/lib/security/request-context": {
        getRequestSecurityContext: vi.fn(async () => ({ ipHash, userAgentHash })),
      },
      "next/cache": { revalidatePath, updateTag },
      "next/navigation": { redirect: vi.fn() },
    });

    return { actions, getAdminSession, adjustVariantStock, updateTag, revalidatePath };
  }

  it("rejects stale MFA with mfaStale: true and unauthorized actors before touching DB", async () => {
    const stale = loadCatalogActions({
      getAdminSession: vi.fn().mockRejectedValue(new AdminAuthorizationError("MFA_STALE")),
    });
    const staleState = await stale.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "10",
        safetyStock: "2",
        note: "Conteo",
      }),
    );
    expect(staleState.status).toBe("error");
    expect(staleState.mfaStale).toBe(true);
    expect(staleState.values?.onHand).toBe("10");
    expect(stale.adjustVariantStock).not.toHaveBeenCalled();

    const forbidden = loadCatalogActions({
      getAdminSession: vi.fn().mockRejectedValue(new AdminAuthorizationError("FORBIDDEN")),
    });
    const forbiddenState = await forbidden.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "10",
        safetyStock: "2",
      }),
    );
    expect(forbiddenState.status).toBe("error");
    expect(forbiddenState.mfaStale).toBeUndefined();
    expect(forbidden.adjustVariantStock).not.toHaveBeenCalled();
  });

  it("rejects negative/non-integer/extra form fields and maps domain conflict errors", async () => {
    const invalid = loadCatalogActions({});
    const badQty = await invalid.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "-5",
        safetyStock: "1",
      }),
    );
    expect(badQty.status).toBe("error");
    expect(invalid.adjustVariantStock).not.toHaveBeenCalled();

    const extraField = await invalid.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "5",
        safetyStock: "1",
        injected: "bad",
      }),
    );
    expect(extraField.status).toBe("error");
    expect(invalid.adjustVariantStock).not.toHaveBeenCalled();

    const serialLocked = loadCatalogActions({
      adjustVariantStock: vi
        .fn()
        .mockRejectedValue(new CatalogConflictError("locked", "SERIAL_TRACKING_LOCKED")),
    });
    const serialResult = await serialLocked.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({ productId, variantId, locationId, onHand: "5", safetyStock: "0" }),
    );
    expect(serialResult.status).toBe("error");
    expect(serialResult.message).toContain("serial/IMEI");

    const belowCommitted = loadCatalogActions({
      adjustVariantStock: vi
        .fn()
        .mockRejectedValue(new CatalogConflictError("committed", "STOCK_BELOW_COMMITTED")),
    });
    const belowResult = await belowCommitted.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({ productId, variantId, locationId, onHand: "1", safetyStock: "0" }),
    );
    expect(belowResult.status).toBe("error");
    expect(belowResult.message).toContain("comprometidas");
  });

  it("persists stock adjustment and immediately invalidates catalog:inventory and product tags", async () => {
    const ok = loadCatalogActions({});
    const result = await ok.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "12",
        safetyStock: "1",
        note: "Reposición bodega",
      }),
    );
    expect(result.status).toBe("success");
    expect(result.message).toContain("9 disponibles");
    expect(ok.adjustVariantStock).toHaveBeenCalledTimes(1);
    expect(ok.updateTag).toHaveBeenCalledWith("catalog:inventory");
    expect(ok.updateTag).toHaveBeenCalledWith("catalog:product:laptop-pro");
    expect(ok.revalidatePath).toHaveBeenCalledWith(`/admin/catalogo/${productId}`);
  });

  it("wraps ProtectedAdminLayout dynamic auth in Suspense and deduplicates requireAdminPage per request", () => {
    const layoutSource = readFileSync(
      path.join(root, "apps/web/app/admin/(protected)/layout.tsx"),
      "utf8",
    );
    expect(layoutSource).not.toMatch(/export\s+default\s+async\s+function/);
    expect(layoutSource).toContain("<Suspense");
    expect(layoutSource).toContain("requireAdminPage()");

    const authSource = readFileSync(path.join(root, "apps/web/lib/security/admin-auth.ts"), "utf8");
    expect(authSource).toMatch(/import\s*\{[^}]*\bcache\b[^}]*\}\s*from\s*"react"/);
    expect(authSource).toContain("cache(async");
    expect(authSource).toMatch(/export\s+async\s+function\s+getAdminSession\(/);

    const missingLoading: string[] = [];
    const scanDir = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scanDir(full);
        } else if (entry.name === "page.tsx" && !existsSync(path.join(dir, "loading.tsx"))) {
          missingLoading.push(path.relative(root, full));
        }
      }
    };
    scanDir(path.join(root, "apps/web/app/admin/(protected)"));
    scanDir(path.join(root, "apps/web/app/mi-cuenta"));
    expect(missingLoading).toEqual([]);
  });
});
