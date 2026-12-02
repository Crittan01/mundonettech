import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  distributeOtpDigits,
  emptyOtpDigits,
  evaluatePasswordStrength,
  navigateOtp,
  normalizeOrderCodeInput,
  serializeOtpDigits,
  validateOtpCode,
  validateOtpDigits,
  validateOrderCode,
  validatePassword,
  type OtpDigits,
} from "../../apps/web/components/forms/access-utils";
import { normalizeEmail, validateEmail } from "../../apps/web/components/forms/identity-utils";
import { initialActionState, type ActionState } from "../../apps/web/lib/action-state";

const harness = vi.hoisted(() => ({
  requestState: { status: "idle", message: "" } as ActionState,
  requestOrderTrackingCodeAction: vi.fn(),
  verifyOrderTrackingCodeAction: vi.fn(),
  signOutOrderTrackingAction: vi.fn(),
  cancelCustomerAuthRequestAction: vi.fn(),
  registerCustomerAction: vi.fn(),
  requestCustomerOtpAction: vi.fn(),
  requestCustomerRecoveryAction: vi.fn(),
  resetCustomerPasswordAction: vi.fn(),
  verifyCustomerOtpAction: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: (
      action: (previous: ActionState, formData: FormData) => unknown,
      initialState: ActionState,
    ): [ActionState, (formData: FormData) => void, boolean] => [
      action === harness.requestOrderTrackingCodeAction ? harness.requestState : initialState,
      () => undefined,
      false,
    ],
  };
});

vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock("@/components/auth/form-message", () => ({
  FormMessage: ({ state }: Readonly<{ state: ActionState }>) =>
    state.message ? createElement("p", null, state.message) : null,
  FieldErrors: ({
    id,
    messages,
  }: Readonly<{ id: string; messages: readonly string[] | undefined }>) =>
    messages?.length ? createElement("ul", { id }, messages.join(" ")) : null,
}));
vi.mock("@/lib/actions/customer-auth", () => ({
  cancelCustomerAuthRequestAction: harness.cancelCustomerAuthRequestAction,
  registerCustomerAction: harness.registerCustomerAction,
  requestCustomerOtpAction: harness.requestCustomerOtpAction,
  requestCustomerRecoveryAction: harness.requestCustomerRecoveryAction,
  resetCustomerPasswordAction: harness.resetCustomerPasswordAction,
  verifyCustomerOtpAction: harness.verifyCustomerOtpAction,
}));
vi.mock("@/lib/actions/postsale", () => ({
  requestOrderTrackingCodeAction: harness.requestOrderTrackingCodeAction,
  signOutOrderTrackingAction: harness.signOutOrderTrackingAction,
  verifyOrderTrackingCodeAction: harness.verifyOrderTrackingCodeAction,
}));
vi.mock("@/components/auth/turnstile-field", () => ({
  TurnstileField: ({ action }: Readonly<{ action: string }>) =>
    createElement(
      "div",
      { "data-turnstile-action": action },
      createElement("input", {
        type: "hidden",
        name: "turnstileToken",
        value: "u5-turnstile-token",
        readOnly: true,
      }),
    ),
}));

import {
  CustomerLoginForm,
  OtpVerificationForm,
  PasswordResetForm,
  RecoveryRequestForm,
  RegistrationForm,
} from "../../apps/web/components/auth/customer-auth-forms";
import { OtpCodeInput } from "../../apps/web/components/forms";
import { OrderTrackingForms } from "../../apps/web/components/orders/order-tracking-forms";

const security = { siteKey: "u5-site-key", nonce: "u5-nonce" } as const;

function occurrenceCount(value: string, search: string): number {
  return value.split(search).length - 1;
}

beforeEach(() => {
  harness.requestState = initialActionState;
});

