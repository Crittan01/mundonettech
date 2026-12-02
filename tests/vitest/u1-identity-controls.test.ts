import {
  createElement,
  type ChangeEvent,
  type ClipboardEvent,
  type ComponentProps,
  type DragEvent,
  type InputEvent,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const identityInputHarness = vi.hoisted(() => ({
  inputs: [] as ComponentProps<"input">[],
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: ComponentProps<"input">) => {
    identityInputHarness.inputs.push(props);
    return null;
  },
}));

import {
  calculateNitVerificationDigit,
  completeNitWithVerificationDigit,
  formatColombianPhoneInput,
  normalizeDocumentNumber,
  normalizeEmail,
  normalizeNit,
  normalizeNitEditingValue,
  normalizeSocialUrl,
  normalizeTitleCase,
  serializeColombianPhone,
  validateColombianPhone,
  validateDocumentNumber,
  validateEmail,
  validateNit,
  validateSocialUrl,
  type ColombianDocumentType,
  type SocialPlatform,
} from "../../apps/web/components/forms/identity-utils.js";
import {
  ColombianDocumentInput,
  ColombianPhoneInput,
} from "../../apps/web/components/forms/identity-inputs";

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

function renderIdentityInput(element: ReactElement, id: string) {
  identityInputHarness.inputs.length = 0;
  const html = renderToStaticMarkup(element);
  const input = identityInputHarness.inputs.find((candidate) => candidate.id === id);
  if (!input) throw new Error(`Expected input ${id}.`);
  return { html, input };
}

describe("ColombianNitInput utilidades", () => {
  it.each([
    { base: "800197268", expected: "4" },
    { base: "890903938", expected: "8" },
    { base: "890900608", expected: "9" },
  ])("calcula el DV DIAN conocido de $base de forma independiente", ({ base, expected }) => {
    expect(calculateNitVerificationDigit(base)).toBe(expected);
    expect(validateNit(`${base}-${expected}`)).toBeUndefined();
  });

  it.each([
    { base: "123456", expected: "3" },
    { base: "1234567", expected: "2" },
    { base: "12345678", expected: "8" },
    { base: "123456789", expected: "6" },
    { base: "1234567890", expected: "2" },
  ])("aplica los pesos correctos a una base de $base.length dígitos", ({ base, expected }) => {
    expect(calculateNitVerificationDigit(base)).toBe(expected);
  });

  it("conserva restos 0 y 1 como dígitos 0 y 1", () => {
    expect(calculateNitVerificationDigit("100007")).toBe("0");
    expect(calculateNitVerificationDigit("100000")).toBe("1");
  });

  it.each(["", "12345", "12345678901", "12345A", "123456.7", " 123456 "])(
    "rechaza una base NIT inválida: %j",
    (base) => {
      expect(calculateNitVerificationDigit(base)).toBeNull();
    },
  );

  it.each([
    { input: "1234563", expected: "123456-3" },
    { input: "12345672", expected: "1234567-2" },
    { input: "12345678902", expected: "1234567890-2" },
    { input: "800.197.268-4", expected: "800197268-4" },
    { input: "NIT 800197268-4", expected: "800197268-4" },
    { input: "123456-", expected: "123456-" },
    { input: "123456-78", expected: "123456-7" },
    { input: " 123456 ", expected: "123456" },
    { input: "123456789012345", expected: "1234567890-1" },
    { input: "", expected: "" },
  ])("normaliza el NIT $input a $expected", ({ input, expected }) => {
    expect(normalizeNit(input)).toBe(expected);
  });

  it("acepta formatos visuales y serializa solo dígitos y un guion", () => {
    const normalized = normalizeNit("800.197.268 - 4");
    expect(normalized).toBe("800197268-4");
    expect(validateNit(normalized)).toBeUndefined();
    expect(normalized).toMatch(/^\d{6,10}-\d$/);
    expect(normalized).not.toContain(".");
  });

  it("informa el DV esperado cuando falta o el recibido es incorrecto", () => {
    expect(validateNit("800197268-0")).toBe("El dígito de verificación esperado es 4.");
    expect(validateNit("890903938-1")).toBe("El dígito de verificación esperado es 8.");
    expect(validateNit("890900608-0")).toBe("El dígito de verificación esperado es 9.");
    expect(validateNit("800197268-")).toBe("El dígito de verificación esperado es 4.");
    expect(validateNit("123456")).toBe("El dígito de verificación esperado es 3.");
  });

  it.each(["12345-6", "-4"])("rechaza un NIT incompleto o mal estructurado: %j", (value) => {
    expect(validateNit(value)).toBe(
      "Ingresa un NIT de 6 a 10 dígitos y un dígito de verificación.",
    );
  });

  it("distingue vacío obligatorio de vacío opcional", () => {
    expect(validateNit("")).toBe("Ingresa el NIT.");
    expect(validateNit("   ", false)).toBeUndefined();
    expect(validateNit("", false)).toBeUndefined();
  });
});

