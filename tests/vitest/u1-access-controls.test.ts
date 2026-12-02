import {
  createElement,
  type ChangeEvent,
  type ClipboardEvent,
  type ComponentProps,
  type DragEvent,
  type InputEvent,
  type KeyboardEvent,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { storeConfig } from "../../config/dist/store.config.js";

const accessInputHarness = vi.hoisted(() => ({
  inputs: [] as ComponentProps<"input">[],
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: ComponentProps<"input">) => {
    accessInputHarness.inputs.push(props);
    return null;
  },
}));

import {
  DEFAULT_ORDER_CODE_PREFIX,
  DEFAULT_PASSWORD_MIN_LENGTH,
  OTP_LENGTH,
  PASSWORD_MAX_LENGTH,
  buildOrderCodePattern,
  distributeOtpDigits,
  emptyOtpDigits,
  evaluatePasswordStrength,
  isOrderCodeTextAllowed,
  isPartialOrderCodeInput,
  isValidOrderCode,
  navigateOtp,
  normalizeOrderCodeInput,
  sanitizeOrderCodeInput,
  sanitizeOtpInput,
  serializeOtpDigits,
  validateOrderCode,
  validateOtpCode,
  validateOtpDigits,
  validatePassword,
  type AccessErrorCode,
  type AccessValidationResult,
  type OtpDigits,
  type PasswordCriterionKey,
} from "../../apps/web/components/forms/access-utils";
import { OtpCodeInput } from "../../apps/web/components/forms/access-inputs";

function fakeInput(value = ""): HTMLInputElement {
  return {
    value,
    selectionStart: value.length,
    selectionEnd: value.length,
  } as unknown as HTMLInputElement;
}

function keyEvent(key: string): KeyboardEvent<HTMLInputElement> {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent<HTMLInputElement>;
}

function beforeInputEvent(data: string | null): InputEvent<HTMLInputElement> {
  return {
    nativeEvent: { data },
    preventDefault: vi.fn(),
  } as unknown as InputEvent<HTMLInputElement>;
}

function changeEvent(value: string): ChangeEvent<HTMLInputElement> {
  const input = fakeInput(value);
  return { target: input, currentTarget: input } as unknown as ChangeEvent<HTMLInputElement>;
}

function pasteEvent(text: string): ClipboardEvent<HTMLInputElement> {
  return {
    currentTarget: fakeInput(),
    clipboardData: { getData: () => text },
    preventDefault: vi.fn(),
  } as unknown as ClipboardEvent<HTMLInputElement>;
}

function dropEvent(text: string): DragEvent<HTMLInputElement> {
  return {
    currentTarget: fakeInput(),
    dataTransfer: { getData: () => text },
    preventDefault: vi.fn(),
  } as unknown as DragEvent<HTMLInputElement>;
}

function expectFailure(result: AccessValidationResult, code: AccessErrorCode): void {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("Expected access validation to fail.");
  expect(result.code).toBe(code);
  expect(result.serializedValue).toBe("");
  expect(result.error.length).toBeGreaterThan(0);
}

function criterion(password: string, key: PasswordCriterionKey, minLength?: number): boolean {
  const result = evaluatePasswordStrength(password, minLength);
  const matched = result.criteria.find((item) => item.key === key);
  if (!matched) throw new Error(`Missing password criterion: ${key}`);
  return matched.met;
}

const completeDigits: OtpDigits = ["1", "2", "3", "4", "5", "6"];