describe("U5 Auth + tracking access utilities", () => {
  it("normalizes a complete order code and rejects malformed years or sequences", () => {
    expect(normalizeOrderCodeInput(" mnt 2026 0001 ")).toBe("MNT-2026-0001");
    expect(validateOrderCode("mnt20260001")).toEqual({
      ok: true,
      serializedValue: "MNT-2026-0001",
    });

    for (const value of ["MNT-26-0001", "MNT-2026-001", "OTR-2026-0001"]) {
      const result = validateOrderCode(value);
      expect(result.ok).toBe(false);
      expect(result.serializedValue).toBe("");
      if (!result.ok) expect(result.error).toContain("MNT-YYYY-NNNN");
    }
  });

  it("distributes a pasted OTP, advances focus and serializes all six cells", () => {
    const pasted = distributeOtpDigits(emptyOtpDigits(), "12 34-56", 3);
    expect(pasted.digits).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(pasted.focusIndex).toBe(5);
    expect(serializeOtpDigits(pasted.digits)).toBe("123456");
    expect(validateOtpCode(pasted.serializedValue)).toEqual({
      ok: true,
      serializedValue: "123456",
    });

    const typed = distributeOtpDigits(emptyOtpDigits(), "7", 0);
    expect(typed.focusIndex).toBe(1);
    expect(typed.serializedValue).toBe("");
  });

  it("moves backward on Backspace and exposes incomplete or invalid OTP errors", () => {
    const current: OtpDigits = ["1", "2", "", "", "", ""];
    const backward = navigateOtp(current, "Backspace", 2);
    expect(backward.digits).toEqual(["1", "", "", "", "", ""]);
    expect(backward.focusIndex).toBe(1);
    expect(serializeOtpDigits(backward.digits)).toBe("");

    const incomplete = validateOtpDigits(backward.digits);
    expect(incomplete.ok).toBe(false);
    if (!incomplete.ok) expect(incomplete.error).toBe("Completa los 6 dígitos del código.");
    expect(validateOtpCode("12A456").ok).toBe(false);
    expect(validateOtpCode("12345").ok).toBe(false);
  });

  it("normalizes email and reports incomplete addresses inline", () => {
    expect(normalizeEmail(" Ana.Maria+News @Example.COM ")).toBe("ana.maria+news@example.com");
    expect(validateEmail(" Ana.Maria+News @Example.COM ")).toBeUndefined();
    expect(validateEmail("ana..maria@example.com")).toBe(
      "Ingresa un correo completo, como usuario@dominio.com.",
    );
    expect(validateEmail("")).toBe("Ingresa el correo electrónico.");
  });

  it("requires every password criterion before accepting serialization", () => {
    const strong = evaluatePasswordStrength("ClaveSegura123!");
    expect(strong.isStrong).toBe(true);
    expect(strong.criteria.every((criterion) => criterion.met)).toBe(true);
    expect(validatePassword("ClaveSegura123!")).toEqual({
      ok: true,
      serializedValue: "ClaveSegura123!",
    });

    for (const weak of ["clavesegura123!", "CLAVESEGURA123!", "ClaveSegura!", "ClaveSegura123"]) {
      expect(evaluatePasswordStrength(weak).isStrong).toBe(false);
      expect(validatePassword(weak).ok).toBe(false);
    }
  });
});

