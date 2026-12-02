import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  BusinessHoursBuilder,
  ColombianDocumentInput,
  ColombianNitInput,
  ColombianPhoneInput,
  CopCurrencyInput,
  DaneCombobox,
  DurationInput,
  OrderCodeInput,
  OtpCodeInput,
  PasswordStrengthInput,
  PercentageBpsInput,
  SocialUrlInput,
  StrictIntegerInput,
  TimeOfDayMinutesInput,
  TitleCaseInput,
  ValidatedEmailInput,
  type DaneOption,
} from "../../apps/web/components/forms/index";

const sampleDaneOptions: readonly DaneOption[] = [
  { code: "11001", name: "Bogotá, D.C.", departmentCode: "11", departmentName: "Bogotá, D.C." },
  { code: "63001", name: "Armenia", departmentCode: "63", departmentName: "Quindío" },
  { code: "05059", name: "Armenia", departmentCode: "05", departmentName: "Antioquia" },
];

describe("U1 smart forms SSR accessibility & initial state contracts", () => {
  it("renders empty required controls without eager aria-invalid or role=alert on mount", () => {
    const controls = [
      createElement(CopCurrencyInput, { id: "cop", name: "cop", label: "Precio", required: true }),
      createElement(PercentageBpsInput, {
        id: "pct",
        name: "pct",
        label: "Descuento",
        required: true,
      }),
      createElement(TimeOfDayMinutesInput, {
        id: "time",
        name: "time",
        label: "Hora de corte",
        required: true,
      }),
      createElement(DurationInput, {
        id: "dur",
        name: "dur",
        label: "Reserva",
        required: true,
      }),
      createElement(StrictIntegerInput, {
        id: "int",
        name: "int",
        label: "Días",
        required: true,
      }),
      createElement(ColombianNitInput, { id: "nit", name: "nit", label: "NIT", required: true }),
      createElement(ColombianDocumentInput, {
        id: "doc",
        name: "doc",
        typeName: "docType",
        label: "Documento",
        required: true,
      }),
      createElement(ColombianPhoneInput, {
        id: "phone",
        name: "phone",
        label: "Teléfono",
        required: true,
      }),
      createElement(ValidatedEmailInput, {
        id: "email",
        name: "email",
        label: "Correo",
        required: true,
      }),
      createElement(SocialUrlInput, {
        id: "ig",
        name: "ig",
        platform: "instagram",
        label: "Instagram",
        required: true,
      }),
      createElement(TitleCaseInput, {
        id: "name",
        name: "name",
        label: "Nombre",
        required: true,
      }),
      createElement(PasswordStrengthInput, {
        id: "pwd",
        name: "pwd",
        label: "Contraseña",
        required: true,
      }),
      createElement(OrderCodeInput, {
        id: "ord",
        name: "ord",
        label: "Código de pedido",
        required: true,
      }),
      createElement(OtpCodeInput, {
        id: "otp",
        name: "otp",
        label: "Código de verificación",
        required: true,
      }),
      createElement(DaneCombobox, {
        id: "dane",
        name: "dane",
        label: "Municipio",
        options: sampleDaneOptions,
        required: true,
      }),
    ];

    for (const element of controls) {
      const html = renderToStaticMarkup(element);
      expect(html).not.toContain('aria-invalid="true"');
      expect(html).not.toContain('role="alert"');
    }
  });

  it("links DurationInput valid preview and StrictIntegerInput suffix in aria-describedby", () => {
    const durationHtml = renderToStaticMarkup(
      createElement(DurationInput, {
        id: "dur-valid",
        name: "reservationMinutes",
        label: "Reserva de inventario",
        defaultValue: "120",
        description: "Tiempo de reserva.",
      }),
    );
    expect(durationHtml).toContain('id="dur-valid-valid"');
    expect(durationHtml).toContain('aria-describedby="dur-valid-hint dur-valid-valid"');
    expect(durationHtml).toContain('aria-label="Unidad de duración para Reserva de inventario"');

    const intHtml = renderToStaticMarkup(
      createElement(StrictIntegerInput, {
        id: "int-suffix",
        name: "days",
        label: "Promesa",
        defaultValue: "5",
        suffix: "días",
      }),
    );
    expect(intHtml).toContain('id="int-suffix-suffix"');
    expect(intHtml).not.toContain('id="int-suffix-suffix" aria-hidden="true"');
    expect(intHtml).toContain('aria-describedby="int-suffix-suffix"');
  });

  it("marks multi-select required DaneCombobox as non-required on the text input once options are selected", () => {
    const html = renderToStaticMarkup(
      createElement(DaneCombobox, {
        id: "zones",
        name: "daneCodes",
        label: "Municipios",
        options: sampleDaneOptions,
        multiple: true,
        required: true,
        defaultValues: ["11001"],
      }),
    );
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('name="daneCodes" value="11001"');
    expect(html).not.toMatch(/role="combobox"[^>]*\srequired(?:=""|\s|>)/);
  });

  it("renders OtpCodeInput without maxLength=1 so SMS autofill delivers all 6 digits", () => {
    const html = renderToStaticMarkup(
      createElement(OtpCodeInput, {
        id: "otp-autofill",
        name: "otp",
        label: "Código",
        required: true,
      }),
    );
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).not.toContain('maxLength="1"');
    expect(html).toContain('maxLength="6"');
  });

  it("renders BusinessHoursBuilder without nested buttons in legend or duplicate labels", () => {
    const html = renderToStaticMarkup(
      createElement(BusinessHoursBuilder, {
        id: "hours",
        name: "footerBusinessHours",
        label: "Horarios de atención",
        required: true,
      }),
    );
    expect(html).not.toMatch(/<legend[^>]*>(?:(?!<\/legend>)[\s\S])*<button/);
    expect(html).not.toContain('for="hours"');
    expect(html).toContain('id="hours-label"');
    expect(html).toContain('role="group" aria-labelledby="hours-label"');
  });

  it("renders PasswordStrengthInput toggle without conflicting aria-pressed", () => {
    const html = renderToStaticMarkup(
      createElement(PasswordStrengthInput, {
        id: "pwd-toggle",
        name: "password",
        label: "Contraseña",
        required: true,
      }),
    );
    expect(html).toContain("Mostrar contraseña");
    expect(html).not.toContain("aria-pressed=");
  });

  it("formats exceptional percentage bounds without exposing internal units", () => {
    const minimumHtml = renderToStaticMarkup(
      createElement(PercentageBpsInput, {
        id: "percentage-minimum",
        name: "percentageMinimum",
        label: "Porcentaje mínimo",
        defaultValue: "0",
        minBps: 10_001n,
      }),
    );
    const maximumHtml = renderToStaticMarkup(
      createElement(PercentageBpsInput, {
        id: "percentage-maximum",
        name: "percentageMaximum",
        label: "Porcentaje máximo",
        defaultValue: "0",
        maxBps: -1n,
      }),
    );

    expect(minimumHtml).toContain("100,01 %");
    expect(maximumHtml).toContain("-0,01 %");
    expect(`${minimumHtml}${maximumHtml}`).not.toMatch(/centavos|\bbps\b|puntos básicos/i);

    const aboveCopHtml = renderToStaticMarkup(
      createElement(CopCurrencyInput, {
        id: "cop-above-max",
        name: "copAboveMax",
        label: "Monto mínimo excepcional",
        defaultValue: "0",
        minCents: 9_223_372_036_854_775_907n,
      }),
    );
    expect(aboveCopHtml).toContain("$ 92.233.720.368.547.759,07");
    expect(aboveCopHtml).not.toContain("9223372036854775907");
  });
});