describe("PasswordStrengthInput utilities", () => {
  it("uses twelve characters by default and exposes all five criteria", () => {
    expect(DEFAULT_PASSWORD_MIN_LENGTH).toBe(12);
    const strength = evaluatePasswordStrength("ClaveSegura1!");
    expect(strength.isStrong).toBe(true);
    expect(strength.criteria.map((item) => item.key)).toEqual([
      "length",
      "uppercase",
      "lowercase",
      "number",
      "symbol",
    ]);
    expect(strength.criteria.every((item) => item.met)).toBe(true);
    expect(validatePassword("ClaveSegura1!")).toEqual({
      ok: true,
      serializedValue: "ClaveSegura1!",
    });
  });

  it("supports a custom minimum length at its exact boundary", () => {
    expect(evaluatePasswordStrength("Aa1!aaaa", 8).isStrong).toBe(true);
    expect(evaluatePasswordStrength("Aa1!aaa", 8).isStrong).toBe(false);
    expect(criterion("Aa1!aaa", "length", 8)).toBe(false);
    expect(validatePassword("Aa1!aaaa", { minLength: 8 })).toEqual({
      ok: true,
      serializedValue: "Aa1!aaaa",
    });
  });

  it.each([
    ["length", "Aa1!"],
    ["uppercase", "aa1!aaaaaaaa"],
    ["lowercase", "AA1!AAAAAAAA"],
    ["number", "Aa!aaaaaaaaa"],
    ["symbol", "Aa1aaaaaaaaa"],
  ] as const)("does not confirm strength when %s is missing", (key, password) => {
    const strength = evaluatePasswordStrength(password);
    expect(strength.isStrong).toBe(false);
    expect(criterion(password, key)).toBe(false);
    expectFailure(validatePassword(password), "incomplete");
  });

  it("matches backend ASCII uppercase/lowercase/digit policy so accented-only passwords are not shown green", () => {
    expect(criterion("Árbol123456!", "uppercase")).toBe(false);
    expect(evaluatePasswordStrength("Árbol123456!").isStrong).toBe(false);
    expect(criterion("áéíóú123456A!", "lowercase")).toBe(false);
    expect(criterion("Aa١!aaaaaaaa", "number")).toBe(false);
    expect(evaluatePasswordStrength("ArbolÑ123456!").isStrong).toBe(true);
  });

  it("does not treat whitespace alone as a symbol", () => {
    expect(criterion("Aa1 aaaaaaaa", "symbol")).toBe(false);
    expect(evaluatePasswordStrength("Aa1 aaaaaaaa").isStrong).toBe(false);
    expect(criterion("Aa1_aaaaaaaa", "symbol")).toBe(true);
  });

  it("requires a nonempty password unless the field is optional", () => {
    expectFailure(validatePassword(""), "required");
    expect(validatePassword("", { optional: true })).toEqual({ ok: true, serializedValue: "" });
    expect(evaluatePasswordStrength("").isStrong).toBe(false);
  });

  it("enforces the backend maximum even for an otherwise strong password", () => {
    const maximum = `Aa1!${"a".repeat(124)}`;
    expect(maximum).toHaveLength(PASSWORD_MAX_LENGTH);
    expect(validatePassword(maximum)).toEqual({ ok: true, serializedValue: maximum });
    expectFailure(validatePassword(`Aa1!${"a".repeat(125)}`), "invalid");
  });

  it.each([0, -1, 1.5, 129, Number.MAX_SAFE_INTEGER])(
    "rejects an invalid configured minimum length: %s",
    (minLength) => {
      expect(() => evaluatePasswordStrength("ClaveSegura1!", minLength)).toThrow(RangeError);
    },
  );
});