describe("NIT edición progresiva y pegado", () => {
  function typeDigits(digits: string) {
    let value = "";
    const snapshots: string[] = [];
    for (const digit of digits) {
      value = normalizeNitEditingValue(`${value}${digit}`);
      snapshots.push(value);
    }
    return { value, snapshots };
  }

  it.each([
    { base: "123456", verificationDigit: "3" },
    { base: "1234567", verificationDigit: "2" },
    { base: "1234567890", verificationDigit: "2" },
  ])(
    "mantiene cada prefijo de una base de $base.length dígitos al escribir tecla a tecla",
    ({ base, verificationDigit }) => {
      const { value, snapshots } = typeDigits(base);
      expect(snapshots).toEqual(Array.from(base, (_, index) => base.slice(0, index + 1)));
      expect(value).toBe(base);
      expect(value).not.toContain("-");
      expect(validateNit(`${value}-`)).toBe(
        `El dígito de verificación esperado es ${verificationDigit}.`,
      );
      expect(completeNitWithVerificationDigit(value)).toBe(`${base}-${verificationDigit}`);

      const withHyphen = normalizeNitEditingValue(`${value}-`);
      const complete = normalizeNitEditingValue(`${withHyphen}${verificationDigit}`);
      expect(withHyphen).toBe(`${base}-`);
      expect(complete).toBe(`${base}-${verificationDigit}`);
      expect(validateNit(complete)).toBeUndefined();
      expect(validateDocumentNumber("NIT", complete)).toBeUndefined();
    },
  );

  it("convierte el undécimo dígito en DV solo después de completar una base de diez", () => {
    const { value: base } = typeDigits("1234567890");
    expect(base).toBe("1234567890");
    const complete = normalizeNitEditingValue(`${base}2`);
    expect(complete).toBe("1234567890-2");
    expect(validateNit(complete)).toBeUndefined();
    expect(normalizeNitEditingValue(`${complete}9`)).toBe("1234567890-2");
  });

  it.each([
    { pasted: "1234563", expected: "123456-3" },
    { pasted: "123.456-3", expected: "123456-3" },
    { pasted: "12345672", expected: "1234567-2" },
    { pasted: "123.456.7-2", expected: "1234567-2" },
    { pasted: "12345678902", expected: "1234567890-2" },
    { pasted: "1.234.567.890-2", expected: "1234567890-2" },
  ])("interpreta $pasted como un NIT completo pegado", ({ pasted, expected }) => {
    const pastedValue = normalizeNit(pasted);
    expect(pastedValue).toBe(expected);
    expect(normalizeNitEditingValue(pastedValue)).toBe(expected);
    expect(validateNit(pastedValue)).toBeUndefined();
    expect(validateDocumentNumber("NIT", pastedValue)).toBeUndefined();
  });

  it("permite borrar DV y guion sin convertir la siguiente tecla en otra base", () => {
    let value = "1234567-2";
    value = normalizeNitEditingValue(value.slice(0, -1));
    expect(value).toBe("1234567-");
    value = normalizeNitEditingValue(value.slice(0, -1));
    expect(value).toBe("1234567");
    value = normalizeNitEditingValue(`${value}8`);
    expect(value).toBe("12345678");
    value = normalizeNitEditingValue(`${value}-8`);
    expect(value).toBe("12345678-8");
    expect(validateNit(value)).toBeUndefined();
  });

  it("permite borrar una base de seis y continuar hasta siete sin insertar un DV", () => {
    let value = "123456-3";
    value = normalizeNitEditingValue(value.slice(0, -1));
    expect(value).toBe("123456-");
    value = normalizeNitEditingValue(value.slice(0, -1));
    expect(value).toBe("123456");
    value = normalizeNitEditingValue(`${value}7`);
    expect(value).toBe("1234567");
    expect(validateNit(`${value}-`)).toBe("El dígito de verificación esperado es 2.");
  });

  it("conserva una base de diez al borrar y limita el DV a un dígito", () => {
    let value = "1234567890-2";
    value = normalizeNitEditingValue(value.slice(0, -1));
    expect(value).toBe("1234567890-");
    value = normalizeNitEditingValue(value.slice(0, -1));
    expect(value).toBe("1234567890");
    value = normalizeNitEditingValue(`${value}1`);
    expect(value).toBe("1234567890-1");
    expect(validateNit(value)).toBe("El dígito de verificación esperado es 2.");
    expect(normalizeNitEditingValue("123456-34")).toBe("123456-3");
  });

  it("mantiene intacta la base del NIT cuando se ingresa un segundo guion", () => {
    expect(normalizeNit("800197268--")).toBe("800197268-");
    expect(normalizeNitEditingValue("800197268--")).toBe("800197268-");
    expect(normalizeNit("800197268--4")).toBe("800197268-4");
  });

  it("permite editar dígitos intermedios y pegar una base todavía incompleta", () => {
    expect(normalizeNitEditingValue("123467")).toBe("123467");
    const pastedBase = normalizeNit("123456");
    expect(normalizeNitEditingValue(pastedBase)).toBe("123456");
    expect(validateNit(`${pastedBase}-`)).toBe("El dígito de verificación esperado es 3.");
  });
});

