import { describe, expect, it } from "vitest";

import {
  BUSINESS_HOURS_MAX_LENGTH,
  DEFAULT_BUSINESS_HOURS_SCHEDULE,
  formatBusinessHours,
  formatTime12Hour,
  getBusinessHoursAlerts,
  parseBusinessHours,
  resolveBusinessHoursDefault,
  timeToMinutes,
  validateBusinessHours,
  validateBusinessHoursBlock,
  validateBusinessHoursText,
  type BusinessHoursSchedule,
} from "../../apps/web/components/forms/business-hours-utils.js";
import {
  daneOptionLabel,
  normalizeDaneText,
  resolveDaneDefaults,
  resolveDaneOption,
  searchDaneOptions,
  serializeDaneValue,
  serializeDaneValues,
} from "../../apps/web/components/forms/dane-utils.js";
import type { DaneOption } from "../../apps/web/components/forms/types.js";

const options: readonly DaneOption[] = [
  { code: "11001", name: "Bogotá, D.C.", departmentCode: "11", departmentName: "Bogotá, D.C." },
  { code: "05001", name: "Medellín", departmentCode: "05", departmentName: "Antioquia" },
  { code: "05002", name: "Abejorral", departmentCode: "05", departmentName: "Antioquia" },
  { code: "76001", name: "Cali", departmentCode: "76", departmentName: "Valle del Cauca" },
  { code: "18029", name: "Albania", departmentCode: "18", departmentName: "Caquetá" },
  { code: "68020", name: "Albania", departmentCode: "68", departmentName: "Santander" },
];

const fallbackHours =
  "Lun–Vie 8:00 a. m. – 6:00 p. m. · Sáb 9:00 a. m. – 1:00 p. m. (hora Colombia)";
const generatedFallbackHours =
  "Lun–Vie 8:00 a. m. – 6:00 p. m. · Sáb 9:00 a. m. – 1:00 p. m. · Dom y festivos cerrado (hora Colombia)";

function scheduleWith(overrides: Partial<BusinessHoursSchedule>): BusinessHoursSchedule {
  return { ...DEFAULT_BUSINESS_HOURS_SCHEDULE, ...overrides };
}

