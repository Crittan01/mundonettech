import { describe, expect, it } from "vitest";

import {
  DEFAULT_DURATION_MAX_MINUTES,
  DEFAULT_DURATION_MIN_MINUTES,
  MAX_INT8,
  durationQuantityInUnit,
  durationUnitForMinutes,
  formatCopCurrency,
  formatDurationPreview,
  formatPercentageBps,
  formatTimeOfDayMinutes,
  isCopCurrencyPasteValid,
  isPercentagePasteValid,
  isStrictIntegerPasteValid,
  normalizeStrictIntegerInput,
  normalizeTimeOfDayInput,
  parseCopCurrency,
  parseCopCurrencyDefaultValue,
  parseDuration,
  parseDurationDefaultValue,
  parsePercentageBps,
  parsePercentageBpsDefaultValue,
  parseStrictInteger,
  parseTimeOfDayDefaultValue,
  parseTimeOfDayMinutes,
  sanitizeCopCurrencyInput,
  sanitizePercentageInput,
  sanitizeStrictIntegerInput,
  sanitizeTimeOfDayInput,
  type NumericErrorCode,
  type NumericParseFailure,
  type NumericParseSuccess,
} from "../../apps/web/components/forms/numeric-utils";

function expectFailure(
  result: NumericParseSuccess | NumericParseFailure,
  code: NumericErrorCode,
): NumericParseFailure {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("Expected numeric parsing to fail.");
  expect(result.code).toBe(code);
  expect(result.serializedValue).toBe("");
  return result;
}

describe("CopCurrencyInput numeric utilities", () => {
  it("formats the serialized backend example without changing its exact value", () => {
    const initial = parseCopCurrencyDefaultValue("5237400");
    expect(initial).toEqual({ ok: true, serializedValue: "5237400", cents: 5_237_400n });
    expect(formatCopCurrency(5_237_400n)).toBe("$ 52.374");
    expect(formatCopCurrency(5_237_400n, false)).toBe("52.374");
    expect(parseCopCurrency("$ 52.374")).toEqual({
      ok: true,
      serializedValue: "5237400",
      cents: 5_237_400n,
    });
  });

  it.each([
    ["0", 0n, "0"],
    ["1", 100n, "100"],
    ["0,01", 1n, "1"],
    ["0,1", 10n, "10"],
    ["15,5", 1_550n, "1550"],
    ["1.234,56", 123_456n, "123456"],
    ["1234567,89", 123_456_789n, "123456789"],
    [",5", 50n, "50"],
    ["1,", 100n, "100"],
  ])("converts %s to exact integer cents", (input, cents, serializedValue) => {
    expect(parseCopCurrency(input)).toEqual({ ok: true, cents, serializedValue });
  });

  it("supports the complete non-negative INT8 range", () => {
    expect(parseCopCurrencyDefaultValue(MAX_INT8.toString())).toEqual({
      ok: true,
      serializedValue: MAX_INT8.toString(),
      cents: MAX_INT8,
    });
    expect(formatCopCurrency(MAX_INT8)).toBe("$ 92.233.720.368.547.758,07");
    expect(parseCopCurrency("92.233.720.368.547.758,07")).toEqual({
      ok: true,
      serializedValue: MAX_INT8.toString(),
      cents: MAX_INT8,
    });
    expectFailure(parseCopCurrencyDefaultValue((MAX_INT8 + 1n).toString()), "overflow");
    expectFailure(parseCopCurrency("92.233.720.368.547.758,08"), "overflow");
  });

  it("canonicalizes leading zeroes in serialized initial values", () => {
    expect(parseCopCurrencyDefaultValue("0005237400")).toEqual({
      ok: true,
      serializedValue: "5237400",
      cents: 5_237_400n,
    });
  });

  it.each([
    "-1",
    "+1",
    "1e3",
    "NaN",
    "1.2",
    "12.34",
    "1,234",
    "1,2,3",
    "1 234",
    "$ 1 $ 2",
    ",",
    "$",
  ])("rejects invalid or unsafe currency input: %s", (input) => {
    expectFailure(parseCopCurrency(input), input === "-1" ? "range" : "invalid");
  });

  it.each(["-1", "52374.00", "52,374", "14:00", "abc"])(
    "rejects an invalid serialized initial value: %s",
    (input) => {
      expectFailure(parseCopCurrencyDefaultValue(input), input === "-1" ? "range" : "invalid");
    },
  );

  it("allows empty input only when the field is optional", () => {
    expect(parseCopCurrency("", { optional: true })).toEqual({
      ok: true,
      serializedValue: "",
      cents: null,
    });
    expectFailure(parseCopCurrency(""), "required");
    expectFailure(parseCopCurrency("   "), "required");
    expectFailure(parseCopCurrencyDefaultValue(null), "required");
    expect(parseCopCurrencyDefaultValue(undefined, { optional: true })).toEqual({
      ok: true,
      serializedValue: "",
      cents: null,
    });
  });

  it("sanitizes defensive onChange input without using floating point arithmetic", () => {
    expect(sanitizeCopCurrencyInput(" $ 1.234,567abc")).toBe("1234,56");
    expect(sanitizeCopCurrencyInput("1.2,3.4")).toBe("1.2,34");
    expect(sanitizeCopCurrencyInput("1,2,3")).toBe("1,23");
    expect(sanitizeCopCurrencyInput("1e3")).toBe("13");
  });

  it("accepts valid pasted values and rejects malformed or overflowing paste", () => {
    expect(isCopCurrencyPasteValid("$ 1.234,56")).toBe(true);
    expect(isCopCurrencyPasteValid("15,5")).toBe(true);
    expect(isCopCurrencyPasteValid("15,567")).toBe(false);
    expect(isCopCurrencyPasteValid("abc")).toBe(false);
    expect(isCopCurrencyPasteValid("1.2")).toBe(false);
    expect(isCopCurrencyPasteValid("92.233.720.368.547.758,08")).toBe(false);
  });

  it("uses clear user-facing errors without exposing backend units", () => {
    const invalid = expectFailure(parseCopCurrency("1,234"), "invalid");
    const overflow = expectFailure(parseCopCurrency("92.233.720.368.547.758,08"), "overflow");
    expect(invalid.error).not.toMatch(/centavos/i);
    expect(overflow.error).not.toMatch(/centavos/i);
  });

  it("rejects formatting values outside the backend domain", () => {
    expect(() => formatCopCurrency(-1n)).toThrow(RangeError);
    expect(() => formatCopCurrency(MAX_INT8 + 1n)).toThrow(RangeError);
  });
});