describe("ColombianDocumentInput utilidades", () => {
  it.each([
    { type: "CC" as const, input: "12a 34.567", expected: "1234567" },
    { type: "TI" as const, input: "123456789012", expected: "1234567890" },
    { type: "NIT" as const, input: "800.197.268-4", expected: "800197268-4" },
    { type: "CE" as const, input: "ce-123 abc", expected: "CE123ABC" },
    { type: "PP" as const, input: "ab 123-456", expected: "AB123456" },
  ])("normaliza $type sin espacios ni símbolos", ({ type, input, expected }) => {
    expect(normalizeDocumentNumber(type, input)).toBe(expected);
  });

  it.each(["123456", "1234567890"])("acepta CC y TI de longitud válida: %s", (value) => {
    expect(validateDocumentNumber("CC", value)).toBeUndefined();
    expect(validateDocumentNumber("TI", value)).toBeUndefined();
  });

  it.each(["1", "12345"])("rechaza CC y TI demasiado cortos: %s", (value) => {
    const message = "Ingresa entre 6 y 10 dígitos, sin espacios ni símbolos.";
    expect(validateDocumentNumber("CC", value)).toBe(message);
    expect(validateDocumentNumber("TI", value)).toBe(message);
  });

  it("limita CC y TI a diez dígitos al editar o pegar", () => {
    expect(normalizeDocumentNumber("CC", "1234567890123")).toBe("1234567890");
    expect(normalizeDocumentNumber("TI", "1234567890123")).toBe("1234567890");
  });

  it("reutiliza la validación DIAN para documentos NIT", () => {
    expect(validateDocumentNumber("NIT", "800197268-4")).toBeUndefined();
    expect(validateDocumentNumber("NIT", "800197268-1")).toBe(
      "El dígito de verificación esperado es 4.",
    );
  });

  it.each([
    { type: "CE" as const, value: "CE123ABC" },
    { type: "CE" as const, value: "ABC" },
    { type: "PP" as const, value: "AB123456" },
    { type: "PP" as const, value: "X99" },
  ])("acepta $type alfanumérico de 3 a 30 caracteres: $value", ({ type, value }) => {
    expect(validateDocumentNumber(type, value)).toBeUndefined();
  });

  it.each([
    { type: "CE" as const, value: "A1" },
    { type: "PP" as const, value: "X9" },
  ])("rechaza $type menor de 3 caracteres: $value", ({ type, value }) => {
    expect(validateDocumentNumber(type, value)).toBe(
      "Usa de 3 a 30 letras o números, sin espacios ni símbolos.",
    );
  });

  it.each(["CE", "PP"] as const)("normaliza entradas no alfanuméricas de %s", (type) => {
    expect(normalizeDocumentNumber(type, " áb-12 ñ3 ")).toBe("B123");
    expect(validateDocumentNumber(type, "ab-12 34")).toBeUndefined();
    expect(validateDocumentNumber(type, "---")).toBe("Ingresa el número de documento.");
    expect(validateDocumentNumber(type, "---", false)).toBeUndefined();
  });

  it("limita documentos alfanuméricos a treinta caracteres", () => {
    expect(normalizeDocumentNumber("PP", "A".repeat(35))).toBe("A".repeat(30));
  });

  it("permite cualquier tipo vacío solo cuando es opcional", () => {
    for (const type of ["CC", "NIT", "CE", "TI", "PP"] as const) {
      expect(validateDocumentNumber(type, "", false)).toBeUndefined();
      expect(validateDocumentNumber(type, "")).toBeTypeOf("string");
    }
  });
});