describe("OrderCodeInput utilities", () => {
  it.each([
    ["m", "M"],
    ["mn", "MN"],
    ["mnt", "MNT"],
    ["mnt-", "MNT-"],
    ["mnt2", "MNT-2"],
    ["mnt202", "MNT-202"],
    ["mnt2026", "MNT-2026"],
    ["mnt2026-", "MNT-2026-"],
    ["mnt20260", "MNT-2026-0"],
    ["mnt20260001", "MNT-2026-0001"],
    [" MNT 2026 0001 ", "MNT-2026-0001"],
    ["MNT--2026--0001", "MNT-2026-0001"],
  ])("normalizes partial or pasted input %s without losing progress", (input, normalized) => {
    expect(normalizeOrderCodeInput(input)).toBe(normalized);
  });

  it("preserves excess digits beyond twelve for an inline error instead of destructively truncating them", () => {
    expect(normalizeOrderCodeInput("mnt20261234567890123")).toBe("MNT-2026-1234567890123");
    expectFailure(validateOrderCode("mnt20261234567890123"), "invalid");
  });

  it("sanitizes defensive onChange input and uppercases it", () => {
    expect(sanitizeOrderCodeInput(" mnt_2026@0001 ")).toBe("MNT20260001");
    expect(normalizeOrderCodeInput(" mnt_2026@0001 ")).toBe("MNT-2026-0001");
  });

  it.each([
    "MNT-2026-0001",
    "MNT-0000-0000",
    "MNT-9999-9999",
    "MNT-2026-10000",
    "MNT-2026-999999",
    "MNT-2026-123456789012",
  ])("accepts four-digit year and 4..12 sequence digits: %s", (code) => {
    expect(isValidOrderCode(code)).toBe(true);
    expect(validateOrderCode(code)).toEqual({ ok: true, serializedValue: code });
  });

  it("normalizes a valid lowercase compact code before serializing", () => {
    expect(validateOrderCode("mnt20260001")).toEqual({
      ok: true,
      serializedValue: "MNT-2026-0001",
    });
  });

  it.each([
    "ABC-2026-0001",
    "MNT-202-0001",
    "MNT-202-00001",
    "MNT-20260-001",
    "MNT-20260-0001",
    "MNT-2026-001",
    "MNT-2026-1234567890123",
    "MNT-2026-000A",
    "MNT--0001",
    "2026-0001",
    "MNTT20260001",
  ])("rejects an exact-pattern violation: %s", (code) => {
    expect(isValidOrderCode(code)).toBe(false);
    expectFailure(validateOrderCode(code), "invalid");
  });

  it("derives the default prefix from storeConfig and supports custom prefixes and padding", () => {
    expect(DEFAULT_ORDER_CODE_PREFIX).toBe(storeConfig.orderNumber.prefix);
    expect(buildOrderCodePattern({ prefix: "PED", sequenceLength: 6 })).toBe(
      "PED-[0-9]{4}-[0-9]{6,12}",
    );
    expect(normalizeOrderCodeInput("ped2026000042", { prefix: "PED", sequenceLength: 6 })).toBe(
      "PED-2026-000042",
    );
    expect(validateOrderCode("ped-2026-000042", { prefix: "PED", sequenceLength: 6 })).toEqual({
      ok: true,
      serializedValue: "PED-2026-000042",
    });
    expect(isPartialOrderCodeInput("PED-2026-00004", { prefix: "PED", sequenceLength: 6 })).toBe(
      true,
    );
    expectFailure(validateOrderCode("MNT-2026-0001", { prefix: "PED" }), "invalid");
  });

  it.each([
    "",
    "M",
    "MN",
    "MNT",
    "MNT-",
    "MNT-2",
    "MNT-2026",
    "MNT-2026-",
    "MNT-2026-0001",
    "MNT-2026-10000",
    "MNT-2026-123456789012",
  ])("recognizes non-destructive partial input: %s", (value) => {
    expect(isPartialOrderCodeInput(value)).toBe(true);
  });

  it.each(["X", "MN-", "MNT-A", "MNT-2026-1234567890123", "2026"])(
    "rejects impossible partial input: %s",
    (value) => {
      expect(isPartialOrderCodeInput(value)).toBe(false);
    },
  );

  it("allows paste characters that can be normalized and rejects impossible symbols", () => {
    expect(isOrderCodeTextAllowed("mnt 2026-0001")).toBe(true);
    expect(isOrderCodeTextAllowed("MNT_2026_0001")).toBe(false);
    expect(isOrderCodeTextAllowed("MNT@2026")).toBe(false);
  });

  it("allows empty only for an optional field", () => {
    expectFailure(validateOrderCode(""), "required");
    expect(validateOrderCode("", { optional: true })).toEqual({ ok: true, serializedValue: "" });
  });
});