describe("PercentageBpsInput numeric utilities", () => {
  it.each([
    ["0", 0n, "0"],
    ["15,5", 1_550n, "1550"],
    ["15,50", 1_550n, "1550"],
    ["0,01", 1n, "1"],
    ["0,1", 10n, "10"],
    ["99,99", 9_999n, "9999"],
    ["100", 10_000n, "10000"],
    ["100,00", 10_000n, "10000"],
    ["15,5 %", 1_550n, "1550"],
  ])("serializes %s as exact integer basis points", (input, bps, serializedValue) => {
    expect(parsePercentageBps(input)).toEqual({ ok: true, bps, serializedValue });
  });

  it("formats serialized defaults as human percentages", () => {
    expect(parsePercentageBpsDefaultValue("1550")).toEqual({
      ok: true,
      serializedValue: "1550",
      bps: 1_550n,
    });
    expect(formatPercentageBps(1_550n)).toBe("15,5 %");
    expect(formatPercentageBps(1n)).toBe("0,01 %");
    expect(formatPercentageBps(10n)).toBe("0,1 %");
    expect(formatPercentageBps(10_000n)).toBe("100 %");
    expect(formatPercentageBps(0n, false)).toBe("0");
  });

  it.each(["-0,01", "100,01", "101", "1000", "999999999999999999999999"])(
    "rejects percentages outside 0..100: %s",
    (input) => {
      expectFailure(parsePercentageBps(input), "range");
    },
  );

  it.each(["15.5", "1e2", "+15", "15,555", "15,5,0", "abc", "%", ","])(
    "rejects malformed percentage input: %s",
    (input) => {
      expectFailure(parsePercentageBps(input), "invalid");
    },
  );

  it("validates serialized initial values independently from visible input", () => {
    expect(parsePercentageBpsDefaultValue("0001550")).toEqual({
      ok: true,
      serializedValue: "1550",
      bps: 1_550n,
    });
    expectFailure(parsePercentageBpsDefaultValue("10001"), "range");
    expectFailure(parsePercentageBpsDefaultValue("15,5"), "invalid");
    expectFailure(parsePercentageBpsDefaultValue("-1"), "range");
  });

  it("allows empty only for optional fields", () => {
    expectFailure(parsePercentageBps(""), "required");
    expect(parsePercentageBps("", { optional: true })).toEqual({
      ok: true,
      serializedValue: "",
      bps: null,
    });
    expect(parsePercentageBpsDefaultValue(null, { optional: true })).toEqual({
      ok: true,
      serializedValue: "",
      bps: null,
    });
  });

  it("sanitizes and validates paste defensively", () => {
    expect(sanitizePercentageInput("15,567 %abc")).toBe("15,56");
    expect(sanitizePercentageInput("1e2")).toBe("12");
    expect(sanitizePercentageInput("1,2,3")).toBe("1,23");
    expect(isPercentagePasteValid("15,5 %")).toBe(true);
    expect(isPercentagePasteValid("100,01")).toBe(false);
    expect(isPercentagePasteValid("15.5")).toBe(false);
    expect(isPercentagePasteValid("abc")).toBe(false);
  });

  it("does not expose backend terminology in validation errors", () => {
    const result = expectFailure(parsePercentageBps("101"), "range");
    expect(result.error).not.toMatch(/bps|puntos básicos/i);
  });

  it("rejects invalid values passed to the formatter", () => {
    expect(() => formatPercentageBps(-1n)).toThrow(RangeError);
    expect(() => formatPercentageBps(10_001n)).toThrow(RangeError);
  });
});