describe("ColombianPhoneInput utilidades", () => {
  it.each([
    { input: "3143066212", formatted: "314 306 6212", serialized: "+573143066212" },
    { input: "6012345678", formatted: "601 234 5678", serialized: "+576012345678" },
    { input: "+57 (314) 306-6212", formatted: "314 306 6212", serialized: "+573143066212" },
    { input: "573143066212", formatted: "314 306 6212", serialized: "+573143066212" },
    { input: "+576012345678", formatted: "601 234 5678", serialized: "+576012345678" },
  ])("formatea $input y serializa E.164 exacto", ({ input, formatted, serialized }) => {
    expect(formatColombianPhoneInput(input)).toBe(formatted);
    expect(serializeColombianPhone(input)).toBe(serialized);
    expect(validateColombianPhone(input)).toBeUndefined();
  });

  it.each([
    { input: "3", expected: "3" },
    { input: "3143", expected: "314 3" },
    { input: "3143066", expected: "314 306 6" },
    { input: "abc314def306ghi6212", expected: "314 306 6212" },
    { input: "314306621299", expected: "314 306 6212" },
  ])("mantiene una máscara visual progresiva para $input", ({ input, expected }) => {
    expect(formatColombianPhoneInput(input)).toBe(expected);
  });

  it.each(["314306621", "31430662"])("exige diez dígitos para %s", (value) => {
    expect(validateColombianPhone(value)).toBe(
      "Ingresa los 10 dígitos del teléfono, sin el indicativo +57.",
    );
    expect(serializeColombianPhone(value)).toBe("");
  });

  it.each(["2143066212", "4143066212", "7043066212", "3143066212".replace("3", "5")])(
    "rechaza un prefijo telefónico no colombiano admitido: %s",
    (value) => {
      expect(validateColombianPhone(value)).toBe(
        "Ingresa un móvil que inicie en 3 o un fijo colombiano que inicie en 60.",
      );
    },
  );

  it("acepta el patrón fijo 60X sin confundirlo con un móvil", () => {
    expect(validateColombianPhone("6001234567")).toBeUndefined();
    expect(validateColombianPhone("6091234567")).toBeUndefined();
    expect(serializeColombianPhone("6091234567")).toBe("+576091234567");
  });

  it("no serializa un teléfono inválido o con prefijo internacional ajeno como E.164 colombiano", () => {
    expect(serializeColombianPhone("+13143066212")).toBe("");
    expect(serializeColombianPhone("2143066212")).toBe("");
    expect(validateColombianPhone("+13143066212")).toBeTypeOf("string");
  });

  it("permite vacío opcional y exige vacío obligatorio", () => {
    expect(validateColombianPhone("")).toBe("Ingresa el teléfono.");
    expect(validateColombianPhone("", false)).toBeUndefined();
    expect(serializeColombianPhone("")).toBe("");
  });
});

