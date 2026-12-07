import { describe, expect, it } from "vitest";

import { closedFormObject, formSnapshot } from "../../apps/web/lib/action-state";
import {
  hasUnsafeEmailHtml,
  normalizeLifecycleSteps,
  sanitizeAuditValue,
} from "../../packages/core/src/index";
import { renderEmailTemplate } from "../../packages/integrations/src/email-templates";
import { parseMercadoLibreNotification } from "../../packages/integrations/src/mercado-libre-orders";

describe("Corte 5 security & governance regressions", () => {
  it("rejects __proto__, constructor, prototype, extra, duplicate, and File keys in closedFormObject", () => {
    for (const key of ["__proto__", "constructor", "prototype"]) {
      const form = new FormData();
      form.append("id", "ok");
      form.append(key, "polluted");
      expect(closedFormObject(form, ["id"])).toBeNull();
      expect(closedFormObject(form, ["id", key])).toBeNull();

      const snap = formSnapshot(form);
      expect(Object.getPrototypeOf(snap)).toBe(Object.prototype);
      expect(Object.hasOwn(snap, key)).toBe(false);
    }

    const dup = new FormData();
    dup.append("id", "a");
    dup.append("id", "b");
    expect(closedFormObject(dup, ["id"])).toBeNull();

    const valid = new FormData();
    valid.append("$ACTION_ID_1", "ignored");
    valid.append("id", "123");
    const parsed = closedFormObject(valid, ["id"]);
    expect(parsed).not.toBeNull();
    expect(Object.getPrototypeOf(parsed)).toBeNull();
    expect(parsed?.id).toBe("123");
  });

  it("prevents [[Prototype]] mutation and redacts extended name keys in sanitizeAuditValue", () => {
    const malicious = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"bad":2},"firstName":"Ana","lastName":"Pérez","customerName":"Ana Pérez","legalName":"Acme SAS","safeCount":3}',
    ) as unknown;
    const sanitized = sanitizeAuditValue(malicious) as Record<string, unknown>;
    expect(Object.getPrototypeOf(sanitized)).toBe(Object.prototype);
    expect("polluted" in sanitized).toBe(false);
    expect(sanitized.firstName).toBe("[redactado]");
    expect(sanitized.lastName).toBe("[redactado]");
    expect(sanitized.customerName).toBe("[redactado]");
    expect(sanitized.legalName).toBe("[redactado]");
    expect(sanitized.safeCount).toBe(3);
  });

  it("blocks quote-adjacent event handlers, named HTML5 entities, XML data URIs, and CSS comment obfuscation", () => {
    const payloads = [
      '<img src="x"onerror="alert(1)">',
      "<a href='x'onclick='alert(1)'>x</a>",
      '<a href="data:text&sol;html;base64,PHNjcmlwdD4=">x</a>',
      '<img src="data:image/svg&plus;xml;base64,PHN2Zy8+">',
      '<a href="data:application&sol;xhtml&plus;xml;base64,AA==">x</a>',
      '<a href="data:text/xml;base64,AA==">x</a>',
      '<div style="width: exp/**/ression(alert(1))">x</div>',
      '<form><button formaction="javascript:alert(1)">x</button></form>',
      '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
      "<math><mtext></mtext></math>",
    ];
    for (const payload of payloads) {
      expect(hasUnsafeEmailHtml(payload), `Expected unsafe: ${payload}`).toBe(true);
    }
    expect(
      hasUnsafeEmailHtml(
        '<p>Hola, conoce nuestras novedades. <a href="{{unsubscribeUrl}}">Darse de baja</a></p>',
      ),
    ).toBe(false);
  });

  it("rejects empty-token interpolation splitting in renderEmailTemplate", () => {
    expect(() =>
      renderEmailTemplate(
        {
          templateKey: "lifecycle.step",
          subject: "Hola",
          htmlBody:
            '<p><scr{{customerFirstName}}ipt>alert(1)</scr{{customerFirstName}}ipt></p><p><a href="{{unsubscribeUrl}}">Baja</a></p>',
          textBody: "Baja: {{unsubscribeUrl}}",
          variables: ["customerFirstName", "unsubscribeUrl"],
        },
        {
          customerFirstName: "",
          unsubscribeUrl: "https://mundonettech.co/email/baja/token",
        },
      ),
    ).toThrow();
  });

  it("rejects {{unsubscribeUrl}} placed solely in subject", () => {
    expect(() =>
      normalizeLifecycleSteps([
        {
          position: 0,
          offsetMinutes: 0,
          subject: "Novedades {{unsubscribeUrl}}",
          htmlBody: "<p>Contenido promocional sin enlace.</p>",
          textBody: "Contenido promocional sin enlace.",
          variables: ["unsubscribeUrl"],
        },
      ]),
    ).toThrow();
  });

  it("rejects prototype keys in Mercado Libre notification topics via Object.hasOwn", () => {
    for (const topic of ["toString", "constructor", "__proto__", "valueOf"]) {
      expect(() =>
        parseMercadoLibreNotification(
          JSON.stringify({ topic, resource: "/orders/123", user_id: 999 }),
        ),
      ).toThrow();
    }
  });
});