describe("DaneCombobox: búsqueda y resolución puras", () => {
  it("normaliza acentos, mayúsculas, espacios y signos sin alterar el nombre oficial", () => {
    expect(normalizeDaneText("  MEDELLÍN   Antioquia ")).toBe("medellin antioquia");
    expect(normalizeDaneText("Bogotá, D.C.")).toBe("bogota d c");
    expect(daneOptionLabel(options[1]!)).toBe("Medellín, Antioquia");
    expect(daneOptionLabel(options[0]!)).toBe("Bogotá, D.C.");
    expect(serializeDaneValue(options[1]!, "name")).toBe("Medellín, Antioquia");
    expect(serializeDaneValue(options[0]!, "name")).toBe("Bogotá, D.C.");
  });

  it("busca instantáneamente por municipio, departamento, código y varios tokens", () => {
    expect(searchDaneOptions(options, "medellin").options.map((option) => option.code)).toEqual([
      "05001",
    ]);
    expect(searchDaneOptions(options, "antioquia").totalMatching).toBe(2);
    expect(searchDaneOptions(options, "76001").options[0]?.name).toBe("Cali");
    expect(searchDaneOptions(options, "valle cauca 76001").options[0]?.code).toBe("76001");
    expect(searchDaneOptions(options, daneOptionLabel(options[1]!)).options[0]?.code).toBe("05001");
  });

  it("aplica filtro dependiente, deduplica códigos y reporta resultados acotados", () => {
    const repeated = [...options, options[1]!];
    const bounded = searchDaneOptions(repeated, "", "05", 1);
    expect(bounded.options).toHaveLength(1);
    expect(bounded.totalMatching).toBe(2);
    expect(bounded.truncated).toBe(true);
    expect(searchDaneOptions(repeated, "", "05").totalMatching).toBe(2);
  });

  it("devuelve un estado vacío útil cuando no hay coincidencias", () => {
    expect(searchDaneOptions(options, "municipio inexistente")).toEqual({
      options: [],
      totalMatching: 0,
      truncated: false,
    });
    expect(searchDaneOptions(options, "", "99").options).toEqual([]);
  });

  it("rechaza límites que no sean enteros positivos", () => {
    expect(() => searchDaneOptions(options, "", undefined, 0)).toThrow(RangeError);
    expect(() => searchDaneOptions(options, "", undefined, 1.5)).toThrow(RangeError);
  });

  it("resuelve códigos y nombres existentes sin distinguir acentos", () => {
    expect(resolveDaneOption(options, "05001")?.name).toBe("Medellín");
    expect(resolveDaneOption(options, "medellin")?.code).toBe("05001");
    expect(resolveDaneOption(options, "MEDELLÍN")?.code).toBe("05001");
    expect(resolveDaneOption(options, "00000")).toBeNull();
    expect(resolveDaneOption(options, "nombre desconocido")).toBeNull();
  });

  it("no adivina nombres duplicados y permite desambiguar por departamento", () => {
    expect(resolveDaneOption(options, "Albania")).toBeNull();
    expect(resolveDaneOption(options, "Albania, Caquetá")?.code).toBe("18029");
    expect(resolveDaneOption(options, "Albania", "68")?.code).toBe("68020");
  });

  it("resuelve valores múltiples, deduplica y conserva errores de valores desconocidos", () => {
    const resolved = resolveDaneDefaults(options, {
      multiple: true,
      defaultValues: ["11001", "05001", "11001", "00000", "Medellín"],
    });
    expect(resolved.selected.map((option) => option.code)).toEqual(["11001", "05001"]);
    expect(resolved.invalidValues).toEqual(["00000"]);
  });

  it("admite valores múltiples JSON y el formato previo de códigos separados por coma", () => {
    expect(
      resolveDaneDefaults(options, {
        multiple: true,
        defaultValue: '["11001","76001"]',
      }).selected.map((option) => option.code),
    ).toEqual(["11001", "76001"]);
    expect(
      resolveDaneDefaults(options, { multiple: true, defaultValue: "11001, 05001" }).selected.map(
        (option) => option.code,
      ),
    ).toEqual(["11001", "05001"]);
    expect(
      resolveDaneDefaults(options, { multiple: true, defaultValue: '["11001"' }).invalidValues,
    ).toEqual(['["11001"']);
  });

  it("serializa selección simple por código o nombre calificado y múltiple como acepta la Server Action", () => {
    expect(serializeDaneValue(options[1]!)).toBe("05001");
    expect(serializeDaneValue(options[1]!, "name")).toBe("Medellín, Antioquia");
    expect(serializeDaneValue(options[4]!, "name")).toBe("Albania, Caquetá");
    expect(serializeDaneValue(options[5]!, "name")).toBe("Albania, Santander");
    expect(resolveDaneOption(options, serializeDaneValue(options[4]!, "name"))?.code).toBe("18029");
    expect(resolveDaneOption(options, serializeDaneValue(options[5]!, "name"))?.code).toBe("68020");
    expect(serializeDaneValue(null)).toBe("");
    expect(serializeDaneValues([options[0]!, options[1]!, options[0]!])).toBe("11001,05001");
    expect(serializeDaneValues([])).toBe("");
  });
});

describe("BusinessHoursBuilder: conversiones enteras", () => {
  it("convierte HH:MM a minutos exactos", () => {
    expect(timeToMinutes("00:00")).toBe(0);
    expect(timeToMinutes("08:00")).toBe(480);
    expect(timeToMinutes("18:30")).toBe(1110);
    expect(timeToMinutes("23:59")).toBe(1439);
  });

  it.each(["8:00", "24:00", "12:60", "-01:00", "12:00:30", "abc", ""])(
    "rechaza la hora inválida %s",
    (value) => {
      expect(timeToMinutes(value)).toBeNull();
    },
  );

  it("formatea medianoche, mediodía y las horas del fallback en es-CO", () => {
    expect(formatTime12Hour("00:00")).toBe("12:00 a. m.");
    expect(formatTime12Hour("12:00")).toBe("12:00 p. m.");
    expect(formatTime12Hour("08:00")).toBe("8:00 a. m.");
    expect(formatTime12Hour("18:00")).toBe("6:00 p. m.");
    expect(formatTime12Hour("24:00")).toBeNull();
  });
});

