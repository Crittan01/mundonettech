import { randomUUID } from "node:crypto";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PostSaleAdminService } from "../../packages/db/dist/index.js";

vi.mock("@/components/admin/ui", () => ({ AdminConfirmDialog: () => null }));
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/actions/admin-postsale", () => ({
  closeSupportAdminAction: vi.fn(),
  moderateReviewAction: vi.fn(),
  replySupportAdminAction: vi.fn(),
  toggleReviewFeaturedAction: vi.fn(),
  transitionReturnAction: vi.fn(),
  transitionWarrantyAction: vi.fn(),
}));

import {
  characterCountLabel,
  MODERATION_NOTE_MAX_LENGTH,
  moderationNoteError,
  ReturnModerationForm,
  ReviewModerationForm,
  SUPPORT_REPLY_MAX_LENGTH,
  SupportAdminForm,
  supportReplyError,
  WarrantyModerationForm,
} from "../../apps/web/components/admin/postsale-moderation-forms";

const audit = () => ({
  actorAdminUserId: randomUUID(),
  ipHash: new Uint8Array(32).fill(1),
  userAgentHash: null,
});

describe("U3 — validadores de notas y respuestas", () => {
  it("acepta notas opcionales y notas obligatorias con el mínimo útil", () => {
    expect(moderationNoteError("")).toBeUndefined();
    expect(moderationNoteError("   ")).toBeUndefined();
    expect(moderationNoteError("Recepción verificada.", true)).toBeUndefined();
    expect(moderationNoteError("  Recepción verificada.  ", true)).toBeUndefined();
    expect(supportReplyError("Sí, recibimos tu solicitud.")).toBeUndefined();
    expect(supportReplyError("  OK  ")).toBeUndefined();
  });

  it("rechaza notas vacías, cortas, extensas o con controles no imprimibles", () => {
    expect(moderationNoteError("", true)).toContain("al menos 10 caracteres");
    expect(moderationNoteError("          ", true)).toContain("al menos 10 caracteres");
    expect(moderationNoteError("  corta  ", true)).toContain("al menos 10 caracteres");
    expect(moderationNoteError("x".repeat(501))).toContain("no puede superar 500");
    expect(moderationNoteError("Nota\u0000oculta")).toContain("caracteres no permitidos");
    expect(MODERATION_NOTE_MAX_LENGTH).toBe(500);
  });

  it("rechaza respuestas PQR vacías, de un carácter, extensas o no imprimibles", () => {
    expect(supportReplyError("")).toContain("al menos 2 caracteres");
    expect(supportReplyError("   ")).toContain("al menos 2 caracteres");
    expect(supportReplyError(" x ")).toContain("al menos 2 caracteres");
    expect(supportReplyError("x".repeat(5001))).toContain("no puede superar 5000");
    expect(supportReplyError("Respuesta\u0007oculta")).toContain("caracteres no permitidos");
    expect(SUPPORT_REPLY_MAX_LENGTH).toBe(5000);
  });

  it("cuenta el contenido visible con el mismo límite del campo", () => {
    expect(characterCountLabel("12345", 500)).toBe("5 de 500 caracteres");
    expect(characterCountLabel("á".repeat(500), 500)).toBe("500 de 500 caracteres");
  });
});

