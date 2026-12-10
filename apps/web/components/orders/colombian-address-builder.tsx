"use client";

import {
  COLOMBIA_CARDINAL_POINTS,
  COLOMBIA_DESTINATION_CONFIG,
  COLOMBIA_DESTINATION_FIELD_META,
  COLOMBIA_DESTINATION_TYPES,
  COLOMBIA_VIA_TYPES,
  composeStructuredRuralAddress,
  composeStructuredUrbanAddress,
  inferBogotaLocalityFromAddress,
  validateCruceNumber,
  validateViaNumber,
  type CityZone,
  type ColombiaDestinationField,
  type ColombiaDestinationType,
  type ColombiaViaType,
} from "@mundonettech/core";
import { Building2, MapPin, Trees } from "lucide-react";
import { useState } from "react";

import { FieldErrors } from "@/components/auth/form-message";
import {
  droppedText,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "../forms/input-guards";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

export interface ColombianAddressBuilderProps {
  readonly addressLine1: string;
  readonly onAddressLine1Change: (next: string) => void;
  readonly onBogotaLocalitySuggested?: (zone: CityZone) => void;
  readonly isBogota: boolean;
  readonly required: boolean;
  readonly disabled: boolean;
  readonly error?: string | undefined;
  readonly onBlurField?: () => void;
}

export function ColombianAddressBuilder({
  addressLine1,
  onAddressLine1Change,
  onBogotaLocalitySuggested,
  isBogota,
  required,
  disabled,
  error,
  onBlurField,
}: ColombianAddressBuilderProps) {
  const [mode, setMode] = useState<"structured" | "manual">(() =>
    addressLine1.trim().length > 0 ? "manual" : "structured",
  );
  const [addressKind, setAddressKind] = useState<"urban" | "rural">("urban");

  // Urban structured state
  const [viaType, setViaType] = useState<ColombiaViaType>("Calle");
  const [viaNumber, setViaNumber] = useState("");
  const [viaBis, setViaBis] = useState(false);
  const [viaCardinal, setViaCardinal] = useState("");
  const [cruceNumber, setCruceNumber] = useState("");
  const [cruceCardinal, setCruceCardinal] = useState("");
  const [destinationType, setDestinationType] = useState<ColombiaDestinationType>("casa");
  const [destFields, setDestFields] = useState<Partial<Record<ColombiaDestinationField, string>>>(
    {},
  );
  const [touchedVia, setTouchedVia] = useState(false);
  const [touchedCruce, setTouchedCruce] = useState(false);

  // Rural structured state
  const [vereda, setVereda] = useState("");
  const [finca, setFinca] = useState("");
  const [ruralRef, setRuralRef] = useState("");
  const [ruralAltPhone, setRuralAltPhone] = useState("");
  const [touchedRural, setTouchedRural] = useState(false);

  function emitUrban(overrides?: {
    viaType?: ColombiaViaType;
    viaNumber?: string;
    viaBis?: boolean;
    viaCardinal?: string;
    cruceNumber?: string;
    cruceCardinal?: string;
    destFields?: Partial<Record<ColombiaDestinationField, string>>;
  }) {
    const nextViaType = overrides?.viaType ?? viaType;
    const nextViaNumber = overrides?.viaNumber ?? viaNumber;
    const nextViaBis = overrides?.viaBis ?? viaBis;
    const nextViaCardinal = overrides?.viaCardinal ?? viaCardinal;
    const nextCruceNumber = overrides?.cruceNumber ?? cruceNumber;
    const nextCruceCardinal = overrides?.cruceCardinal ?? cruceCardinal;
    const nextDestFields = overrides?.destFields ?? destFields;

    const composed = composeStructuredUrbanAddress({
      viaType: nextViaType,
      viaNumber: nextViaNumber,
      viaBis: nextViaBis,
      viaCardinal: nextViaCardinal,
      cruceNumber: nextCruceNumber,
      cruceCardinal: nextCruceCardinal,
      destination: nextDestFields,
    });
    onAddressLine1Change(composed);

    if (isBogota && onBogotaLocalitySuggested && nextViaNumber && nextCruceNumber) {
      const inferred = inferBogotaLocalityFromAddress({
        viaType: nextViaType,
        viaNumber: nextViaNumber,
        viaCardinal: nextViaCardinal,
        cruceNumber: nextCruceNumber,
        cruceCardinal: nextCruceCardinal,
      });
      if (inferred) onBogotaLocalitySuggested(inferred);
    }
  }

  function emitRural(overrides?: {
    vereda?: string;
    finca?: string;
    reference?: string;
    altPhoneDigits?: string;
  }) {
    const composed = composeStructuredRuralAddress({
      vereda: overrides?.vereda ?? vereda,
      finca: overrides?.finca ?? finca,
      reference: overrides?.reference ?? ruralRef,
      altPhoneDigits: overrides?.altPhoneDigits ?? ruralAltPhone,
    });
    onAddressLine1Change(composed);
  }

  const viaError = touchedVia && addressKind === "urban" ? validateViaNumber(viaNumber) : null;
  const cruceError =
    touchedCruce && addressKind === "urban" ? validateCruceNumber(cruceNumber) : null;
  const ruralRefError =
    touchedRural &&
    addressKind === "rural" &&
    ruralRef.trim().length > 0 &&
    ruralRef.trim().length < 20
      ? "Describe cómo llegar en al menos 20 caracteres (ej. frente al puente, casa portón verde)."
      : null;

  const destinationConfig = COLOMBIA_DESTINATION_CONFIG[destinationType];
  const visibleDestFields: readonly ColombiaDestinationField[] = [
    ...destinationConfig.required,
    ...destinationConfig.optional,
  ];

  if (mode === "manual") {
    return (
      <div className="space-y-2 sm:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="checkout-address">
            Dirección de envío {required ? <span className="text-destructive">*</span> : null}
          </Label>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setMode("structured")}
            className="text-xs font-medium text-primary underline underline-offset-2 hover:text-primary/80"
          >
            Usar asistente por vía y cruce
          </button>
        </div>
        <Input
          id="checkout-address"
          name="addressLine1"
          autoComplete="address-line1"
          value={addressLine1}
          onChange={(event) => onAddressLine1Change(event.target.value)}
          onBlur={onBlurField}
          placeholder="Ej. Calle 93 # 13-24, Apto 401"
          minLength={required ? 5 : undefined}
          maxLength={200}
          required={required}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "checkout-address-error" : "checkout-address-help"}
        />
        <p id="checkout-address-help" className="text-xs text-muted-foreground">
          Incluye calle/carrera, número, placa y apartamento, torre o casa.
        </p>
        <FieldErrors id="checkout-address-error" messages={error ? [error] : undefined} />
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-xl border border-border bg-secondary/20 p-4 sm:col-span-2">
      <input type="hidden" name="addressLine1" value={addressLine1} readOnly />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-foreground">
            Dirección de envío {required ? <span className="text-destructive">*</span> : null}
          </p>
          <p className="text-xs text-muted-foreground">
            Arma tu dirección en formato colombiano para evitar devoluciones del mensajero.
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setMode("manual")}
          className="text-xs font-medium text-primary underline underline-offset-2 hover:text-primary/80"
        >
          Escribir en una sola línea
        </button>
      </div>

      <div
        role="radiogroup"
        aria-label="Tipo de zona de la dirección"
        className="grid grid-cols-2 gap-2"
      >
        <button
          type="button"
          role="radio"
          aria-checked={addressKind === "urban"}
          disabled={disabled}
          onClick={() => {
            setAddressKind("urban");
            emitUrban();
          }}
          className={`flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition-colors ${
            addressKind === "urban"
              ? "border-primary bg-primary/10 font-semibold text-foreground"
              : "border-border bg-card text-muted-foreground hover:border-primary/40"
          }`}
        >
          <Building2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block leading-tight">Urbana</span>
            <span className="block text-xs font-normal text-muted-foreground">
              Calle, Carrera, Avenida
            </span>
          </span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={addressKind === "rural"}
          disabled={disabled}
          onClick={() => {
            setAddressKind("rural");
            emitRural();
          }}
          className={`flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition-colors ${
            addressKind === "rural"
              ? "border-primary bg-primary/10 font-semibold text-foreground"
              : "border-border bg-card text-muted-foreground hover:border-primary/40"
          }`}
        >
          <Trees className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block leading-tight">Rural</span>
            <span className="block text-xs font-normal text-muted-foreground">
              Vereda, corregimiento, finca
            </span>
          </span>
        </button>
      </div>

      {addressKind === "urban" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="space-y-1.5 sm:col-span-4">
              <Label htmlFor="checkout-via-type">Tipo de vía</Label>
              <Select
                id="checkout-via-type"
                value={viaType}
                disabled={disabled}
                onChange={(event) => {
                  const next = event.target.value as ColombiaViaType;
                  setViaType(next);
                  emitUrban({ viaType: next });
                }}
              >
                {COLOMBIA_VIA_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="checkout-via-number">
                Número vía {required ? <span className="text-destructive">*</span> : null}
              </Label>
              <Input
                id="checkout-via-number"
                value={viaNumber}
                placeholder="Ej. 93 o 7A"
                maxLength={10}
                disabled={disabled}
                aria-invalid={viaError ? true : undefined}
                aria-describedby={viaError ? "checkout-via-number-error" : undefined}
                onChange={(event) => {
                  const cleaned = event.target.value
                    .toUpperCase()
                    .replace(/[^0-9A-Z]/g, "")
                    .slice(0, 10);
                  setViaNumber(cleaned);
                  emitUrban({ viaNumber: cleaned });
                }}
                onBlur={() => {
                  setTouchedVia(true);
                  onBlurField?.();
                }}
              />
              {viaError ? (
                <p id="checkout-via-number-error" role="alert" className="text-xs text-destructive">
                  {viaError}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <span className="block text-sm font-medium text-foreground">Bis</span>
              <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-input bg-card px-3 text-sm font-medium text-foreground has-[:checked]:border-primary has-[:checked]:bg-primary/10">
                <input
                  type="checkbox"
                  checked={viaBis}
                  disabled={disabled}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setViaBis(checked);
                    emitUrban({ viaBis: checked });
                  }}
                  className="size-4 accent-primary"
                />
                Bis
              </label>
            </div>
            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="checkout-via-cardinal">Orientación</Label>
              <Select
                id="checkout-via-cardinal"
                value={viaCardinal}
                disabled={disabled}
                onChange={(event) => {
                  const next = event.target.value;
                  setViaCardinal(next);
                  emitUrban({ viaCardinal: next });
                }}
              >
                {COLOMBIA_CARDINAL_POINTS.map((point) => (
                  <option key={point || "none"} value={point}>
                    {point || "Ninguna"}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="space-y-1.5 sm:col-span-6">
              <Label htmlFor="checkout-cruce-number">
                # Cruce y placa {required ? <span className="text-destructive">*</span> : null}
              </Label>
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-card font-mono text-sm font-semibold text-muted-foreground"
                >
                  #
                </span>
                <Input
                  id="checkout-cruce-number"
                  value={cruceNumber}
                  placeholder="Ej. 13-24"
                  maxLength={20}
                  disabled={disabled}
                  aria-invalid={cruceError ? true : undefined}
                  aria-describedby={cruceError ? "checkout-cruce-number-error" : undefined}
                  onChange={(event) => {
                    const cleaned = event.target.value
                      .toUpperCase()
                      .replace(/[^0-9A-Z-]/g, "")
                      .slice(0, 20);
                    setCruceNumber(cleaned);
                    emitUrban({ cruceNumber: cleaned });
                  }}
                  onBlur={() => {
                    setTouchedCruce(true);
                    onBlurField?.();
                  }}
                />
              </div>
              {cruceError ? (
                <p
                  id="checkout-cruce-number-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {cruceError}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="checkout-cruce-cardinal">Orientación cruce</Label>
              <Select
                id="checkout-cruce-cardinal"
                value={cruceCardinal}
                disabled={disabled}
                onChange={(event) => {
                  const next = event.target.value;
                  setCruceCardinal(next);
                  emitUrban({ cruceCardinal: next });
                }}
              >
                {COLOMBIA_CARDINAL_POINTS.map((point) => (
                  <option key={point || "none"} value={point}>
                    {point || "Ninguna"}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="checkout-destination-type">Tipo de inmueble</Label>
              <Select
                id="checkout-destination-type"
                value={destinationType}
                disabled={disabled}
                onChange={(event) => {
                  const next = event.target.value as ColombiaDestinationType;
                  setDestinationType(next);
                }}
              >
                {COLOMBIA_DESTINATION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {COLOMBIA_DESTINATION_CONFIG[type].label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {visibleDestFields.map((fieldKey) => {
              const meta = COLOMBIA_DESTINATION_FIELD_META[fieldKey];
              const isFieldRequired = destinationConfig.required.includes(fieldKey);
              return (
                <div key={fieldKey} className="space-y-1.5">
                  <Label htmlFor={`checkout-dest-${fieldKey}`}>
                    {meta.label}
                    {isFieldRequired ? (
                      <span className="text-destructive"> *</span>
                    ) : (
                      <span className="font-normal text-muted-foreground"> (opcional)</span>
                    )}
                  </Label>
                  <Input
                    id={`checkout-dest-${fieldKey}`}
                    value={destFields[fieldKey] ?? ""}
                    placeholder={meta.placeholder}
                    maxLength={meta.maxLength}
                    disabled={disabled}
                    onChange={(event) => {
                      const nextFields = { ...destFields, [fieldKey]: event.target.value };
                      setDestFields(nextFields);
                      emitUrban({ destFields: nextFields });
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="checkout-rural-vereda">
              Vereda o corregimiento {required ? <span className="text-destructive">*</span> : null}
            </Label>
            <Input
              id="checkout-rural-vereda"
              value={vereda}
              placeholder="Ej. Vereda El Roble"
              maxLength={100}
              disabled={disabled}
              onChange={(event) => {
                setVereda(event.target.value);
                emitRural({ vereda: event.target.value });
              }}
              onBlur={() => {
                setTouchedRural(true);
                onBlurField?.();
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="checkout-rural-finca">
              Finca o lugar <span className="font-normal text-muted-foreground">(opcional)</span>
            </Label>
            <Input
              id="checkout-rural-finca"
              value={finca}
              placeholder="Ej. Finca Las Flores"
              maxLength={100}
              disabled={disabled}
              onChange={(event) => {
                setFinca(event.target.value);
                emitRural({ finca: event.target.value });
              }}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="checkout-rural-reference">
              Indicaciones para llegar{" "}
              {required ? <span className="text-destructive">*</span> : null}
            </Label>
            <Input
              id="checkout-rural-reference"
              value={ruralRef}
              placeholder="Ej. A 200 m del puente peatonal, casa blanca con portón negro"
              maxLength={160}
              disabled={disabled}
              aria-invalid={ruralRefError ? true : undefined}
              onChange={(event) => {
                setRuralRef(event.target.value);
                emitRural({ reference: event.target.value });
              }}
              onBlur={() => {
                setTouchedRural(true);
                onBlurField?.();
              }}
            />
            {ruralRefError ? (
              <p role="alert" className="text-xs text-destructive">
                {ruralRefError}
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="checkout-rural-phone">
              Teléfono alternativo en la zona{" "}
              <span className="font-normal text-muted-foreground">(opcional)</span>
            </Label>
            <Input
              id="checkout-rural-phone"
              inputMode="numeric"
              value={ruralAltPhone}
              placeholder="Ej. 3001234567"
              maxLength={10}
              disabled={disabled}
              onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
              onBeforeInput={(event) => {
                const { nativeEvent } = event;
                const data =
                  "data" in nativeEvent && typeof nativeEvent.data === "string"
                    ? nativeEvent.data
                    : null;
                if (data && !/^[0-9]+$/.test(data)) event.preventDefault();
              }}
              onPaste={(event) => {
                event.preventDefault();
                const merged = valueWithInsertedText(event.currentTarget, pastedText(event));
                const digits = merged.replace(/\D/g, "").slice(0, 10);
                setRuralAltPhone(digits);
                emitRural({ altPhoneDigits: digits });
              }}
              onDrop={(event) => {
                event.preventDefault();
                const merged = valueWithInsertedText(event.currentTarget, droppedText(event));
                const digits = merged.replace(/\D/g, "").slice(0, 10);
                setRuralAltPhone(digits);
                emitRural({ altPhoneDigits: digits });
              }}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "").slice(0, 10);
                setRuralAltPhone(digits);
                emitRural({ altPhoneDigits: digits });
              }}
            />
          </div>
        </div>
      )}

      {addressLine1 ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground"
        >
          <MapPin className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <p className="min-w-0 break-words">
            <span className="font-medium text-muted-foreground">Dirección para la guía:</span>{" "}
            <span className="font-semibold">{addressLine1}</span>
          </p>
        </div>
      ) : null}

      <FieldErrors id="checkout-address-error" messages={error ? [error] : undefined} />
    </div>
  );
}