describe("ValidatedEmailInput utilidades", () => {
  it.each([
    { input: " Ana.Maria+News @Example.COM ", expected: "ana.maria+news@example.com" },
    { input: "USUARIO\t@DOMINIO.CO\n", expected: "usuario@dominio.co" },
    { input: "a@b.co", expected: "a@b.co" },
  ])("normaliza espacios y mayúsculas en $input", ({ input, expected }) => {
    expect(normalizeEmail(input)).toBe(expected);
    expect(validateEmail(input)).toBeUndefined();
  });

  it.each([
    "usuario@dominio.com",
    "nombre.apellido@sub.dominio.co",
    "ventas+mayorista@mundonettech.co",
    "o'connor@example.org",
    "cliente_123@example.museum",
  ])("acepta una estructura completa válida: %s", (value) => {
    expect(validateEmail(value)).toBeUndefined();
  });

  it.each([
    "plainaddress",
    "@example.com",
    "ana@",
    "a@@example.com",
    "a..b@example.com",
    ".a@example.com",
    "a.@example.com",
    "a@example..com",
    "a@.example.com",
    "a@example.com.",
    "a@example.c",
    "a@example.123",
    "a@-example.com",
    "a@example-.com",
    "a@exam_ple.com",
    "a@example",
    "a b@example.com@invalid.test",
    `${"a".repeat(65)}@example.com`,
  ])("rechaza un correo incompleto o inválido: %s", (value) => {
    expect(validateEmail(value)).toBe("Ingresa un correo completo, como usuario@dominio.com.");
  });

  it("rechaza dominios y longitudes totales excesivas", () => {
    expect(validateEmail(`a@${"a".repeat(64)}.com`)).toBeTypeOf("string");
    expect(validateEmail(`a@${"a".repeat(250)}.com`)).toBeTypeOf("string");
    expect(validateEmail(`${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(190)}`)).toBeTypeOf(
      "string",
    );
  });

  it("permite vacío opcional y valida vacío obligatorio", () => {
    expect(validateEmail("")).toBe("Ingresa el correo electrónico.");
    expect(validateEmail(" \t\n", false)).toBeUndefined();
  });
});