describe("U3 — campos accesibles de moderación", () => {
  it("vincula contador, ayuda y límites en la resolución de devoluciones sin error inicial", () => {
    const id = randomUUID();
    const html = renderToStaticMarkup(
      createElement(ReturnModerationForm, {
        id,
        version: 2,
        kind: "EXCHANGE",
        canRefund: false,
        transitions: ["COMPLETE"],
      }),
    );

    expect(html).toContain(`id="return-note-${id}-count"`);
    expect(html).toContain("0 de 500 caracteres");
    expect(html).toContain(`aria-describedby="return-note-${id}-hint return-note-${id}-count"`);
    expect(html).toContain(`maxLength="500"`);
    expect(html).toContain(`minLength="10"`);
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain(`id="return-note-${id}-error"`);
    expect(html).toContain('aria-label="Moderar devolución o cambio"');
  });

  it("aplica el mismo contrato a garantías y respuestas PQR", () => {
    const warrantyId = randomUUID();
    const warrantyHtml = renderToStaticMarkup(
      createElement(WarrantyModerationForm, {
        id: warrantyId,
        version: 1,
        remedy: "REPAIR",
        canRefund: false,
        transitions: ["RESOLVE"],
      }),
    );
    expect(warrantyHtml).toContain(`id="warranty-note-${warrantyId}-count"`);
    expect(warrantyHtml).toContain("0 de 500 caracteres");
    expect(warrantyHtml).toContain("Describe la solución verificada");

    const ticketId = randomUUID();
    const supportHtml = renderToStaticMarkup(
      createElement(SupportAdminForm, {
        id: ticketId,
        version: 0,
        idempotencyKey: randomUUID(),
        canClose: false,
      }),
    );
    expect(supportHtml).toContain(`id="admin-reply-${ticketId}-count"`);
    expect(supportHtml).toContain("0 de 5000 caracteres");
    expect(supportHtml).toContain(`maxLength="5000"`);
    expect(supportHtml).toContain('aria-label="Responder PQR"');
    expect(supportHtml).not.toContain('aria-invalid="true"');
  });

  it("mantiene el flujo real de reseñas y no expone unidades contables internas", () => {
    const id = randomUUID();
    const html = renderToStaticMarkup(
      createElement(ReviewModerationForm, {
        id,
        expectedUpdatedAt: new Date("2026-12-01T12:00:00.000Z").toISOString(),
        currentStatus: "PENDING",
        currentFeatured: false,
      }),
    );

    expect(html).toContain('name="status"');
    expect(html).toContain('name="expectedUpdatedAt"');
    expect(html).toContain('name="featured"');
    expect(html).toContain(`id="review-note-${id}-count"`);
    expect(html).toContain("0 de 500 caracteres");
    expect(html).toContain("Destacar en la sección de reseñas del Home");
    expect(html).toContain('noValidate=""');
    expect(html).not.toMatch(/centavos|\bbps\b|puntos básicos/i);

    const publishedHtml = renderToStaticMarkup(
      createElement(ReviewModerationForm, {
        id,
        expectedUpdatedAt: new Date("2026-12-01T12:00:00.000Z").toISOString(),
        currentStatus: "PUBLISHED",
        currentFeatured: false,
      }),
    );
    expect(publishedHtml).toContain("Destacar en Home (MFA)");

    const featuredHtml = renderToStaticMarkup(
      createElement(ReviewModerationForm, {
        id,
        expectedUpdatedAt: new Date("2026-12-01T12:00:00.000Z").toISOString(),
        currentStatus: "PUBLISHED",
        currentFeatured: true,
      }),
    );
    expect(featuredHtml).toContain("Quitar de destacadas (MFA)");
  });
});

describe("U3 — validación de dominio antes de abrir transacciones", () => {
  it("rechaza el cierre de devoluciones y la resolución de garantías con notas cortas", async () => {
    const service = new PostSaleAdminService({} as never);

    await expect(
      service.transitionReturn({
        returnRequestId: randomUUID(),
        transition: "COMPLETE",
        expectedVersion: 0,
        note: "corta",
        audit: audit(),
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    await expect(
      service.transitionWarranty({
        warrantyClaimId: randomUUID(),
        transition: "RESOLVE",
        expectedVersion: 0,
        note: "corta",
        audit: audit(),
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("rechaza moderación y respuestas inválidas antes de consultar la base", async () => {
    const service = new PostSaleAdminService({} as never);

    await expect(
      service.moderateReview({
        reviewId: randomUUID(),
        status: "REJECTED",
        note: "corta",
        expectedUpdatedAt: new Date("2026-12-01T12:00:00.000Z"),
        audit: audit(),
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    await expect(
      service.replySupport({
        ticketId: randomUUID(),
        body: "x",
        status: "IN_PROGRESS",
        expectedVersion: 0,
        idempotencyKey: randomUUID(),
        audit: audit(),
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