describe("BusinessHoursBuilder: parseo, formato y validación", () => {
  it("parsea el fallback heredado y genera un roundtrip estable con domingo cerrado", () => {
    expect(parseBusinessHours(fallbackHours)).toEqual(DEFAULT_BUSINESS_HOURS_SCHEDULE);
    expect(formatBusinessHours(DEFAULT_BUSINESS_HOURS_SCHEDULE)).toBe(generatedFallbackHours);
    expect(parseBusinessHours(generatedFallbackHours)).toEqual(DEFAULT_BUSINESS_HOURS_SCHEDULE);
  });

  it("parsea y conserva los tres estados cerrados sin producir un horario vacío", () => {
    const allClosed = scheduleWith({
      weekdays: { ...DEFAULT_BUSINESS_HOURS_SCHEDULE.weekdays, closed: true },
      saturday: { ...DEFAULT_BUSINESS_HOURS_SCHEDULE.saturday, closed: true },
      sundayHolidays: { ...DEFAULT_BUSINESS_HOURS_SCHEDULE.sundayHolidays, closed: true },
    });
    const serialized = formatBusinessHours(allClosed);
    expect(serialized).toBe(
      "Lun–Vie cerrado · Sáb cerrado · Dom y festivos cerrado (hora Colombia)",
    );
    expect(parseBusinessHours(serialized)).toEqual(allClosed);
    expect(validateBusinessHours(allClosed)).toEqual([]);
    expect(validateBusinessHoursText(serialized)).toBeNull();
  });

  it("parsea apertura dominical con minutos y deja cerrados los bloques omitidos", () => {
    const parsed = parseBusinessHours("Dom y festivos 10:30 a. m. – 2:15 p. m. (hora Colombia)");
    expect(parsed?.sundayHolidays).toEqual({ closed: false, start: "10:30", end: "14:15" });
    expect(parsed?.weekdays.closed).toBe(true);
    expect(parsed?.saturday.closed).toBe(true);
    expect(
      parseBusinessHours("Lun–Vie 8:00 a. m. – 6:00 p. m. (hora de Colombia)")?.weekdays,
    ).toEqual({ closed: false, start: "08:00", end: "18:00" });
  });

  it.each([
    "texto libre",
    "Lun–Vie 18:00 – 20:00",
    "Lun–Vie 13:00 p. m. – 6:00 p. m.",
    "Lun–Vie 8:00 a. m. – 6:00 p. m. · Lun–Vie 8:00 a. m. – 6:00 p. m.",
    "Lun–Vie 8:00 a. m. – 6:00 p. m. · texto adicional",
    "",
  ])("rechaza texto no estructurado o inválido: %s", (value) => {
    expect(parseBusinessHours(value)).toBeNull();
  });

  it("valida inicio estrictamente anterior a fin", () => {
    expect(validateBusinessHoursBlock({ closed: false, start: "08:00", end: "08:00" })).toContain(
      "posterior",
    );
    expect(validateBusinessHoursBlock({ closed: false, start: "18:00", end: "08:00" })).toContain(
      "posterior",
    );
    expect(validateBusinessHoursBlock({ closed: false, start: "08:00", end: "18:00" })).toBeNull();
    const invalid = scheduleWith({
      weekdays: { closed: false, start: "18:00", end: "08:00" },
    });
    expect(formatBusinessHours(invalid)).toBe("");
    expect(validateBusinessHours(invalid)[0]).toContain("Lunes a viernes");
    const invertedDefault = resolveBusinessHoursDefault(
      "Lun–Vie 6:00 p. m. – 8:00 a. m. (hora Colombia)",
    );
    expect(invertedDefault.serializedValue).toBe("");
    expect(invertedDefault.error).toContain("posterior");
  });

  it("bloquea horas inválidas sin serializar una cadena vacía como si fuera válida", () => {
    const invalid = scheduleWith({
      weekdays: { closed: false, start: "25:00", end: "18:00" },
    });
    expect(formatBusinessHours(invalid)).toBe("");
    expect(validateBusinessHours(invalid)).toEqual([
      "Lunes a viernes: Usa horas válidas en formato HH:MM.",
    ]);
    expect(validateBusinessHoursText("")).toContain("no puede quedar vacío");
  });

  it("aplica el máximo de 200 caracteres en ambos sentidos", () => {
    expect(validateBusinessHoursText("x".repeat(BUSINESS_HOURS_MAX_LENGTH))).toBeNull();
    expect(validateBusinessHoursText("x".repeat(BUSINESS_HOURS_MAX_LENGTH + 1))).toContain("201");
    expect(generatedFallbackHours.length).toBeLessThanOrEqual(BUSINESS_HOURS_MAX_LENGTH);
  });

  it("usa un horario no vacío ante defaultValue ausente, nulo o vacío", () => {
    for (const value of [undefined, null, "", "   "]) {
      const resolved = resolveBusinessHoursDefault(value);
      expect(resolved.schedule).toEqual(DEFAULT_BUSINESS_HOURS_SCHEDULE);
      expect(resolved.serializedValue).toBe(generatedFallbackHours);
      expect(resolved.error).toBeNull();
    }
  });

  it("conserva un defaultValue irreconocible para mostrarlo y exigir corrección", () => {
    const resolved = resolveBusinessHoursDefault("horario ilegible");
    expect(resolved.serializedValue).toBe("horario ilegible");
    expect(resolved.schedule).toEqual(DEFAULT_BUSINESS_HOURS_SCHEDULE);
    expect(resolved.error).toContain("No pudimos interpretar");
  });
});

