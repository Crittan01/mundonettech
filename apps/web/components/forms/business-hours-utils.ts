export const BUSINESS_HOURS_MAX_LENGTH = 200;

export const BUSINESS_HOURS_BLOCK_KEYS = ["weekdays", "saturday", "sundayHolidays"] as const;

export type BusinessHoursBlockKey = (typeof BUSINESS_HOURS_BLOCK_KEYS)[number];

export interface BusinessHoursBlock {
  readonly closed: boolean;
  readonly start: string;
  readonly end: string;
}

export type BusinessHoursSchedule = Readonly<Record<BusinessHoursBlockKey, BusinessHoursBlock>>;

export const BUSINESS_HOURS_BLOCK_LABELS: Readonly<Record<BusinessHoursBlockKey, string>> = {
  weekdays: "Lunes a viernes",
  saturday: "Sábados",
  sundayHolidays: "Domingos y festivos",
};

export const DEFAULT_BUSINESS_HOURS_SCHEDULE: BusinessHoursSchedule = {
  weekdays: { closed: false, start: "08:00", end: "18:00" },
  saturday: { closed: false, start: "09:00", end: "13:00" },
  sundayHolidays: { closed: true, start: "09:00", end: "13:00" },
};

export interface BusinessHoursDefaultState {
  readonly schedule: BusinessHoursSchedule;
  readonly serializedValue: string;
  readonly error: string | null;
}

export function timeToMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToTime(minutes: number): string | null {
  if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > 1439) return null;
  const wholeMinutes = BigInt(minutes);
  const hours = Number(wholeMinutes / 60n);
  const remainder = Number(wholeMinutes % 60n);
  return `${hours.toString().padStart(2, "0")}:${remainder.toString().padStart(2, "0")}`;
}

export function formatTime12Hour(value: string): string | null {
  if (timeToMinutes(value) === null) return null;
  const hour24 = Number(value.slice(0, 2));
  const hour12 = hour24 % 12 || 12;
  const period = hour24 < 12 ? "a. m." : "p. m.";
  return `${hour12}:${value.slice(3)} ${period}`;
}

function parse12HourTime(value: string): string | null {
  const match = /^(0?[1-9]|1[0-2]):([0-5]\d)\s*([ap])\.?\s*m\.?$/i.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const period = match[3]?.toLocaleLowerCase("es-CO");
  const hour24 = (hour % 12) + (period === "p" ? 12 : 0);
  return `${hour24.toString().padStart(2, "0")}:${match[2]}`;
}

function closedBlock(block: BusinessHoursBlock): BusinessHoursBlock {
  return { ...block, closed: true };
}

function parseBlockValue(value: string, fallback: BusinessHoursBlock): BusinessHoursBlock | null {
  const trimmed = value.trim();
  if (/^cerrados?$/i.test(trimmed)) return closedBlock(fallback);
  const range = /^(.+?)\s*[–—-]\s*(.+)$/.exec(trimmed);
  if (!range) return null;
  const start = parse12HourTime(range[1] ?? "");
  const end = parse12HourTime(range[2] ?? "");
  return start && end ? { closed: false, start, end } : null;
}

export function parseBusinessHours(value: string): BusinessHoursSchedule | null {
  const withoutTimeZone = value.trim().replace(/\s*\(hora\s+colombia\)\s*$/i, "");
  if (!withoutTimeZone.trim()) return null;

  const schedule: {
    -readonly [Key in BusinessHoursBlockKey]: BusinessHoursBlock;
  } = {
    weekdays: closedBlock(DEFAULT_BUSINESS_HOURS_SCHEDULE.weekdays),
    saturday: closedBlock(DEFAULT_BUSINESS_HOURS_SCHEDULE.saturday),
    sundayHolidays: closedBlock(DEFAULT_BUSINESS_HOURS_SCHEDULE.sundayHolidays),
  };
  const seen = new Set<BusinessHoursBlockKey>();
  const segments = withoutTimeZone.split("·");

  for (const rawSegment of segments) {
    const segment = rawSegment.trim();
    const weekdayMatch =
      /^(?:lun(?:es)?\s*[–—-]\s*vie(?:rnes)?|lunes\s+a\s+viernes)\s*:?\s+(.+)$/i.exec(segment);
    const saturdayMatch = /^s[áa]b(?:ado(?:s)?)?\.?\s*:?\s+(.+)$/i.exec(segment);
    const sundayMatch =
      /^dom(?:ingos?)?\.?(?:\s+(?:y|e)\s+festivos|\s+festivos)?\s*:?\s+(.+)$/i.exec(segment);
    let key: BusinessHoursBlockKey;
    let blockValue: string | undefined;
    if (weekdayMatch) {
      key = "weekdays";
      blockValue = weekdayMatch[1];
    } else if (saturdayMatch) {
      key = "saturday";
      blockValue = saturdayMatch[1];
    } else if (sundayMatch) {
      key = "sundayHolidays";
      blockValue = sundayMatch[1];
    } else {
      return null;
    }
    if (seen.has(key) || !blockValue) return null;
    const block = parseBlockValue(blockValue, DEFAULT_BUSINESS_HOURS_SCHEDULE[key]);
    if (!block) return null;
    seen.add(key);
    schedule[key] = block;
  }

  return seen.size > 0 ? schedule : null;
}