describe("U5 Auth + tracking form rendering", () => {
  it("renders registration with smart email, live password criteria and Turnstile", () => {
    const html = renderToStaticMarkup(
      createElement(RegistrationForm, { ...security, next: "/mi-cuenta/pedidos" }),
    );

    expect(html).toMatch(/<input[^>]*id="email"[^>]*type="email"[^>]*name="email"/);
    expect(html).toMatch(/<input[^>]*id="password"[^>]*type="password"[^>]*name="password"/);
    expect(html).toMatch(/<input[^>]*id="confirmation"[^>]*name="confirmation"/);
    expect(html).toContain("Al menos 12 caracteres");
    expect(html).toContain("Una letra mayúscula");
    expect(html).toContain("Una letra minúscula");
    expect(html).toContain("Un número");
    expect(html).toContain("Un símbolo");
    expect(html).toContain("Mostrar contraseña");
    expect(html).toContain('name="next" value="/mi-cuenta/pedidos"');
    expect(html).toContain('data-turnstile-action="customer_register"');
    expect(html).toContain('name="turnstileToken"');
  });

  it("keeps login and recovery Turnstile actions and normalized email fields", () => {
    const login = renderToStaticMarkup(
      createElement(CustomerLoginForm, { ...security, next: null }),
    );
    const recovery = renderToStaticMarkup(createElement(RecoveryRequestForm, security));

    expect(login).toContain('data-turnstile-action="customer_login"');
    expect(recovery).toContain('data-turnstile-action="customer_recovery"');
    for (const html of [login, recovery]) {
      expect(html).toMatch(/<input[^>]*id="email"[^>]*type="email"[^>]*name="email"/);
      expect(html).toContain('name="turnstileToken"');
      expect(html).not.toContain("Contraseña");
    }
  });

  it("renders six OTP cells for verification and reset without changing FormData names", () => {
    const verification = renderToStaticMarkup(createElement(OtpVerificationForm, security));
    const reset = renderToStaticMarkup(createElement(PasswordResetForm, security));

    for (const html of [verification, reset]) {
      expect(occurrenceCount(html, 'aria-label="Dígito ')).toBe(6);
      expect(occurrenceCount(html, 'type="text"')).toBe(6);
      expect(occurrenceCount(html, 'inputMode="numeric"')).toBe(6);
      expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="code"[^>]*value=""/);
      expect(html).toContain('autoComplete="one-time-code"');
      expect(html).toContain('name="turnstileToken"');
      expect(html).toContain("Puedes pegar el código completo en cualquier casilla.");
    }
    expect(verification).toContain('data-turnstile-action="customer_verify"');
    expect(reset).toContain('data-turnstile-action="customer_reset"');
    expect(reset).toContain('name="password"');
    expect(reset).toContain('name="confirmation"');
    expect(reset).toContain("Criterios de seguridad de la contraseña");
  });

  it("serializes a complete OTP and keeps invalid initial input empty with an inline error", () => {
    const complete = renderToStaticMarkup(
      createElement(OtpCodeInput, {
        id: "u5-complete-code",
        name: "code",
        label: "Código",
        defaultValue: "123456",
        required: true,
      }),
    );
    expect(complete).toMatch(/<input[^>]*type="hidden"[^>]*name="code"[^>]*value="123456"/);
    expect(complete).not.toContain('aria-invalid="true"');

    const incomplete = renderToStaticMarkup(
      createElement(OtpCodeInput, {
        id: "u5-incomplete-code",
        name: "code",
        label: "Código",
        defaultValue: "123",
        required: true,
      }),
    );
    expect(incomplete).toMatch(/<input[^>]*type="hidden"[^>]*name="code"[^>]*value=""/);
    expect(incomplete).toContain("aria-invalid");
    expect(incomplete).toContain("El código debe tener exactamente 6 dígitos numéricos.");
    expect(incomplete).toContain('aria-describedby="u5-incomplete-code-error"');
  });

  it("renders tracking request fields and then the six-cell verification step", () => {
    const request = renderToStaticMarkup(
      createElement(OrderTrackingForms, {
        idempotencyKey: "u5-request-key",
        orderNumberPattern: "MNT-YYYY-NNNN",
      }),
    );
    expect(request).toMatch(/<input[^>]*id="track-order-number"[^>]*name="orderNumber"/);
    expect(request).toContain('placeholder="MNT-YYYY-NNNN"');
    expect(request).toContain('pattern="MNT-[0-9]{4}-[0-9]{4,12}"');
    expect(request).toMatch(/<input[^>]*id="track-email"[^>]*type="email"[^>]*name="email"/);
    expect(request).toContain('name="idempotencyKey" value="u5-request-key"');
    expect(request).not.toContain('name="code"');

    harness.requestState = {
      status: "success",
      message: "Si el número de pedido y el correo coinciden, enviaremos un código.",
      values: {
        step: "verify",
        orderNumber: "MNT-2026-0042",
        email: "comprador@example.com",
      },
    };
    const verify = renderToStaticMarkup(
      createElement(OrderTrackingForms, {
        idempotencyKey: "u5-request-key",
        orderNumberPattern: "MNT-YYYY-NNNN",
      }),
    );
    expect(verify).toContain('id="track-verify-order-number"');
    expect(verify).toContain('value="MNT-2026-0042"');
    expect(verify).toContain('value="comprador@example.com"');
    expect(occurrenceCount(verify, 'aria-label="Dígito ')).toBe(6);
    expect(verify).toMatch(/<input[^>]*type="hidden"[^>]*name="code"[^>]*value=""/);
    expect(verify).toContain("Si el número de pedido y el correo coinciden");
  });
});