describe("BusinessHoursBuilder: alertas preventivas Ley 2300", () => {
  it("acepta los límites inclusivos sin emitir alertas", () => {
    const withinLimits = scheduleWith({
      weekdays: { closed: false, start: "07:00", end: "19:00" },
      saturday: { closed: false, start: "08:00", end: "15:00" },
      sundayHolidays: { closed: true, start: "09:00", end: "13:00" },
    });
    expect(getBusinessHoursAlerts(withinLimits)).toEqual([]);
  });

  it("alerta apertura temprana o cierre tardío de lunes a viernes", () => {
    expect(
      getBusinessHoursAlerts(
        scheduleWith({ weekdays: { closed: false, start: "06:59", end: "19:00" } }),
      ),
    ).toHaveLength(1);
    expect(
      getBusinessHoursAlerts(
        scheduleWith({ weekdays: { closed: false, start: "07:00", end: "19:01" } }),
      )[0],
    ).toContain("Lunes a viernes");
  });

  it("alerta fuera del rango del sábado y ante apertura de domingos/festivos", () => {
    const outsideLimits = scheduleWith({
      saturday: { closed: false, start: "07:59", end: "15:01" },
      sundayHolidays: { closed: false, start: "10:00", end: "14:00" },
    });
    const alerts = getBusinessHoursAlerts(outsideLimits);
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toContain("Sábados");
    expect(alerts[1]).toContain("Domingos y festivos");
  });

  it("no alerta por los valores de hora conservados en un bloque cerrado", () => {
    const closed = scheduleWith({
      weekdays: { closed: true, start: "00:00", end: "23:59" },
      saturday: { closed: true, start: "00:00", end: "23:59" },
    });
    expect(getBusinessHoursAlerts(closed)).toEqual([]);
    expect(validateBusinessHoursBlock(closed.weekdays)).toBeNull();
  });
});