describe("TimeOfDayMinutesInput numeric utilities", () => {
  it.each([
    ["00:00", 0],
    ["00:01", 1],
    ["09:30", 570],
    ["14:00", 840],
    ["23:59", 1_439],
  ])("converts %s to exact minutes", (input, minutes) => {
    expect(parseTimeOfDayMinutes(input)).toEqual({
      ok: true,
      serializedValue: String(minutes),
      minutes,
    });
  });

  it("formats and parses serialized initial values", () => {
    expect(parseTimeOfDayDefaultValue("840")).toEqual({
      ok: true,
      serializedValue: "840",
      minutes: 840,
    });
    expect(formatTimeOfDayMinutes(840)).toBe("14:00");
    expect(formatTimeOfDayMinutes(0)).toBe("00:00");
    expect(formatTimeOfDayMinutes(1_439)).toBe("23:59");
    expect(parseTimeOfDayDefaultValue("0000")).toEqual({
      ok: true,
      serializedValue: "0",
      minutes: 0,
    });
  });

  it.each(["24:00", "23:60", "99:99"])("rejects impossible times: %s", (input) => {
    expectFailure(parseTimeOfDayMinutes(input), "range");
  });

  it.each(["9:05", "14:0", "1400", "14", "14:00:00", "ab:cd", "-1:00"])(
    "rejects malformed visible times: %s",
    (input) => {
      expectFailure(parseTimeOfDayMinutes(input), "invalid");
    },
  );

  it("rejects invalid serialized defaults, including values after 23:59", () => {
    expectFailure(parseTimeOfDayDefaultValue("1440"), "range");
    expectFailure(parseTimeOfDayDefaultValue("999999999999999999"), "range");
    expectFailure(parseTimeOfDayDefaultValue("14:00"), "invalid");
    expectFailure(parseTimeOfDayDefaultValue("-1"), "invalid");
  });

  it("normalizes useful complete shorthand only when editing finishes", () => {
    expect(normalizeTimeOfDayInput("9:05")).toBe("09:05");
    expect(normalizeTimeOfDayInput("9:5")).toBe("09:05");
    expect(normalizeTimeOfDayInput("940")).toBe("09:40");
    expect(normalizeTimeOfDayInput("1400")).toBe("14:00");
    expect(normalizeTimeOfDayInput("14")).toBe("14");
    expect(sanitizeTimeOfDayInput("1a4:0b0:xx")).toBe("14:00");
  });

  it("handles empty and invalid formatter boundaries", () => {
    expectFailure(parseTimeOfDayMinutes(""), "required");
    expect(parseTimeOfDayMinutes("", { optional: true })).toEqual({
      ok: true,
      serializedValue: "",
      minutes: null,
    });
    expect(parseTimeOfDayDefaultValue(null, { optional: true })).toEqual({
      ok: true,
      serializedValue: "",
      minutes: null,
    });
    expect(() => formatTimeOfDayMinutes(-1)).toThrow(RangeError);
    expect(() => formatTimeOfDayMinutes(1_440)).toThrow(RangeError);
    expect(() => formatTimeOfDayMinutes(1.5)).toThrow(RangeError);
  });
});