describe("SocialUrlInput utilidades", () => {
  it.each([
    {
      platform: "instagram" as const,
      handle: "@mundo.net",
      expected: "https://instagram.com/mundo.net",
    },
    {
      platform: "facebook" as const,
      handle: "@mundo.net",
      expected: "https://facebook.com/mundo.net",
    },
    {
      platform: "youtube" as const,
      handle: "@MundoNetTech",
      expected: "https://youtube.com/@MundoNetTech",
    },
    {
      platform: "tiktok" as const,
      handle: "@mundo.net",
      expected: "https://tiktok.com/@mundo.net",
    },
    {
      platform: "linkedin" as const,
      handle: "@mundo-net",
      expected: "https://linkedin.com/company/mundo-net",
    },
  ])("convierte $handle de $platform a una URL canónica", ({ platform, handle, expected }) => {
    expect(normalizeSocialUrl(platform, handle)).toBe(expected);
    expect(validateSocialUrl(platform, handle)).toBeUndefined();
  });

  it.each([
    "https://instagram.com/mundo.net",
    "https://www.instagram.com/mundo.net/",
    "instagram.com/mundo.net",
    "www.instagram.com/mundo.net",
    "HTTPS://WWW.INSTAGRAM.COM/mundo.net/",
  ])("acepta dominio www equivalente y HTTPS sin importar mayúsculas: %s", (value) => {
    expect(normalizeSocialUrl("instagram", value)).toBe("https://instagram.com/mundo.net");
  });

  it("elimina query, hash y barra final sin conservar rastreadores", () => {
    expect(
      normalizeSocialUrl(
        "instagram",
        "https://www.instagram.com/mundo.net/?utm_source=home&next=evil#biografia",
      ),
    ).toBe("https://instagram.com/mundo.net");
    expect(normalizeSocialUrl("tiktok", "https://tiktok.com/@mundo.net?lang=es#top")).toBe(
      "https://tiktok.com/@mundo.net",
    );
  });

  it.each([
    { value: "https://youtube.com/@MundoNetTech", expected: "https://youtube.com/@MundoNetTech" },
    { value: "https://youtube.com/c/mundo-net", expected: "https://youtube.com/c/mundo-net" },
    { value: "https://youtube.com/user/MundoNet", expected: "https://youtube.com/user/MundoNet" },
    {
      value: "https://youtube.com/channel/UC1234567890123456789012",
      expected: "https://youtube.com/channel/UC1234567890123456789012",
    },
  ])("admite rutas de canal YouTube reconocidas: $value", ({ value, expected }) => {
    expect(normalizeSocialUrl("youtube", value)).toBe(expected);
  });

  it.each([
    {
      value: "https://facebook.com/people/Mundo-Net/61512345678",
      expected: "https://facebook.com/people/Mundo-Net/61512345678",
    },
    {
      value: "https://facebook.com/pages/Mundo-Net/123456789",
      expected: "https://facebook.com/pages/Mundo-Net/123456789",
    },
    {
      value: "https://linkedin.com/in/maria-lopez",
      expected: "https://linkedin.com/in/maria-lopez",
    },
    {
      value: "https://linkedin.com/company/mundo-net",
      expected: "https://linkedin.com/company/mundo-net",
    },
    {
      value: "https://linkedin.com/school/mundo-net",
      expected: "https://linkedin.com/school/mundo-net",
    },
  ])("admite rutas de perfiles y páginas reconocidas: $value", ({ value, expected }) => {
    const platform: SocialPlatform = value.includes("facebook") ? "facebook" : "linkedin";
    expect(normalizeSocialUrl(platform, value)).toBe(expected);
  });

  it.each([
    { platform: "instagram" as const, value: "https://facebook.com/mundo.net" },
    { platform: "facebook" as const, value: "https://instagram.com/mundo.net" },
    { platform: "youtube" as const, value: "https://youtu.be/abc123" },
    { platform: "tiktok" as const, value: "https://youtube.com/@mundo" },
    { platform: "linkedin" as const, value: "https://instagram.com/mundo.net" },
  ])("rechaza dominios cruzados: $platform <- $value", ({ platform, value }) => {
    expect(normalizeSocialUrl(platform, value)).toBeNull();
    expect(validateSocialUrl(platform, value)).toContain("URL https válida");
  });

  it.each([
    "http://instagram.com/mundo.net",
    "javascript:alert(1)",
    "data:text/html,https://instagram.com/mundo.net",
    "//instagram.com/mundo.net",
    "https:\\instagram.com\\mundo.net",
    "https://user:pass@instagram.com/mundo.net",
    "https://instagram.com@evil.test/mundo.net",
    "https://instagram.com.evil.test/mundo.net",
    "https://evilinstagram.com/mundo.net",
    "https://instagram.com./mundo.net",
    "https://instagram.com:444/mundo.net",
    "https://instagram.com/mundo%2Fnet",
  ])("rechaza esquemas, credenciales y dominios engañosos: %s", (value) => {
    expect(normalizeSocialUrl("instagram", value)).toBeNull();
  });

  it.each([
    { platform: "instagram" as const, value: "https://instagram.com/user/photos" },
    { platform: "facebook" as const, value: "https://facebook.com/profile.php?id=123456" },
    { platform: "facebook" as const, value: "https://facebook.com/login" },
    { platform: "youtube" as const, value: "https://youtube.com/watch?v=abc123" },
    { platform: "youtube" as const, value: "https://youtube.com/channel/invalid" },
    { platform: "tiktok" as const, value: "https://tiktok.com/@user/video/123" },
    { platform: "linkedin" as const, value: "https://linkedin.com/feed" },
    { platform: "linkedin" as const, value: "https://linkedin.com/company/" },
  ])("rechaza una ruta que no identifica un perfil: $value", ({ platform, value }) => {
    expect(normalizeSocialUrl(platform, value)).toBeNull();
  });

  it.each([
    { platform: "instagram" as const, value: "@" },
    { platform: "instagram" as const, value: "@@usuario" },
    { platform: "instagram" as const, value: "@mal/usuario" },
    { platform: "instagram" as const, value: "@doble..punto" },
    { platform: "instagram" as const, value: "@termina." },
    { platform: "instagram" as const, value: `@${"a".repeat(31)}` },
    { platform: "tiktok" as const, value: "@usuario-con-guion" },
    { platform: "tiktok" as const, value: "@." },
    { platform: "tiktok" as const, value: "@.usuario." },
    { platform: "youtube" as const, value: "@.." },
    { platform: "youtube" as const, value: "@." },
    { platform: "linkedin" as const, value: "@usuario_con_guion_bajo" },
    { platform: "facebook" as const, value: "@usuario con espacios" },
  ])("rechaza un usuario inválido para $platform: $value", ({ platform, value }) => {
    expect(normalizeSocialUrl(platform, value)).toBeNull();
  });

  it("permite vacío opcional y distingue vacío obligatorio", () => {
    expect(normalizeSocialUrl("instagram", " ")).toBe("");
    expect(validateSocialUrl("instagram", " ", false)).toBeUndefined();
    expect(validateSocialUrl("instagram", "")).toBe("Ingresa la cuenta de Instagram.");
  });
});