describe("OtpCodeInput utilities", () => {
  it("sanitizes pasted formatting and accepts only six ASCII digits", () => {
    expect(OTP_LENGTH).toBe(6);
    expect(sanitizeOtpInput("12 34-56")).toBe("123456");
    expect(sanitizeOtpInput("1a2b3c4d5e6")).toBe("123456");
    expect(validateOtpCode("123456")).toEqual({ ok: true, serializedValue: "123456" });
    expect(validateOtpCode("000000")).toEqual({ ok: true, serializedValue: "000000" });
  });

  it.each(["12345", "1234567", "12A456", "１２３４５６", "12 456", "-12345"])(
    "rejects an invalid OTP length or character set: %s",
    (code) => {
      expectFailure(validateOtpCode(code), "invalid");
    },
  );

  it("handles required and optional empty values", () => {
    expectFailure(validateOtpCode(""), "required");
    expect(validateOtpCode("", { optional: true })).toEqual({ ok: true, serializedValue: "" });
    expectFailure(validateOtpDigits(emptyOtpDigits()), "required");
    expect(validateOtpDigits(emptyOtpDigits(), { optional: true })).toEqual({
      ok: true,
      serializedValue: "",
    });
  });

  it("serializes only a complete six-cell value", () => {
    expect(serializeOtpDigits(completeDigits)).toBe("123456");
    expect(serializeOtpDigits(["1", "2", "", "4", "5", "6"])).toBe("");
    expectFailure(validateOtpDigits(["1", "2", "", "", "", ""]), "incomplete");
    expectFailure(validateOtpDigits(["1", "2", "", "", "", ""], { optional: true }), "incomplete");
  });

  it("distributes a complete paste in one operation from any cell", () => {
    const result = distributeOtpDigits(emptyOtpDigits(), "12 34-56", 3);
    expect(result.digits).toEqual(completeDigits);
    expect(result.serializedValue).toBe("123456");
    expect(result.focusIndex).toBe(5);
  });

  it("advances automatically after one typed digit", () => {
    const result = distributeOtpDigits(emptyOtpDigits(), "1", 0);
    expect(result.digits).toEqual(["1", "", "", "", "", ""]);
    expect(result.focusIndex).toBe(1);
    expect(result.serializedValue).toBe("");
  });

  it("keeps focus on the last cell after typing its digit", () => {
    const current: OtpDigits = ["1", "2", "3", "4", "5", ""];
    const result = distributeOtpDigits(current, "6", 5);
    expect(result.digits).toEqual(completeDigits);
    expect(result.focusIndex).toBe(5);
    expect(result.serializedValue).toBe("123456");
  });

  it("distributes partial paste from the active cell without changing unrelated cells", () => {
    const current: OtpDigits = ["9", "9", "9", "9", "9", "9"];
    const result = distributeOtpDigits(current, "12", 2);
    expect(result.digits).toEqual(["9", "9", "1", "2", "9", "9"]);
    expect(result.focusIndex).toBe(4);
  });

  it("bounds partial paste by the remaining cells and complete paste by six digits", () => {
    expect(distributeOtpDigits(emptyOtpDigits(), "12", 5).digits).toEqual([
      "",
      "",
      "",
      "",
      "",
      "1",
    ]);
    expect(distributeOtpDigits(emptyOtpDigits(), "123456789").digits).toEqual(completeDigits);
  });

  it("does not alter cells or focus for input without digits", () => {
    const result = distributeOtpDigits(completeDigits, "abc", 2);
    expect(result.digits).toEqual(completeDigits);
    expect(result.focusIndex).toBe(2);
    expect(result.serializedValue).toBe("123456");
  });

  it.each([-1, 6, 1.5])("rejects an invalid distribution start index: %s", (index) => {
    expect(() => distributeOtpDigits(emptyOtpDigits(), "1", index)).toThrow(RangeError);
  });

  it("clears the current cell on Backspace without moving focus", () => {
    const result = navigateOtp(completeDigits, "Backspace", 2);
    expect(result.digits).toEqual(["1", "2", "", "4", "5", "6"]);
    expect(result.focusIndex).toBe(2);
    expect(result.handled).toBe(true);
    expect(result.changed).toBe(true);
  });

  it("moves backward and clears the previous cell when Backspace finds an empty cell", () => {
    const current: OtpDigits = ["1", "2", "", "4", "5", "6"];
    const result = navigateOtp(current, "Backspace", 2);
    expect(result.digits).toEqual(["1", "", "", "4", "5", "6"]);
    expect(result.focusIndex).toBe(1);
    expect(result.handled).toBe(true);
    expect(result.changed).toBe(true);
  });

  it("handles Backspace safely in an empty first cell", () => {
    const result = navigateOtp(emptyOtpDigits(), "Backspace", 0);
    expect(result.digits).toEqual(emptyOtpDigits());
    expect(result.focusIndex).toBe(0);
    expect(result.handled).toBe(true);
    expect(result.changed).toBe(false);
  });

  it("supports Delete and leaves focus in place", () => {
    const result = navigateOtp(completeDigits, "Delete", 4);
    expect(result.digits).toEqual(["1", "2", "3", "4", "", "6"]);
    expect(result.focusIndex).toBe(4);
    expect(result.changed).toBe(true);
  });

  it.each([
    ["ArrowLeft", 0, 0],
    ["ArrowLeft", 3, 2],
    ["ArrowUp", 3, 2],
    ["ArrowRight", 5, 5],
    ["ArrowRight", 2, 3],
    ["ArrowDown", 2, 3],
    ["Home", 4, 0],
    ["End", 1, 5],
  ] as const)("maps %s at cell %s to focus %s", (key, index, focusIndex) => {
    const result = navigateOtp(completeDigits, key, index);
    expect(result.focusIndex).toBe(focusIndex);
    expect(result.handled).toBe(true);
    expect(result.changed).toBe(false);
    expect(result.digits).toEqual(completeDigits);
  });

  it("leaves ordinary digit entry to onChange and does not mutate source arrays", () => {
    const original: OtpDigits = ["1", "2", "", "", "", ""];
    const result = navigateOtp(original, "1", 2);
    expect(result.handled).toBe(false);
    expect(result.changed).toBe(false);
    navigateOtp(original, "Backspace", 1);
    expect(original).toEqual(["1", "2", "", "", "", ""]);
  });

  it.each([-1, 6, 2.5])("rejects an invalid navigation index: %s", (index) => {
    expect(() => navigateOtp(completeDigits, "Backspace", index)).toThrow(RangeError);
  });
});