describe("DurationInput numeric utilities", () => {
  it("uses the U1 defaults of 5 through 10080 total minutes", () => {
    expect(DEFAULT_DURATION_MIN_MINUTES).toBe(5);
    expect(DEFAULT_DURATION_MAX_MINUTES).toBe(10_080);
    expectFailure(parseDuration("4", "minutes"), "range");
    expect(parseDuration("5", "minutes")).toMatchObject({ ok: true, serializedValue: "5" });
    expect(parseDuration("7", "days")).toMatchObject({ ok: true, serializedValue: "10080" });
    expectFailure(parseDuration("10081", "minutes"), "range");
    expectFailure(parseDuration("8", "days"), "range");
  });

  it.each([
    ["30", "minutes", "30"],
    ["2", "hours", "120"],
    ["1", "days", "1440"],
    ["0002", "hours", "120"],
  ] as const)("converts %s %s without precision loss", (quantity, unit, serializedValue) => {
    const result = parseDuration(quantity, unit);
    expect(result).toMatchObject({ ok: true, serializedValue, minutes: BigInt(serializedValue) });
  });

  it.each(["1.5", "1,5", "-1", "+1", "1e2", "abc"])(
    "rejects non-strict duration quantities: %s",
    (quantity) => {
      expectFailure(parseDuration(quantity, "hours"), "invalid");
    },
  );

  it("validates optional empty values and custom zero-based bounds", () => {
    expectFailure(parseDuration("", "minutes"), "required");
    expect(parseDuration("", "hours", { optional: true })).toEqual({
      ok: true,
      serializedValue: "",
      minutes: null,
      preview: "",
    });
    expect(parseDuration("0", "minutes", { minMinutes: 0, maxMinutes: 60 })).toMatchObject({
      ok: true,
      serializedValue: "0",
      minutes: 0n,
    });
  });

  it("validates serialized defaults and chooses lossless display units", () => {
    expect(parseDurationDefaultValue("120")).toMatchObject({ ok: true, minutes: 120n });
    expect(parseDurationDefaultValue("1440")).toMatchObject({ ok: true, minutes: 1_440n });
    expectFailure(parseDurationDefaultValue("4"), "range");
    expectFailure(parseDurationDefaultValue("10081"), "range");
    expectFailure(parseDurationDefaultValue("1.5"), "invalid");
    expect(durationUnitForMinutes(1_440n)).toBe("days");
    expect(durationUnitForMinutes(120n)).toBe("hours");
    expect(durationUnitForMinutes(90n)).toBe("minutes");
    expect(durationUnitForMinutes(0n)).toBe("minutes");
  });

  it("makes divisibility explicit when changing units", () => {
    expect(durationQuantityInUnit(120n, "hours")).toBe("2");
    expect(durationQuantityInUnit(2_880n, "days")).toBe("2");
    expect(durationQuantityInUnit(90n, "minutes")).toBe("90");
    expect(durationQuantityInUnit(90n, "hours")).toBeNull();
    expect(durationQuantityInUnit(90n, "days")).toBeNull();
  });

  it("renders an equivalent human preview with correct singular and plural forms", () => {
    expect(formatDurationPreview(5n)).toBe("Equivale a 5 minutos.");
    expect(formatDurationPreview(60n)).toBe("Equivale a 1 hora.");
    expect(formatDurationPreview(90n)).toBe("Equivale a 1 hora y 30 minutos.");
    expect(formatDurationPreview(1_500n)).toBe("Equivale a 1 día y 1 hora.");
    expect(formatDurationPreview(1_501n)).toBe("Equivale a 1 día, 1 hora y 1 minuto.");
  });

  it("rejects unsafe bounds and negative formatter inputs", () => {
    expect(() => parseDuration("1", "hours", { minMinutes: -1 })).toThrow(RangeError);
    expect(() => parseDuration("1", "hours", { minMinutes: 10, maxMinutes: 5 })).toThrow(
      RangeError,
    );
    expect(() => parseDuration("1", "hours", { maxMinutes: Number.MAX_SAFE_INTEGER + 1 })).toThrow(
      RangeError,
    );
    expect(() => formatDurationPreview(-1n)).toThrow(RangeError);
    expect(() => durationUnitForMinutes(-1n)).toThrow(RangeError);
    expect(() => durationQuantityInUnit(-1n, "minutes")).toThrow(RangeError);
  });

  it("rejects enormous quantities through bounds without numeric coercion", () => {
    expectFailure(parseDuration("9007199254740993", "days"), "range");
  });
});