export function formatBusinessHours(schedule: BusinessHoursSchedule): string {
  const shortLabels: Readonly<Record<BusinessHoursBlockKey, string>> = {
    weekdays: "Lun–Vie",
    saturday: "Sáb",
    sundayHolidays: "Dom y festivos",
  };
  const segments: string[] = [];

  for (const key of BUSINESS_HOURS_BLOCK_KEYS) {
    const block = schedule[key];
    if (block.closed) {
      segments.push(`${shortLabels[key]} cerrado`);
      continue;
    }
    const start = formatTime12Hour(block.start);
    const end = formatTime12Hour(block.end);
    if (!start || !end) return "";
    segments.push(`${shortLabels[key]} ${start} – ${end}`);
  }

  return `${segments.join(" · ")} (hora Colombia)`;
}

export function validateBusinessHoursBlock(block: BusinessHoursBlock): string | null {
  if (block.closed) return null;
  const start = timeToMinutes(block.start);
  const end = timeToMinutes(block.end);
  if (start === null || end === null) return "Usa horas válidas en formato HH:MM.";
  return start >= end ? "La hora de cierre debe ser posterior a la hora de apertura." : null;
}

export function validateBusinessHoursText(value: string): string | null {
  if (!value.trim()) {
    return "El horario no puede quedar vacío. Configura los bloques o marca cada día como cerrado.";
  }
  if (value.length > BUSINESS_HOURS_MAX_LENGTH) {
    return `El horario tiene ${value.length} caracteres; el máximo permitido es ${BUSINESS_HOURS_MAX_LENGTH}.`;
  }
  return null;
}

export function validateBusinessHours(schedule: BusinessHoursSchedule): readonly string[] {
  const errors = BUSINESS_HOURS_BLOCK_KEYS.flatMap((key) => {
    const error = validateBusinessHoursBlock(schedule[key]);
    return error ? [`${BUSINESS_HOURS_BLOCK_LABELS[key]}: ${error}`] : [];
  });
  const serializedValue = formatBusinessHours(schedule);
  const textError = validateBusinessHoursText(serializedValue);
  if (textError && (errors.length === 0 || serializedValue.length > BUSINESS_HOURS_MAX_LENGTH)) {
    errors.push(textError);
  }
  return errors;
}

export function getBusinessHoursAlerts(schedule: BusinessHoursSchedule): readonly string[] {
  const alerts: string[] = [];
  const weekdays = schedule.weekdays;
  if (!weekdays.closed) {
    const start = timeToMinutes(weekdays.start);
    const end = timeToMinutes(weekdays.end);
    if (start !== null && end !== null && (start < 7 * 60 || end > 19 * 60)) {
      alerts.push(
        "Lunes a viernes: el horario supera el rango preventivo de 7:00 a. m. a 7:00 p. m. de la Ley 2300 de 2023.",
      );
    }
  }

  const saturday = schedule.saturday;
  if (!saturday.closed) {
    const start = timeToMinutes(saturday.start);
    const end = timeToMinutes(saturday.end);
    if (start !== null && end !== null && (start < 8 * 60 || end > 15 * 60)) {
      alerts.push(
        "Sábados: el horario supera el rango preventivo de 8:00 a. m. a 3:00 p. m. de la Ley 2300 de 2023.",
      );
    }
  }

  if (!schedule.sundayHolidays.closed) {
    alerts.push(
      "Domingos y festivos: la Ley 2300 de 2023 desaconseja realizar contactos comerciales en estos días.",
    );
  }
  return alerts;
}

export function resolveBusinessHoursDefault(
  defaultValue?: string | null,
): BusinessHoursDefaultState {
  const rawValue = defaultValue?.trim() ?? "";
  if (!rawValue) {
    return {
      schedule: DEFAULT_BUSINESS_HOURS_SCHEDULE,
      serializedValue: formatBusinessHours(DEFAULT_BUSINESS_HOURS_SCHEDULE),
      error: null,
    };
  }

  const schedule = parseBusinessHours(rawValue);
  if (!schedule) {
    const lengthError = validateBusinessHoursText(rawValue);
    return {
      schedule: DEFAULT_BUSINESS_HOURS_SCHEDULE,
      serializedValue: rawValue,
      error: `No pudimos interpretar el horario guardado. Ajusta cualquier control para generarlo de nuevo.${
        lengthError ? ` ${lengthError}` : ""
      }`,
    };
  }

  const serializedValue = formatBusinessHours(schedule);
  return { schedule, serializedValue, error: validateBusinessHoursText(serializedValue) };
}