describe("TitleCaseInput utilidades", () => {
  it.each([
    { input: "  juan   de la cruz ", expected: "Juan de la Cruz" },
    { input: "MARÍA DEL PILAR Y ÓSCAR", expected: "María del Pilar y Óscar" },
    { input: "de la cruz", expected: "De la Cruz" },
    { input: "juan DE Del LA Y pérez", expected: "Juan de del la y Pérez" },
    { input: "comercializadora andina s.a.s.", expected: "Comercializadora Andina S.A.S." },
    { input: "empresa s.a.", expected: "Empresa S.A." },
    { input: "empresa ltda", expected: "Empresa LTDA." },
    { input: "bogotá d.c.", expected: "Bogotá D.C." },
    { input: "ti", expected: "TI" },
    { input: "tecnología usb-c led ups", expected: "Tecnología USB-C LED UPS" },
    { input: "puerto usb-c. luz led.", expected: "Puerto USB-C. Luz LED." },
    { input: "maría-josé o'neill", expected: "María-José O'Neill" },
    { input: "élise ñandú", expected: "Élise Ñandú" },
    { input: "almacén nvme ssd hdmi", expected: "Almacén NVMe SSD HDMI" },
    { input: "MacBook NVMe RTX4090", expected: "MacBook NVMe RTX4090" },
    { input: "MUNDO NET TECH", expected: "Mundo Net Tech" },
    { input: "(s.a.s.),", expected: "(S.A.S.)," },
    { input: "", expected: "" },
    { input: " \t\n ", expected: "" },
  ])("normaliza $input a $expected", ({ input, expected }) => {
    expect(normalizeTitleCase(input)).toBe(expected);
  });

  it("usa Unicode sin borrar acentos ni caracteres combinantes", () => {
    expect(normalizeTitleCase("andrés iñaki")).toBe("Andrés Iñaki");
  });

  it("mantiene la API de tipos exhaustiva en compilación", () => {
    const documentType: ColombianDocumentType = "NIT";
    const platform: SocialPlatform = "linkedin";
    expect(documentType).toBe("NIT");
    expect(platform).toBe("linkedin");
  });
});