describe("StrictIntegerInput numeric utilities", () => {
  it.each([
    ["0", 0],
    ["5", 5],
    ["00042", 42],
    ["9007199254740991", Number.MAX_SAFE_INTEGER],
  ])("accepts safe integer %s and normalizes its serialization", (input, integer) => {
    expect(parseStrictInteger(input)).toEqual({
      ok: true,
      serializedValue: String(integer),
      integer,
    });
  });

  it("enforces inclusive minimum and maximum bounds", () => {
    expect(parseStrictInteger("5", { min: 5, max: 10 })).toMatchObject({ ok: true, integer: 5 });
    expect(parseStrictInteger("10", { min: 5, max: 10 })).toMatchObject({ ok: true, integer: 10 });
    expectFailure(parseStrictInteger("4", { min: 5, max: 10 }), "range");
    expectFailure(parseStrictInteger("11", { min: 5, max: 10 }), "range");
    expectFailure(parseStrictInteger("9007199254740992"), "range");
    expect(
      parseStrictInteger("-9007199254740991", {
        min: Number.MIN_SAFE_INTEGER,
        allowNegative: true,
      }),
    ).toEqual({
      ok: true,
      serializedValue: "-9007199254740991",
      integer: Number.MIN_SAFE_INTEGER,
    });
    expectFailure(
      parseStrictInteger("-9007199254740992", {
        min: Number.MIN_SAFE_INTEGER,
        allowNegative: true,
      }),
      "range",
    );
  });

  it.each([
    "e",
    "1e3",
    "+1",
    "-1",
    "1.0",
    "1,0",
    "abc",
    " 1 2",
    "--1",
    "١٢٣",
    "１２３",
    "1\u00002",
    "1\n2",
  ])("rejects forbidden characters and non-integers: %s", (input) => {
    expectFailure(parseStrictInteger(input), "invalid");
  });

  it("rejects bare minus even when negative numbers are allowed and formats duration extremes", () => {
    expectFailure(parseStrictInteger("-", { min: -10, allowNegative: true }), "invalid");
    expect(formatDurationPreview(0n)).toBe("Equivale a 0 minutos.");
    expect(formatDurationPreview(1_440_000n)).toBe("Equivale a 1.000 días.");
  });

  it("supports negative integers only when enabled and included in bounds", () => {
    expect(parseStrictInteger("-5", { allowNegative: true })).toEqual({
      ok: true,
      serializedValue: "-5",
      integer: -5,
    });
    expect(parseStrictInteger("-1", { allowNegative: true, max: -1 })).toEqual({
      ok: true,
      serializedValue: "-1",
      integer: -1,
    });
    expect(parseStrictInteger("-5", { min: -10, max: 10, allowNegative: true })).toEqual({
      ok: true,
      serializedValue: "-5",
      integer: -5,
    });
    expect(parseStrictInteger("-0", { min: -10, max: 10, allowNegative: true })).toEqual({
      ok: true,
      serializedValue: "0",
      integer: 0,
    });
    expectFailure(parseStrictInteger("-5", { min: -10, max: 10 }), "invalid");
    expectFailure(parseStrictInteger("-11", { min: -10, max: 10, allowNegative: true }), "range");
  });

  it("allows empty only for optional fields", () => {
    expectFailure(parseStrictInteger(""), "required");
    expect(parseStrictInteger("", { optional: true })).toEqual({
      ok: true,
      serializedValue: "",
      integer: null,
    });
  });

  it("sanitizes and normalizes visible input defensively", () => {
    expect(sanitizeStrictIntegerInput("1e2")).toBe("12");
    expect(sanitizeStrictIntegerInput("1-2", true)).toBe("12");
    expect(sanitizeStrictIntegerInput("-a1b2", true)).toBe("-12");
    expect(sanitizeStrictIntegerInput("--12", true)).toBe("-12");
    expect(sanitizeStrictIntegerInput("-12", false)).toBe("12");
    expect(normalizeStrictIntegerInput("00042")).toBe("42");
    expect(normalizeStrictIntegerInput("-00042", { min: -100, allowNegative: true })).toBe("-42");
    expect(normalizeStrictIntegerInput("4", { min: 5 })).toBe("4");
  });

  it("validates pasted input against syntax and bounds", () => {
    expect(isStrictIntegerPasteValid("10", { min: 5, max: 10 })).toBe(true);
    expect(isStrictIntegerPasteValid("11", { min: 5, max: 10 })).toBe(false);
    expect(isStrictIntegerPasteValid("4", { min: 5, max: 10 })).toBe(false);
    expect(isStrictIntegerPasteValid("10.5", { min: 5, max: 10 })).toBe(false);
    expect(isStrictIntegerPasteValid("-5", { min: -10, max: 10, allowNegative: true })).toBe(true);
    expect(isStrictIntegerPasteValid("-5", { min: -10, max: 10 })).toBe(false);
  });

  it("rejects unsafe or contradictory bounds", () => {
    expect(() => parseStrictInteger("1", { min: 2, max: 1 })).toThrow(RangeError);
    expect(() => parseStrictInteger("1", { min: 0.5 })).toThrow(RangeError);
    expect(() => parseStrictInteger("1", { max: Number.MAX_SAFE_INTEGER + 1 })).toThrow(RangeError);
  });
});