describe("OtpCodeInput defensive events", () => {
  function renderOtp() {
    const onValueChange = vi.fn();
    accessInputHarness.inputs.length = 0;
    renderToStaticMarkup(
      createElement(OtpCodeInput, {
        id: "otp-events",
        name: "code",
        label: "Código",
        required: true,
        onValueChange,
      }),
    );
    expect(accessInputHarness.inputs).toHaveLength(OTP_LENGTH);
    const first = accessInputHarness.inputs[0];
    if (!first) throw new Error("Expected the first OTP input.");
    return { first, onValueChange };
  }

  it("accepts ASCII digits and distributes valid change, paste and drop input", () => {
    const { first, onValueChange } = renderOtp();
    for (const input of accessInputHarness.inputs) {
      expect(input.type).toBe("text");
      expect(input.inputMode).toBe("numeric");
      expect(input.onChange).toBeTypeOf("function");
      expect(input.onKeyDown).toBeTypeOf("function");
      expect(input.onBeforeInput).toBeTypeOf("function");
      expect(input.onPaste).toBeTypeOf("function");
      expect(input.onDrop).toBeTypeOf("function");
    }

    const validKey = keyEvent("7");
    first.onKeyDown?.(validKey);
    expect(validKey.preventDefault).not.toHaveBeenCalled();
    const validBeforeInput = beforeInputEvent("123456");
    first.onBeforeInput?.(validBeforeInput);
    expect(validBeforeInput.preventDefault).not.toHaveBeenCalled();
    const deletion = beforeInputEvent(null);
    first.onBeforeInput?.(deletion);
    expect(deletion.preventDefault).not.toHaveBeenCalled();

    first.onChange?.(changeEvent("12 34-56"));
    expect(onValueChange).toHaveBeenLastCalledWith("123456");

    const pasted = pasteEvent("12 34-56");
    first.onPaste?.(pasted);
    expect(pasted.preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenLastCalledWith("123456");

    const dropped = dropEvent("98 76-54");
    first.onDrop?.(dropped);
    expect(dropped.preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenLastCalledWith("987654");
  });

  it("blocks non-ASCII input and ignores invalid-only paste or drop", () => {
    const { first, onValueChange } = renderOtp();
    for (const key of ["a", "１"]) {
      const event = keyEvent(key);
      first.onKeyDown?.(event);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    }
    for (const data of ["12a", "１２３４５６"]) {
      const event = beforeInputEvent(data);
      first.onBeforeInput?.(event);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    }

    first.onChange?.(changeEvent("abc"));
    expect(onValueChange).not.toHaveBeenCalled();
    const pasted = pasteEvent("abc");
    first.onPaste?.(pasted);
    expect(pasted.preventDefault).toHaveBeenCalledTimes(1);
    const dropped = dropEvent("１２３４５６");
    first.onDrop?.(dropped);
    expect(dropped.preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).not.toHaveBeenCalled();
  });
});