describe("Controles de identidad: defensas de eventos", () => {
  it("sanea CC en change, paste y drop sin cambiar su serialización", () => {
    const onValueChange = vi.fn();
    const { html, input } = renderIdentityInput(
      createElement(ColombianDocumentInput, {
        id: "document-events",
        name: "documentNumber",
        typeName: "documentType",
        label: "Documento",
        defaultType: "CC",
        defaultValue: "12.345.678",
        required: true,
        onValueChange,
      }),
      "document-events",
    );

    expect(input.type).toBe("text");
    expect(input.inputMode).toBe("numeric");
    expect(input.value).toBe("12345678");
    expect(html).toContain('name="documentNumber" value="12345678"');
    for (const handler of [
      input.onChange,
      input.onKeyDown,
      input.onBeforeInput,
      input.onPaste,
      input.onDrop,
    ]) {
      expect(handler).toBeTypeOf("function");
    }

    input.onChange?.(changeEvent("12a 34.567"));
    expect(onValueChange).toHaveBeenLastCalledWith("1234567");
    const validKey = keyEvent("7");
    input.onKeyDown?.(validKey);
    expect(validKey.preventDefault).not.toHaveBeenCalled();
    const validBeforeInput = beforeInputEvent("123");
    input.onBeforeInput?.(validBeforeInput);
    expect(validBeforeInput.preventDefault).not.toHaveBeenCalled();
    const deletion = beforeInputEvent(null);
    input.onBeforeInput?.(deletion);
    expect(deletion.preventDefault).not.toHaveBeenCalled();

    const pasted = pasteEvent("12.345.678");
    input.onPaste?.(pasted);
    expect(pasted.preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenLastCalledWith("12345678");
    const dropped = dropEvent("123456789012");
    input.onDrop?.(dropped);
    expect(dropped.preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenLastCalledWith("1234567890");
  });

  it("rechaza teclas y beforeInput no numéricos en CC e ignora portapapeles sin dígitos", () => {
    const onValueChange = vi.fn();
    const { input } = renderIdentityInput(
      createElement(ColombianDocumentInput, {
        id: "document-invalid",
        name: "documentNumber",
        typeName: "documentType",
        label: "Documento",
        defaultType: "TI",
        required: true,
        onValueChange,
      }),
      "document-invalid",
    );

    for (const key of ["a", "１"]) {
      const event = keyEvent(key);
      input.onKeyDown?.(event);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    }
    for (const data of ["12a", "１２３"]) {
      const event = beforeInputEvent(data);
      input.onBeforeInput?.(event);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    }
    const pasted = pasteEvent("abc");
    input.onPaste?.(pasted);
    expect(pasted.preventDefault).toHaveBeenCalledTimes(1);
    const dropped = dropEvent("１２３");
    input.onDrop?.(dropped);
    expect(dropped.preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("mantiene el teléfono E.164 y defiende todos los canales de entrada", () => {
    const onValueChange = vi.fn();
    const { html, input } = renderIdentityInput(
      createElement(ColombianPhoneInput, {
        id: "phone-events",
        name: "phoneE164",
        label: "Teléfono",
        defaultValue: "+573143066212",
        required: true,
        onValueChange,
      }),
      "phone-events",
    );

    expect(input.type).toBe("text");
    expect(input.inputMode).toBe("numeric");
    expect(input.value).toBe("314 306 6212");
    expect(html).toContain('name="phoneE164" value="+573143066212"');
    input.onChange?.(changeEvent("+57 (601) 234-5678"));
    expect(onValueChange).toHaveBeenLastCalledWith("+576012345678");

    const validKey = keyEvent("3");
    input.onKeyDown?.(validKey);
    expect(validKey.preventDefault).not.toHaveBeenCalled();
    const validBeforeInput = beforeInputEvent("314");
    input.onBeforeInput?.(validBeforeInput);
    expect(validBeforeInput.preventDefault).not.toHaveBeenCalled();
    const formattedBeforeInput = beforeInputEvent("+57 (601) 234-5678");
    input.onBeforeInput?.(formattedBeforeInput);
    expect(formattedBeforeInput.preventDefault).not.toHaveBeenCalled();
    const pasted = pasteEvent("+57 314 306 6212");
    input.onPaste?.(pasted);
    expect(pasted.preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenLastCalledWith("+573143066212");
    const dropped = dropEvent("6012345678");
    input.onDrop?.(dropped);
    expect(dropped.preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenLastCalledWith("+576012345678");

    for (const key of ["a", "１"]) {
      const event = keyEvent(key);
      input.onKeyDown?.(event);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    }
    const invalidBeforeInput = beforeInputEvent("314a");
    input.onBeforeInput?.(invalidBeforeInput);
    expect(invalidBeforeInput.preventDefault).toHaveBeenCalledTimes(1);
    input.onChange?.(changeEvent("abc"));
    expect(onValueChange).toHaveBeenLastCalledWith("");
    onValueChange.mockClear();
    const invalidPaste = pasteEvent("abc");
    input.onPaste?.(invalidPaste);
    expect(invalidPaste.preventDefault).toHaveBeenCalledTimes(1);
    const invalidDrop = dropEvent("１２３");
    input.onDrop?.(invalidDrop);
    expect(invalidDrop.preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("conserva la entrada alfanumérica de CE sin aplicar el filtro numérico", () => {
    const onValueChange = vi.fn();
    const { input } = renderIdentityInput(
      createElement(ColombianDocumentInput, {
        id: "foreign-document",
        name: "documentNumber",
        typeName: "documentType",
        label: "Documento",
        defaultType: "CE",
        defaultValue: "AB123",
        required: true,
        onValueChange,
      }),
      "foreign-document",
    );

    expect(input.type).toBe("text");
    expect(input.inputMode).toBe("text");
    const validKey = keyEvent("Z");
    input.onKeyDown?.(validKey);
    expect(validKey.preventDefault).not.toHaveBeenCalled();
    const validBeforeInput = beforeInputEvent("Z9");
    input.onBeforeInput?.(validBeforeInput);
    expect(validBeforeInput.preventDefault).not.toHaveBeenCalled();
    const invalidBeforeInput = beforeInputEvent("-");
    input.onBeforeInput?.(invalidBeforeInput);
    expect(invalidBeforeInput.preventDefault).toHaveBeenCalledTimes(1);
    input.onChange?.(changeEvent("ce-123 abc"));
    expect(onValueChange).toHaveBeenLastCalledWith("CE123ABC");
  });
});
