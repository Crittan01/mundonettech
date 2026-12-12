"use client";

import {
  TOP_COLOMBIAN_MUNICIPALITY_CODES,
  defaultPostalCodeForMunicipality,
  formatCopCents,
  formatDaneDisplayName,
  getCityZone,
  getCityZoneCatalog,
  inferBogotaLocalityFromNeighborhood,
  inferBogotaLocalityFromPostalCode,
  normalizePersonName,
  parseCoordinateE6,
  validatePersonName,
  type CityZone,
} from "@mundonettech/core";
import { Check, MapPin, ShieldAlert, Sparkles } from "lucide-react";
import Link from "next/link";
import {
  startTransition,
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { FieldErrors, FormMessage } from "@/components/auth/form-message";
import { TurnstileField } from "@/components/auth/turnstile-field";
import {
  ColombianDocumentInput,
  ColombianPhoneInput,
  DaneCombobox,
  TitleCaseInput,
  ValidatedEmailInput,
  type ColombianDocumentType,
  type DaneOption,
} from "../forms";
import { ColombianAddressBuilder } from "./colombian-address-builder";
import { ShippingCarrierSelector } from "./shipping-carrier-selector";
import {
  validateColombianPhone,
  validateDocumentNumber,
  validateEmail,
} from "../forms/identity-utils";
import {
  droppedText,
  isEditingKey,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "../forms/input-guards";
import { sanitizeStrictIntegerInput } from "../forms/numeric-utils";
import { PaymentMethodBadges } from "@/components/layout/payment-method-badges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  confirmCheckoutAction,
  quoteCheckoutShippingAction,
  quoteLocalDeliveryAction,
  type CheckoutShippingQuoteActionState,
} from "@/lib/actions/checkout";
import { initialActionState } from "@/lib/action-state";
import type { StorefrontCheckoutPreview } from "@/lib/checkout";
import { useHydrated } from "@/lib/use-hydrated";

const flexPromiseDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

function describedBy(...ids: (string | false | null | undefined)[]): string | undefined {
  const joined = ids.filter(Boolean).join(" ");
  return joined || undefined;
}

type CheckoutDocumentType = Extract<ColombianDocumentType, "CC" | "NIT" | "CE" | "TI" | "PP">;
type InlineErrors = Record<string, string[]>;

const checkoutDocumentTypes = ["CC", "NIT", "CE", "TI", "PP"] as const;
const documentTypeCodes: Readonly<Record<CheckoutDocumentType, string>> = {
  CC: "13",
  NIT: "31",
  CE: "22",
  TI: "12",
  PP: "41",
};

export function sanitizeCoordinateInput(value: string): string {
  const replaced = value.replace(/,/g, ".");
  let result = "";
  let hasDot = false;
  for (const char of replaced) {
    if (char === "-" && result.length === 0) {
      result += char;
    } else if (char === "." && !hasDot) {
      hasDot = true;
      result += char;
    } else if (char >= "0" && char <= "9") {
      result += char;
    }
  }
  return result.slice(0, 24);
}

export function sanitizeCheckoutPostalCodeInput(value: string): string {
  return sanitizeStrictIntegerInput(value).slice(0, 6);
}

export function checkoutPostalCodeWithInsertedText(
  input: HTMLInputElement,
  text: string,
): string | null {
  const inserted = text.trim();
  if (!/^[0-9]+$/.test(inserted)) return null;
  const candidate = valueWithInsertedText(input, inserted);
  return /^\d{1,6}$/.test(candidate) ? candidate : null;
}

export function coordinateWithInsertedText(input: HTMLInputElement, text: string): string | null {
  const inserted = text.trim();
  if (!/^[0-9.,-]+$/.test(inserted)) return null;
  const candidate = valueWithInsertedText(input, inserted).replace(/,/g, ".");
  return candidate.length <= 24 && /^-?\d*\.?\d*$/.test(candidate) ? candidate : null;
}

function beforeInputText(event: FormEvent<HTMLInputElement>): string | null {
  const native = event.nativeEvent;
  return "data" in native && typeof native.data === "string" ? native.data : null;
}

function rejectInvalidCheckoutPostalCodeBeforeInput(event: FormEvent<HTMLInputElement>): void {
  const text = beforeInputText(event);
  if (text && checkoutPostalCodeWithInsertedText(event.currentTarget, text) === null) {
    event.preventDefault();
  }
}

function rejectInvalidCoordinateBeforeInput(event: FormEvent<HTMLInputElement>): void {
  const text = beforeInputText(event);
  if (text && coordinateWithInsertedText(event.currentTarget, text) === null) {
    event.preventDefault();
  }
}

function handleCoordinateKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
  rejectInvalidKey(event, /^[0-9.,-]$/);
  if (event.defaultPrevented || isEditingKey(event) || event.key.length !== 1) return;
  if (coordinateWithInsertedText(event.currentTarget, event.key) === null) {
    event.preventDefault();
  }
}

export function checkoutDocumentTypeCode(value: string): string {
  return isCheckoutDocumentType(value) ? documentTypeCodes[value] : value;
}

function isCheckoutDocumentType(value: string): value is CheckoutDocumentType {
  return (checkoutDocumentTypes as readonly string[]).includes(value);
}

export function checkoutDocumentTypeFromCode(value: string): CheckoutDocumentType {
  const match = checkoutDocumentTypes.find((type) => documentTypeCodes[type] === value);
  return match ?? "CC";
}

export function serializeCheckoutFormData(formData: FormData): FormData {
  const serialized = new FormData();
  for (const [key, value] of formData.entries()) {
    serialized.append(
      key,
      key === "buyerDocumentType" && typeof value === "string"
        ? checkoutDocumentTypeCode(value)
        : value,
    );
  }
  return serialized;
}

export interface CheckoutContactValidationInput {
  readonly email: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly recipientName: string;
  readonly phoneE164: string;
  readonly buyerDocumentType: string;
  readonly buyerDocumentNumber: string;
  readonly buyerTaxRegime: string;
  readonly storeTaxRegime: string;
  readonly method: "HOME_DELIVERY" | "LOCAL_DELIVERY" | "CLICK_COLLECT";
  readonly departmentCode: string;
  readonly municipalityCode: string;
  readonly municipalityDepartmentCode?: string | undefined;
  readonly localityCode?: string | undefined;
  readonly addressLine1: string;
  readonly postalCode: string;
}

export function validateCheckoutContact(
  input: CheckoutContactValidationInput,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const emailError = validateEmail(input.email, true);
  if (emailError) errors.email = emailError;
  const givenNameError = validatePersonName(input.givenName, {
    label: "tu nombre",
    maxWords: 3,
    required: true,
  });
  if (givenNameError) errors.givenName = givenNameError;
  const familyNameError = validatePersonName(input.familyName, {
    label: "tu apellido",
    maxWords: 3,
    required: true,
  });
  if (familyNameError) errors.familyName = familyNameError;
  const recipientError = validatePersonName(input.recipientName, {
    label: "el nombre de quien recibe",
    maxWords: 5,
    required: true,
  });
  if (recipientError) errors.recipientName = recipientError;
  const phoneError = validateColombianPhone(input.phoneE164, true);
  if (phoneError) errors.phoneE164 = phoneError;

  const documentRequired =
    input.method !== "CLICK_COLLECT" ||
    input.storeTaxRegime === "RESPONSABLE_IVA" ||
    input.buyerTaxRegime !== "";
  const documentType = checkoutDocumentTypeFromCode(input.buyerDocumentType);
  const documentError = validateDocumentNumber(
    documentType,
    documentType === "NIT" && /^\d{6,10}$/.test(input.buyerDocumentNumber)
      ? `${input.buyerDocumentNumber}-`
      : input.buyerDocumentNumber,
    documentRequired,
  );
  if (documentError) errors.buyerDocumentNumber = documentError;
  if (input.storeTaxRegime === "RESPONSABLE_IVA" && !input.buyerTaxRegime) {
    errors.buyerTaxRegime = "Selecciona el régimen de IVA del comprador.";
  }

  if (input.method !== "CLICK_COLLECT") {
    if (!input.departmentCode) {
      errors.departmentCode = "Selecciona un departamento para el envío.";
    }
    if (!input.municipalityCode) {
      errors.municipalityCode = "Selecciona una ciudad o municipio para el envío.";
    } else if (input.municipalityDepartmentCode !== input.departmentCode) {
      errors.municipalityCode = "Selecciona una ciudad del departamento elegido.";
    }
    const zoneCatalog = input.municipalityCode ? getCityZoneCatalog(input.municipalityCode) : null;
    if (zoneCatalog && input.localityCode !== undefined) {
      if (!input.localityCode.trim()) {
        errors.localityCode = `Selecciona tu ${zoneCatalog.zoneLabel.toLowerCase()} para el envío.`;
      } else if (!getCityZone(input.municipalityCode, input.localityCode)) {
        errors.localityCode = `Selecciona una ${zoneCatalog.zoneLabel.toLowerCase()} válida.`;
      }
    }
    if (input.addressLine1.trim().length < 5) {
      errors.addressLine1 = "Ingresa una dirección de envío de al menos 5 caracteres.";
    }
    if (input.postalCode.trim() && !/^\d{6}$/.test(input.postalCode.trim())) {
      errors.postalCode = "El código postal debe tener exactamente 6 dígitos.";
    }
  }
  return errors;
}

export function validateCheckoutContactStep(
  input: CheckoutContactValidationInput,
  canPickup: boolean,
): Record<string, string> {
  const errors = validateCheckoutContact(input);
  const canChoosePickupNext =
    canPickup &&
    input.method === "HOME_DELIVERY" &&
    !input.departmentCode &&
    !input.municipalityCode &&
    !input.addressLine1.trim() &&
    !input.postalCode.trim();
  if (!canChoosePickupNext) return errors;
  delete errors.departmentCode;
  delete errors.municipalityCode;
  delete errors.localityCode;
  delete errors.addressLine1;
  if (
    input.storeTaxRegime !== "RESPONSABLE_IVA" &&
    !input.buyerTaxRegime &&
    !input.buyerDocumentNumber.trim()
  ) {
    delete errors.buyerDocumentNumber;
  }
  return errors;
}

export interface CheckoutDeliveryValidationInput {
  readonly method: "HOME_DELIVERY" | "LOCAL_DELIVERY" | "CLICK_COLLECT";
  readonly hasAvailablePickupLocation: boolean;
  readonly hasCurrentLocalQuote: boolean;
  readonly deliveryLatitude: string;
  readonly deliveryLongitude: string;
  readonly requireCurrentQuote?: boolean;
}

export function validateCheckoutDelivery(
  input: CheckoutDeliveryValidationInput,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.method === "CLICK_COLLECT" && !input.hasAvailablePickupLocation) {
    errors.clickCollectLocationId = "Selecciona una sede con stock completo para tu pedido.";
  }
  if (input.method !== "LOCAL_DELIVERY") return errors;

  try {
    parseCoordinateE6(input.deliveryLatitude, "deliveryLatitude", -90_000_000, 90_000_000);
  } catch {
    errors.deliveryLatitude = "Ingresa una latitud válida, por ejemplo 4.711000.";
  }
  try {
    parseCoordinateE6(input.deliveryLongitude, "deliveryLongitude", -180_000_000, 180_000_000);
  } catch {
    errors.deliveryLongitude = "Ingresa una longitud válida, por ejemplo -74.072100.";
  }
  if (
    input.requireCurrentQuote !== false &&
    !input.hasCurrentLocalQuote &&
    !errors.deliveryLatitude &&
    !errors.deliveryLongitude
  ) {
    errors.localDeliveryZoneId =
      "Cotiza una zona de envío propio vigente para estas coordenadas antes de continuar.";
  }
  return errors;
}

export function validateCheckoutConfirmation(
  termsAccepted: boolean,
  dataProcessingAccepted: boolean,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!termsAccepted) {
    errors.termsAccepted = "Debes aceptar los términos y condiciones para confirmar tu pedido.";
  }
  if (!dataProcessingAccepted) {
    errors.dataProcessingAccepted =
      "Debes autorizar el tratamiento de datos personales para continuar.";
  }
  return errors;
}

function inlineErrors(errors: Record<string, string>): InlineErrors {
  return Object.fromEntries(Object.entries(errors).map(([key, message]) => [key, [message]]));
}

const fieldFocusIds: Readonly<Record<string, string>> = {
  email: "checkout-email",
  givenName: "checkout-given-name",
  familyName: "checkout-family-name",
  recipientName: "checkout-recipient",
  phoneE164: "checkout-phone",
  buyerDocumentType: "checkout-document-number-type",
  buyerDocumentNumber: "checkout-document-number",
  buyerTaxRegime: "checkout-buyer-tax-regime",
  departmentCode: "checkout-department",
  municipalityCode: "checkout-municipality",
  localityCode: "checkout-locality",
  addressLine1: "checkout-via-number",
  postalCode: "checkout-postal-code",
  clickCollectLocationId: "checkout-pickup-locations",
  localDeliveryZoneId: "checkout-local-delivery-quote",
  deliveryLatitude: "delivery-latitude",
  deliveryLongitude: "delivery-longitude",
  termsAccepted: "checkout-terms",
  dataProcessingAccepted: "checkout-data-processing",
};

const steps = [
  { number: 1, label: "Contacto y dirección" },
  { number: 2, label: "Envío" },
  { number: 3, label: "Pago y confirmación" },
] as const;

const stepOneFieldKeys = new Set([
  "email",
  "givenName",
  "familyName",
  "recipientName",
  "phoneE164",
  "buyerDocumentType",
  "buyerDocumentNumber",
  "buyerTaxRegime",
  "departmentCode",
  "municipalityCode",
  "localityCode",
  "addressLine1",
  "addressLine2",
  "neighborhood",
  "postalCode",
]);

const stepTwoFieldKeys = new Set([
  "fulfillmentMethod",
  "selectedShippingQuoteId",
  "clickCollectLocationId",
  "localDeliveryZoneId",
  "deliveryLatitude",
  "deliveryLongitude",
  "deliveryNotes",
]);

const initialFlexQuoteState = { status: "idle", message: "", quotes: [] } as const;
const initialCarrierQuoteState: CheckoutShippingQuoteActionState = {
  status: "idle",
  message: "",
  offers: [],
  offersToken: "",
  quotedKey: "",
  estimated: false,
};

function resolveSavedAddressLocality(
  address:
    | {
        readonly municipalityCode: string;
        readonly localityCode: string | null;
        readonly postalCode: string | null;
        readonly neighborhood: string | null;
      }
    | undefined,
): string {
  if (!address) return "";
  if (address.localityCode) return address.localityCode;
  if (address.municipalityCode !== "11001") return "";
  return (
    inferBogotaLocalityFromPostalCode(address.postalCode ?? "")?.code ??
    inferBogotaLocalityFromNeighborhood(address.neighborhood ?? "")?.code ??
    ""
  );
}

export function CheckoutForm({
  preview,
  submissionId,
  turnstileSiteKey,
  turnstileNonce,
}: {
  preview: StorefrontCheckoutPreview;
  submissionId: string;
  turnstileSiteKey: string;
  turnstileNonce: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(confirmCheckoutAction, initialActionState);
  const [step, setStep] = useState(1);
  const [fieldErrors, setFieldErrors] = useState<InlineErrors>({});
  const values = state.values;
  const customer = preview.customer;
  const savedAddresses = useMemo(
    () => (customer?.authenticated ? (preview.savedAddresses ?? []) : []),
    [customer?.authenticated, preview.savedAddresses],
  );
  const defaultSavedAddress = savedAddresses.find((addr) => addr.isDefault) ?? savedAddresses[0];
  const defaultRecipient =
    defaultSavedAddress?.recipientName ??
    (customer?.givenName && customer?.familyName
      ? `${customer.givenName} ${customer.familyName}`
      : "");

  const [selectedAddressId, setSelectedAddressId] = useState(defaultSavedAddress?.id ?? "");
  const [savedAddressRevision, setSavedAddressRevision] = useState(0);
  const [departmentSyncRevision, setDepartmentSyncRevision] = useState(0);
  const [municipalitySyncRevision, setMunicipalitySyncRevision] = useState(0);
  const [email, setEmail] = useState(values?.email ?? customer?.email ?? "");
  const [givenName, setGivenName] = useState(values?.givenName ?? customer?.givenName ?? "");
  const [familyName, setFamilyName] = useState(values?.familyName ?? customer?.familyName ?? "");
  const [recipientName, setRecipientName] = useState(values?.recipientName ?? defaultRecipient);
  const [recipientCustomized, setRecipientCustomized] = useState(
    Boolean(values?.recipientName || defaultSavedAddress?.recipientName),
  );
  const [phoneE164, setPhoneE164] = useState(
    values?.phoneE164 ?? defaultSavedAddress?.phoneE164 ?? customer?.phoneE164 ?? "",
  );
  const [buyerDocumentType, setBuyerDocumentType] = useState(
    values?.buyerDocumentType ?? customer?.documentType ?? "13",
  );
  const [buyerDocumentNumber, setBuyerDocumentNumber] = useState(
    values?.buyerDocumentNumber ?? customer?.documentNumber ?? "",
  );
  const [buyerTaxRegime, setBuyerTaxRegime] = useState(values?.buyerTaxRegime ?? "");
  const [departmentCode, setDepartmentCode] = useState(
    values?.departmentCode ?? defaultSavedAddress?.departmentCode ?? "",
  );
  const [municipalityCode, setMunicipalityCode] = useState(
    values?.municipalityCode ?? defaultSavedAddress?.municipalityCode ?? "",
  );
  const initialLocalityCode =
    values?.localityCode ?? resolveSavedAddressLocality(defaultSavedAddress);
  const [localityCode, setLocalityCode] = useState(initialLocalityCode);
  const [localityCustomized, setLocalityCustomized] = useState(Boolean(initialLocalityCode));
  const [localityHint, setLocalityHint] = useState<string | null>(null);
  const [addressLine1, setAddressLine1] = useState(
    values?.addressLine1 ?? defaultSavedAddress?.addressLine1 ?? "",
  );
  const [addressLine2, setAddressLine2] = useState(
    values?.addressLine2 ?? defaultSavedAddress?.addressLine2 ?? "",
  );
  const [neighborhood, setNeighborhood] = useState(
    values?.neighborhood ?? defaultSavedAddress?.neighborhood ?? "",
  );
  const [postalCode, setPostalCode] = useState(
    values?.postalCode ?? defaultSavedAddress?.postalCode ?? "",
  );
  const [deliveryNotes, setDeliveryNotes] = useState(
    values?.deliveryNotes ?? defaultSavedAddress?.deliveryNotes ?? "",
  );
  const [termsAccepted, setTermsAccepted] = useState(values?.termsAccepted === "true");
  const [dataProcessingAccepted, setDataProcessingAccepted] = useState(
    values?.dataProcessingAccepted === "true",
  );
  const [advertisingAccepted, setAdvertisingAccepted] = useState(
    values?.advertisingAccepted === "on" || values?.advertisingAccepted === "true",
  );

  const [method, setMethod] = useState<"HOME_DELIVERY" | "LOCAL_DELIVERY" | "CLICK_COLLECT">(
    values?.fulfillmentMethod === "CLICK_COLLECT"
      ? "CLICK_COLLECT"
      : values?.fulfillmentMethod === "LOCAL_DELIVERY"
        ? "LOCAL_DELIVERY"
        : "HOME_DELIVERY",
  );
  const [flexZoneId, setFlexZoneId] = useState(values?.localDeliveryZoneId ?? "");
  const [deliveryLatitude, setDeliveryLatitude] = useState(values?.deliveryLatitude ?? "");
  const [deliveryLongitude, setDeliveryLongitude] = useState(values?.deliveryLongitude ?? "");
  const [quotesStale, setQuotesStale] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState("");
  const [quoteState, quoteAction, quotePending] = useActionState(
    quoteLocalDeliveryAction,
    initialFlexQuoteState,
  );
  const [carrierQuoteState, carrierQuoteAction, carrierQuotePending] = useActionState(
    quoteCheckoutShippingAction,
    initialCarrierQuoteState,
  );
  const [selectedShippingQuoteId, setSelectedShippingQuoteId] = useState(
    values?.selectedShippingQuoteId ?? "",
  );
  const [locationId, setLocationId] = useState(
    values?.clickCollectLocationId ??
      preview.pickupLocations.find((location) => location.available)?.id ??
      "",
  );
  const defaultPaymentMethod: "WOMPI" | "COD" | "BANK_TRANSFER" | "STORE_CREDIT" =
    preview.paymentMethods.wompiAccounts.length > 0
      ? "WOMPI"
      : preview.paymentMethods.codEnabled
        ? "COD"
        : preview.paymentMethods.bankTransferEnabled
          ? "BANK_TRANSFER"
          : preview.paymentMethods.storeCreditAvailableCents
            ? "STORE_CREDIT"
            : "COD";
  const [paymentMethod, setPaymentMethod] = useState<
    "WOMPI" | "COD" | "BANK_TRANSFER" | "STORE_CREDIT"
  >(
    ["WOMPI", "BANK_TRANSFER", "STORE_CREDIT"].includes(values?.paymentMethod ?? "")
      ? (values?.paymentMethod as "WOMPI" | "BANK_TRANSFER" | "STORE_CREDIT")
      : values?.paymentMethod === "COD" && preview.paymentMethods.codEnabled
        ? "COD"
        : defaultPaymentMethod,
  );
  const [wompiCredentialId, setWompiCredentialId] = useState(
    values?.wompiCredentialId ?? preview.paymentMethods.wompiAccounts[0]?.id ?? "",
  );
  const stepHeadingRefs = useRef<Record<number, HTMLHeadingElement | null>>({});
  const errorContainerRef = useRef<HTMLDivElement>(null);
  const checkoutForm = useRef<HTMLFormElement>(null);
  const submittingRef = useRef(false);
  const lastStepRef = useRef(step);
  const lastErrorStateRef = useRef(state);

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    setFieldErrors(state.fieldErrors ?? {});
    if (state.status === "error") {
      const errorKeys = Object.keys(state.fieldErrors ?? {});
      const hasStepOneFieldError = errorKeys.some((key) => stepOneFieldKeys.has(key));
      const hasStepTwoFieldError = errorKeys.some((key) => stepTwoFieldKeys.has(key));
      const mentionsStepOne = /cuenta registrada|inicia sesión/i.test(state.message);
      if (hasStepOneFieldError || mentionsStepOne) {
        setStep(1);
      } else if (hasStepTwoFieldError) {
        setStep(2);
      }
    }
  }

  useEffect(() => {
    if (!pending) {
      submittingRef.current = false;
    }
  }, [pending]);

  useEffect(() => {
    const isNewError = state !== lastErrorStateRef.current && state.status === "error";
    lastErrorStateRef.current = state;
    if (isNewError) {
      lastStepRef.current = step;
      errorContainerRef.current?.focus();
      return;
    }
    if (lastStepRef.current !== step) {
      lastStepRef.current = step;
      const heading = stepHeadingRefs.current[step];
      heading?.focus({ preventScroll: true });
      if (typeof window !== "undefined") {
        const formTop = checkoutForm.current?.getBoundingClientRect().top;
        if (formTop !== undefined && formTop < 88) {
          window.scrollTo({ top: Math.max(0, window.scrollY + formTop - 88), behavior: "auto" });
        }
      }
    }
  }, [state, step]);

  const departmentOptions = useMemo<readonly DaneOption[]>(
    () =>
      preview.departments.map((department) => ({
        code: department.code,
        name: department.name,
        departmentCode: department.code,
        departmentName: department.name,
        locationType: "DEPARTMENT",
      })),
    [preview.departments],
  );
  const municipalityOptions = useMemo<readonly DaneOption[]>(() => {
    const departmentNames = new Map(
      preview.departments.map((department) => [department.code, department.name]),
    );
    return preview.municipalities.map((municipality) => ({
      ...municipality,
      departmentName: departmentNames.get(municipality.departmentCode) ?? "",
    }));
  }, [preview.departments, preview.municipalities]);
  const selectedLocation = preview.pickupLocations.find((location) => location.id === locationId);
  const currentDestinationKey = `${departmentCode}:${municipalityCode}:${localityCode}`;
  const carrierQuotesStale =
    carrierQuoteState.quotedKey !== "" && carrierQuoteState.quotedKey !== currentDestinationKey;
  const carrierOffers =
    carrierQuoteState.status === "success" && !carrierQuotesStale ? carrierQuoteState.offers : [];
  const effectiveShippingQuoteId = carrierOffers.some(
    (offer) => offer.quoteId === selectedShippingQuoteId,
  )
    ? selectedShippingQuoteId
    : (carrierOffers[0]?.quoteId ?? "");
  const selectedShippingOffer =
    method === "HOME_DELIVERY"
      ? (carrierOffers.find((offer) => offer.quoteId === effectiveShippingQuoteId) ?? null)
      : null;
  const codAllowedForSelection =
    preview.paymentMethods.codEnabled &&
    (method !== "HOME_DELIVERY" || Boolean(selectedShippingOffer?.codEligible));
  const hasAnyAvailablePaymentMethod =
    codAllowedForSelection ||
    preview.paymentMethods.wompiAccounts.length > 0 ||
    preview.paymentMethods.bankTransferEnabled ||
    Boolean(preview.paymentMethods.storeCreditAvailableCents);
  const effectivePaymentMethod: "WOMPI" | "COD" | "BANK_TRANSFER" | "STORE_CREDIT" =
    paymentMethod === "COD" && !codAllowedForSelection
      ? preview.paymentMethods.wompiAccounts.length > 0
        ? "WOMPI"
        : preview.paymentMethods.bankTransferEnabled
          ? "BANK_TRANSFER"
          : preview.paymentMethods.storeCreditAvailableCents
            ? "STORE_CREDIT"
            : "COD"
      : paymentMethod;
  const selectedCodTerms =
    method === "HOME_DELIVERY" && effectivePaymentMethod === "COD"
      ? selectedShippingOffer?.codTerms
      : undefined;
  const flexQuotes = quoteState.quotes ?? [];
  const selectedZoneId = flexQuotes.some((quote) => quote.zoneId === flexZoneId)
    ? flexZoneId
    : (flexQuotes[0]?.zoneId ?? "");
  const selectedFlexQuote =
    quotesStale || quotePending || quoteState.status !== "success"
      ? undefined
      : flexQuotes.find((quote) => quote.zoneId === selectedZoneId);
  const taxCents = preview.taxLines.reduce((sum, line) => sum + BigInt(line.taxCents), 0n);
  const shippingCents =
    method === "HOME_DELIVERY"
      ? (selectedCodTerms?.shippingCents ??
        selectedShippingOffer?.shippingCents ??
        preview.homeDelivery.shippingCents)
      : method === "LOCAL_DELIVERY"
        ? (selectedFlexQuote?.shippingCents ?? "0")
        : "0";
  const totalCents =
    method === "HOME_DELIVERY"
      ? (selectedCodTerms?.totalCents ??
        selectedShippingOffer?.totalCents ??
        preview.homeDelivery.totalCents)
      : method === "LOCAL_DELIVERY"
        ? (selectedFlexQuote?.totalCents ?? preview.merchandiseTotalCents)
        : preview.merchandiseTotalCents;
  const availableCredit = BigInt(preview.paymentMethods.storeCreditAvailableCents ?? "0");
  const wholesaleDiscountCents = BigInt(preview.cart.wholesaleDiscountCents);
  const bundleDiscountCents = BigInt(preview.cart.bundleDiscountCents);
  const couponDiscountCents = BigInt(preview.cart.couponDiscountCents);
  const totalDiscountCents = wholesaleDiscountCents + bundleDiscountCents + couponDiscountCents;
  const selectedDepartmentName = formatDaneDisplayName(
    preview.departments.find((entry) => entry.code === departmentCode)?.name ?? "",
  );
  const selectedMunicipalityName = formatDaneDisplayName(
    preview.municipalities.find((entry) => entry.code === municipalityCode)?.name ?? "",
  );
  const zoneCatalog = getCityZoneCatalog(municipalityCode);
  const selectedZone = getCityZone(municipalityCode, localityCode);

  const creditAmount = availableCredit < BigInt(totalCents) ? availableCredit : BigInt(totalCents);
  const reviewFingerprint =
    method === "HOME_DELIVERY"
      ? (selectedCodTerms?.reviewFingerprint ??
        selectedShippingOffer?.reviewFingerprint ??
        preview.homeDelivery.reviewFingerprint)
      : method === "LOCAL_DELIVERY"
        ? (selectedFlexQuote?.reviewFingerprint ?? "")
        : (selectedLocation?.reviewFingerprint ?? "");
  const canPickup =
    preview.clickAndCollectEnabled &&
    preview.pickupLocations.some((location) => location.available);

  function handleSelectSavedAddress(nextAddressId: string) {
    setSelectedAddressId(nextAddressId);
    setFieldErrors({});
    if (!nextAddressId) {
      setRecipientName("");
      setRecipientCustomized(false);
      setPhoneE164("");
      setDepartmentCode("");
      setMunicipalityCode("");
      setLocalityCode("");
      setLocalityCustomized(false);
      setLocalityHint(null);
      setAddressLine1("");
      setAddressLine2("");
      setNeighborhood("");
      setPostalCode("");
      setDeliveryNotes("");
      setQuotesStale(true);
      setSavedAddressRevision((current) => current + 1);

      return;
    }
    const chosen = savedAddresses.find((entry) => entry.id === nextAddressId);
    if (!chosen) return;
    setRecipientName(chosen.recipientName);
    setRecipientCustomized(true);
    setPhoneE164(chosen.phoneE164);
    setDepartmentCode(chosen.departmentCode);
    setMunicipalityCode(chosen.municipalityCode);
    const resolvedLocality = resolveSavedAddressLocality(chosen);
    setLocalityCode(resolvedLocality);
    setLocalityCustomized(Boolean(resolvedLocality));
    setLocalityHint(null);
    setAddressLine1(chosen.addressLine1);
    setAddressLine2(chosen.addressLine2 ?? "");
    setNeighborhood(chosen.neighborhood ?? "");
    setPostalCode(chosen.postalCode ?? "");
    setDeliveryNotes(chosen.deliveryNotes ?? "");
    setQuotesStale(true);
    setSavedAddressRevision((current) => current + 1);
  }

  function syncAutoRecipient(nextGiven: string, nextFamily: string) {
    if (recipientCustomized) return;
    const combined = normalizePersonName(`${nextGiven} ${nextFamily}`);
    setRecipientName(combined);
    if (combined.length >= 2) clearFieldErrors("recipientName");
  }

  function applySuggestedBogotaZone(zone: CityZone, sourceLabel: string) {
    if (municipalityCode !== "11001" || localityCustomized) return;
    setLocalityCode(zone.code);
    setPostalCode(zone.defaultPostalCode);
    setLocalityHint(`Detectamos ${zone.name} (${zone.defaultPostalCode}) por tu ${sourceLabel}.`);
    clearFieldErrors("localityCode", "postalCode");
  }

  function handleDepartmentSelected(nextDeptCode: string) {
    setDepartmentCode(nextDeptCode);
    setSelectedAddressId("");
    setQuotesStale(true);
    setLocalityHint(null);
    clearFieldErrors("departmentCode", "municipalityCode", "localityCode", "localDeliveryZoneId");
    if (!nextDeptCode) {
      setMunicipalityCode("");
      setLocalityCode("");
      setLocalityCustomized(false);
      setMunicipalitySyncRevision((current) => current + 1);
      return;
    }
    const deptMunicipalities = preview.municipalities.filter(
      (entry) => entry.departmentCode === nextDeptCode,
    );
    if (deptMunicipalities.length === 1 && deptMunicipalities[0]) {
      const onlyCity = deptMunicipalities[0];
      setMunicipalityCode(onlyCity.code);
      setLocalityCode("");
      setLocalityCustomized(false);
      const defaultZip = defaultPostalCodeForMunicipality(onlyCity.code);
      if (defaultZip) setPostalCode(defaultZip);
      setMunicipalitySyncRevision((current) => current + 1);
    } else if (
      municipalityCode &&
      !deptMunicipalities.some((entry) => entry.code === municipalityCode)
    ) {
      setMunicipalityCode("");
      setLocalityCode("");
      setLocalityCustomized(false);
      setMunicipalitySyncRevision((current) => current + 1);
    }
  }

  function handleMunicipalitySelected(nextMunicipalityCode: string) {
    setMunicipalityCode(nextMunicipalityCode);
    setSelectedAddressId("");
    setQuotesStale(true);
    setLocalityCode("");
    setLocalityCustomized(false);
    setLocalityHint(null);
    clearFieldErrors("municipalityCode", "departmentCode", "localityCode", "localDeliveryZoneId");
    if (!nextMunicipalityCode) return;
    const chosenCity = preview.municipalities.find((entry) => entry.code === nextMunicipalityCode);
    if (chosenCity && chosenCity.departmentCode !== departmentCode) {
      setDepartmentCode(chosenCity.departmentCode);
      setDepartmentSyncRevision((current) => current + 1);
    }
    const defaultZip = defaultPostalCodeForMunicipality(nextMunicipalityCode);
    if (defaultZip) {
      setPostalCode(defaultZip);
      clearFieldErrors("postalCode");
    }
  }

  function quoteFlex() {
    if (!checkoutForm.current) return;

    setGeoError("");
    const contactErrors = contactValidationErrors();
    const destinationErrors: Record<string, string> = {};
    for (const key of ["departmentCode", "municipalityCode"]) {
      const message = contactErrors[key];
      if (message) destinationErrors[key] = message;
    }
    const errors = {
      ...destinationErrors,
      ...deliveryValidationErrors(false),
    };
    if (
      !showInlineErrors(
        errors,
        destinationErrors.departmentCode || destinationErrors.municipalityCode ? 1 : 2,
      )
    ) {
      return;
    }
    const quotePayload = new FormData();
    quotePayload.set("municipalityCode", municipalityCode);
    quotePayload.set("deliveryLatitude", deliveryLatitude);
    quotePayload.set("deliveryLongitude", deliveryLongitude);
    startTransition(() => {
      setQuotesStale(false);
      quoteAction(quotePayload);
    });
  }

  function locateForFlex() {
    if (!window.isSecureContext) {
      setGeoError(
        "La geolocalización requiere una conexión segura (HTTPS). Ingresa las coordenadas manualmente.",
      );
      return;
    }
    if (!navigator.geolocation) {
      setGeoError("Tu navegador no ofrece geolocalización. Ingresa las coordenadas manualmente.");
      return;
    }
    setLocating(true);
    setGeoError("");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          setGeoError(
            "Recibimos coordenadas no válidas del navegador. Ingresa las coordenadas manualmente.",
          );
          setLocating(false);
          return;
        }
        setDeliveryLatitude(latitude.toFixed(6));
        setDeliveryLongitude(longitude.toFixed(6));
        setQuotesStale(true);
        setLocating(false);
      },
      (error) => {
        switch (error.code) {
          case error.PERMISSION_DENIED:
            setGeoError(
              "Permiso de ubicación denegado. Habilítalo en tu navegador o ingresa las coordenadas manualmente.",
            );
            break;
          case error.POSITION_UNAVAILABLE:
            setGeoError(
              "No fue posible determinar tu ubicación actual. Ingresa las coordenadas manualmente.",
            );
            break;
          case error.TIMEOUT:
            setGeoError(
              "Se agotó el tiempo al consultar tu ubicación. Inténtalo de nuevo o ingresa las coordenadas manualmente.",
            );
            break;
          default:
            setGeoError("No pudimos obtener tu ubicación. Ingresa las coordenadas manualmente.");
            break;
        }
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  function contactValidationErrors(allowPickupChoice = false): Record<string, string> {
    const input: CheckoutContactValidationInput = {
      email,
      givenName,
      familyName,
      recipientName,
      phoneE164,
      buyerDocumentType,
      buyerDocumentNumber,
      buyerTaxRegime,
      storeTaxRegime: preview.taxRegime,
      method,
      departmentCode,
      municipalityCode,
      municipalityDepartmentCode: preview.municipalities.find(
        (entry) => entry.code === municipalityCode,
      )?.departmentCode,
      localityCode,
      addressLine1,
      postalCode,
    };
    return allowPickupChoice
      ? validateCheckoutContactStep(input, canPickup)
      : validateCheckoutContact(input);
  }

  function deliveryValidationErrors(requireCurrentQuote = true): Record<string, string> {
    return validateCheckoutDelivery({
      method,
      hasAvailablePickupLocation: Boolean(selectedLocation?.available && reviewFingerprint),
      hasCurrentLocalQuote: Boolean(selectedFlexQuote && !quotesStale && reviewFingerprint),
      deliveryLatitude,
      deliveryLongitude,
      requireCurrentQuote,
    });
  }

  function confirmationValidationErrors(): Record<string, string> {
    return validateCheckoutConfirmation(termsAccepted, dataProcessingAccepted);
  }

  function clearFieldErrors(...keys: string[]): void {
    setFieldErrors((current) => {
      if (!keys.some((key) => current[key])) return current;
      const next = { ...current };
      for (const key of keys) delete next[key];
      return next;
    });
  }

  function updatePostalCode(next: string): void {
    setPostalCode(next);
    setSelectedAddressId("");
    clearFieldErrors("postalCode");
    if (municipalityCode === "11001" && next.length === 6) {
      const matchedZone = inferBogotaLocalityFromPostalCode(next);
      if (matchedZone && matchedZone.code !== localityCode) {
        setLocalityCode(matchedZone.code);
        setLocalityCustomized(true);
        setLocalityHint(`Localidad completada por código postal: ${matchedZone.name}.`);
        clearFieldErrors("localityCode");
      }
    }
  }

  function updateDeliveryLatitude(next: string): void {
    setDeliveryLatitude(next);
    setGeoError("");
    setQuotesStale(true);
    clearFieldErrors("deliveryLatitude", "localDeliveryZoneId");
  }

  function updateDeliveryLongitude(next: string): void {
    setDeliveryLongitude(next);
    setGeoError("");
    setQuotesStale(true);
    clearFieldErrors("deliveryLongitude", "localDeliveryZoneId");
  }

  function validateContactFieldOnBlur(key: string): void {
    const message = contactValidationErrors(step === 1 && canPickup)[key];
    setFieldErrors((current) => {
      const next = { ...current };
      if (message) next[key] = [message];
      else delete next[key];
      return next;
    });
  }

  function showInlineErrors(errors: Record<string, string>, targetStep: number): boolean {
    setFieldErrors(inlineErrors(errors));
    const firstInvalidField = Object.keys(errors)[0];
    if (!firstInvalidField) return true;
    if (step !== targetStep) setStep(targetStep);
    const focusId = fieldFocusIds[firstInvalidField];
    if (focusId) {
      window.requestAnimationFrame(() => document.getElementById(focusId)?.focus());
    }
    return false;
  }

  function requestCarrierQuotes(
    nextDept = departmentCode,
    nextCity = municipalityCode,
    nextLocality = localityCode,
  ) {
    if (!nextDept || !nextCity) return;
    const cityZones = getCityZoneCatalog(nextCity);
    if (cityZones && !nextLocality) return;
    const payload = new FormData();
    payload.set("departmentCode", nextDept);
    payload.set("municipalityCode", nextCity);
    payload.set("localityCode", nextLocality);
    clearFieldErrors("selectedShippingQuoteId");
    startTransition(() => {
      carrierQuoteAction(payload);
    });
  }

  function continueForward() {
    if (step === 1) {
      const errors = contactValidationErrors(true);
      if (!showInlineErrors(errors, 1)) return;
      setStep(2);
      if (
        method === "HOME_DELIVERY" &&
        (carrierQuoteState.quotedKey !== currentDestinationKey ||
          carrierQuoteState.status !== "success")
      ) {
        requestCarrierQuotes();
      }
      return;
    }
    const contactErrors = contactValidationErrors();
    const deliveryErrors = deliveryValidationErrors();
    if (
      method === "HOME_DELIVERY" &&
      (carrierQuotePending ||
        (carrierQuoteState.status === "error" && !selectedShippingOffer) ||
        carrierQuotesStale)
    ) {
      deliveryErrors.selectedShippingQuoteId =
        carrierQuoteState.message ||
        "Actualiza y selecciona una opción de envío vigente antes de continuar.";
    }
    const errors = { ...contactErrors, ...deliveryErrors };
    const targetStep = Object.keys(contactErrors).length > 0 ? 1 : 2;
    if (!showInlineErrors(errors, targetStep)) return;
    setStep(3);
  }

  function completeCheckout() {
    if (
      !hydrated ||
      pending ||
      submittingRef.current ||
      !submissionId ||
      !reviewFingerprint ||
      !hasAnyAvailablePaymentMethod
    ) {
      return;
    }

    const contactErrors = contactValidationErrors();
    const deliveryErrors = deliveryValidationErrors();
    const confirmationErrors = confirmationValidationErrors();
    const errors = { ...contactErrors, ...deliveryErrors, ...confirmationErrors };
    const targetStep = Object.keys(contactErrors).length
      ? 1
      : Object.keys(deliveryErrors).length
        ? 2
        : 3;
    if (!showInlineErrors(errors, targetStep)) return;
    const currentForm = checkoutForm.current;
    if (!currentForm) return;
    submittingRef.current = true;
    startTransition(() => action(serializeCheckoutFormData(new FormData(currentForm))));
  }

  return (
    <div className="grid min-w-0 items-start gap-6 sm:gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <form
        ref={checkoutForm}
        action={action}
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending || submittingRef.current) return;
          if (step < 3) continueForward();
          else completeCheckout();
        }}
        className="min-w-0 space-y-6"
        noValidate
        aria-busy={pending}
      >
        <input type="hidden" name="submissionId" value={submissionId} />
        <input type="hidden" name="reviewFingerprint" value={reviewFingerprint} />
        <input
          type="hidden"
          name="shippingOffersToken"
          value={
            method === "HOME_DELIVERY" && selectedShippingOffer ? carrierQuoteState.offersToken : ""
          }
        />
        {method !== "HOME_DELIVERY" || carrierOffers.length === 0 ? (
          <input
            type="hidden"
            name="selectedShippingQuoteId"
            value={
              method === "HOME_DELIVERY" && selectedShippingOffer
                ? selectedShippingOffer.quoteId
                : ""
            }
          />
        ) : null}
        {method !== "LOCAL_DELIVERY" || flexQuotes.length === 0 ? (
          <input
            type="hidden"
            name="localDeliveryZoneId"
            value={method === "LOCAL_DELIVERY" ? selectedZoneId : ""}
          />
        ) : null}
        {method !== "LOCAL_DELIVERY" ? (
          <>
            <input type="hidden" name="deliveryLatitude" value="" />
            <input type="hidden" name="deliveryLongitude" value="" />
          </>
        ) : null}
        <details className="mnt-store-surface group rounded-2xl border border-border/80 bg-card lg:hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold">
            <span>
              Tu pedido ({preview.cart.items.reduce((sum, item) => sum + item.quantity, 0)}{" "}
              {preview.cart.items.reduce((sum, item) => sum + item.quantity, 0) === 1
                ? "unidad"
                : "unidades"}
              )
            </span>
            <span className="shrink-0 font-bold whitespace-nowrap text-primary tabular-nums">
              {formatCopCents(totalCents)}
            </span>
          </summary>
          <div className="space-y-3 border-t border-border px-4 py-3 text-xs tabular-nums">
            <ul className="space-y-2">
              {preview.cart.items.map((item) => {
                const tax = preview.taxLines.find((line) => line.lineId === item.id);
                return (
                  <li key={item.id} className="flex items-start justify-between gap-3">
                    <span className="min-w-0 text-foreground">
                      {item.quantity} × {item.productName}
                    </span>
                    <span className="shrink-0 font-medium whitespace-nowrap">
                      {formatCopCents(BigInt(item.lineTotalCents) + BigInt(tax?.taxCents ?? "0"))}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="flex justify-between gap-3 border-t border-border/70 pt-2 text-muted-foreground">
              <span>Envío</span>
              <span className="shrink-0 whitespace-nowrap">{formatCopCents(shippingCents)}</span>
            </div>
          </div>
        </details>
        <ol aria-label="Progreso de la compra" className="grid gap-3 sm:grid-cols-3">
          {steps.map((item) => {
            const isCompleted = item.number < step;
            const isCurrent = item.number === step;
            return (
              <li key={item.number} aria-current={isCurrent ? "step" : undefined}>
                <button
                  type="button"
                  onClick={() => isCompleted && setStep(item.number)}
                  disabled={item.number >= step || pending}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left text-sm outline-hidden transition-[border-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                    isCurrent
                      ? "border-studio-frame bg-studio-frame text-brand-surface-foreground shadow-md"
                      : isCompleted
                        ? "cursor-pointer border-success/40 bg-card text-foreground hover-fine:border-primary/50 hover-fine:bg-studio-canvas"
                        : "border-border bg-studio-canvas text-muted-foreground"
                  }`.trim()}
                >
                  <span
                    className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                      isCurrent
                        ? "bg-brand-cyan text-brand-cyan-foreground"
                        : isCompleted
                          ? "bg-success text-success-foreground"
                          : "bg-card text-muted-foreground"
                    }`}
                  >
                    {isCompleted ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : (
                      <span>{item.number}</span>
                    )}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={`block text-xs font-medium ${
                        isCurrent ? "text-brand-surface-muted" : "text-muted-foreground"
                      }`}
                    >
                      Paso {item.number}
                    </span>
                    <span className="block truncate font-semibold">{item.label}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        <section
          hidden={step !== 1}
          aria-labelledby="checkout-contact"
          className="mnt-store-surface min-w-0 space-y-5 rounded-[24px] border border-border/80 p-5 sm:p-6"
        >
          <div>
            <h2
              ref={(node) => {
                stepHeadingRefs.current[1] = node;
              }}
              id="checkout-contact"
              tabIndex={-1}
              className="text-xl font-bold outline-hidden"
            >
              Datos de contacto y destino
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Usaremos estos datos para el comprobante, el envío y la atención del pedido.
            </p>
          </div>
          {savedAddresses.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-border bg-secondary/30 p-4">
              <Label htmlFor="saved-address-selector">Usar una dirección guardada</Label>
              <Select
                id="saved-address-selector"
                value={selectedAddressId}
                onChange={(event) => handleSelectSavedAddress(event.target.value)}
                disabled={!hydrated || pending}
                data-hydrated={hydrated ? "true" : "false"}
              >
                <option value="">Ingresar otra dirección manualmente</option>
                {savedAddresses.map((addr) => (
                  <option key={addr.id} value={addr.id}>
                    {addr.label}
                    {addr.isDefault ? " (Predeterminada)" : ""} — {addr.addressLine1}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-2 sm:col-span-2">
              {customer?.authenticated ? (
                <>
                  <Label htmlFor="checkout-email">Correo electrónico</Label>
                  <Input
                    id="checkout-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    readOnly
                    aria-readonly="true"
                    aria-invalid={fieldErrors.email ? true : undefined}
                    aria-describedby={describedBy(
                      "checkout-email-help",
                      fieldErrors.email && "checkout-email-error",
                    )}
                    maxLength={320}
                    required
                  />
                  <p id="checkout-email-help" className="text-xs text-muted-foreground">
                    Compra vinculada a tu cuenta activa.
                  </p>
                  <FieldErrors id="checkout-email-error" messages={fieldErrors.email} />
                </>
              ) : (
                <ValidatedEmailInput
                  id="checkout-email"
                  name="email"
                  label="Correo electrónico"
                  defaultValue={email}
                  description="Te enviaremos el comprobante y las novedades de esta compra."
                  required
                  disabled={pending}
                  error={fieldErrors.email?.[0]}
                  onValueChange={(value) => {
                    setEmail(value);
                    clearFieldErrors("email");
                  }}
                />
              )}
            </div>
            <TitleCaseInput
              id="checkout-given-name"
              name="givenName"
              label="Nombres"
              value={givenName}
              personName
              maxWords={3}
              autoComplete="given-name"
              placeholder="Ej. Cristian"
              minLength={2}
              maxLength={100}
              required
              disabled={pending}
              error={fieldErrors.givenName?.[0]}
              onValueChange={(nextValue) => {
                setGivenName(nextValue);
                syncAutoRecipient(nextValue, familyName);
                clearFieldErrors("givenName");
              }}
            />
            <TitleCaseInput
              id="checkout-family-name"
              name="familyName"
              label="Apellidos"
              value={familyName}
              personName
              maxWords={3}
              autoComplete="family-name"
              placeholder="Ej. Garzón"
              minLength={2}
              maxLength={100}
              required
              disabled={pending}
              error={fieldErrors.familyName?.[0]}
              onValueChange={(nextValue) => {
                setFamilyName(nextValue);
                syncAutoRecipient(givenName, nextValue);
                clearFieldErrors("familyName");
              }}
            />
            <TitleCaseInput
              id="checkout-recipient"
              name="recipientName"
              label="Persona que recibe"
              value={recipientName}
              personName
              maxWords={5}
              autoComplete="name"
              placeholder="Ej. Cristian Garzón"
              description="Se completa con tu nombre; cámbialo solo si recibe otra persona."
              minLength={2}
              maxLength={200}
              required
              disabled={pending}
              error={fieldErrors.recipientName?.[0]}
              onValueChange={(nextValue) => {
                setRecipientName(nextValue);
                setRecipientCustomized(nextValue.trim().length > 0);
                setSelectedAddressId("");
                clearFieldErrors("recipientName");
              }}
            />
            <ColombianPhoneInput
              key={`checkout-phone-${savedAddressRevision}`}
              id="checkout-phone"
              name="phoneE164"
              label="Teléfono"
              defaultValue={phoneE164}
              description="Móvil o fijo colombiano de 10 dígitos para coordinar el envío."
              required
              disabled={pending}
              error={fieldErrors.phoneE164?.[0]}
              onValueChange={(value) => {
                setPhoneE164(value);
                setSelectedAddressId("");
                clearFieldErrors("phoneE164");
              }}
            />
            <div className="min-w-0 sm:col-span-2">
              <ColombianDocumentInput
                id="checkout-document-number"
                name="buyerDocumentNumber"
                typeName="buyerDocumentType"
                label="Documento de identidad"
                types={checkoutDocumentTypes}
                defaultType={checkoutDocumentTypeFromCode(buyerDocumentType)}
                defaultValue={buyerDocumentNumber}
                description="Se usa para la guía de transporte y, cuando aplique, la factura electrónica."
                required={
                  preview.taxRegime === "RESPONSABLE_IVA" ||
                  method !== "CLICK_COLLECT" ||
                  buyerTaxRegime !== ""
                }
                disabled={pending}
                error={fieldErrors.buyerDocumentNumber?.[0] ?? fieldErrors.buyerDocumentType?.[0]}
                onTypeChange={(nextType) => {
                  setBuyerDocumentType(checkoutDocumentTypeCode(nextType));
                  clearFieldErrors("buyerDocumentType", "buyerDocumentNumber");
                }}
                onValueChange={(value) => {
                  setBuyerDocumentNumber(value);
                  clearFieldErrors("buyerDocumentNumber");
                }}
              />
            </div>
            {preview.taxRegime === "RESPONSABLE_IVA" ? (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="checkout-buyer-tax-regime">Régimen de IVA del comprador</Label>
                <Select
                  id="checkout-buyer-tax-regime"
                  name="buyerTaxRegime"
                  value={buyerTaxRegime}
                  onChange={(event) => {
                    setBuyerTaxRegime(event.target.value);
                    clearFieldErrors("buyerTaxRegime", "buyerDocumentNumber");
                  }}
                  required
                  aria-invalid={fieldErrors.buyerTaxRegime ? true : undefined}
                  aria-describedby={describedBy(
                    fieldErrors.buyerTaxRegime && "checkout-buyer-tax-regime-error",
                  )}
                >
                  <option value="">Selecciona el régimen</option>
                  <option value="NO_RESPONSABLE_IVA">No responsable de IVA</option>
                  <option value="RESPONSABLE_IVA">Responsable de IVA</option>
                </Select>
                <FieldErrors
                  id="checkout-buyer-tax-regime-error"
                  messages={fieldErrors.buyerTaxRegime}
                />
              </div>
            ) : null}
          </div>
          <div
            data-destination-fields
            hidden={method === "CLICK_COLLECT"}
            className="grid gap-4 border-t border-border pt-5 sm:grid-cols-2"
          >
            <DaneCombobox
              key={`checkout-municipality-${savedAddressRevision}-${municipalitySyncRevision}`}
              id="checkout-municipality"
              name="municipalityCode"
              label="Ciudad o municipio"
              options={municipalityOptions}
              departmentCode={departmentCode || undefined}
              defaultValue={municipalityCode}
              description="Al elegir tu ciudad completamos automáticamente el departamento y el código postal."
              placeholder="Ej. Bogotá, Medellín, Cali, Barranquilla…"
              listboxLabel="Ciudades y municipios de Colombia"
              missingSelectionMessage="Selecciona una ciudad o municipio de la lista."
              showCode={false}
              formatLabels
              limit={30}
              priorityCodes={TOP_COLOMBIAN_MUNICIPALITY_CODES}
              required={method !== "CLICK_COLLECT"}
              disabled={pending}
              error={fieldErrors.municipalityCode?.[0]}
              onValueChange={handleMunicipalitySelected}
            />
            <DaneCombobox
              key={`checkout-department-${savedAddressRevision}-${departmentSyncRevision}`}
              id="checkout-department"
              name="departmentCode"
              label="Departamento"
              options={departmentOptions}
              defaultValue={departmentCode}
              description="Se completa al elegir tu ciudad o selecciona uno para filtrar municipios."
              placeholder="Selecciona un departamento…"
              listboxLabel="Departamentos de Colombia"
              missingSelectionMessage="Selecciona un departamento de la lista."
              emptyMessage="No hay departamentos disponibles en el catálogo."
              showCode={false}
              formatLabels
              limit={40}
              required={method !== "CLICK_COLLECT"}
              disabled={pending}
              error={fieldErrors.departmentCode?.[0]}
              onValueChange={handleDepartmentSelected}
            />
            {zoneCatalog ? (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="checkout-locality">
                  {zoneCatalog.zoneLabel} <span className="text-destructive">*</span>
                </Label>
                <Select
                  id="checkout-locality"
                  name="localityCode"
                  value={localityCode}
                  onChange={(event) => {
                    const nextCode = event.target.value;
                    setLocalityCode(nextCode);
                    setLocalityCustomized(Boolean(nextCode));
                    setLocalityHint(null);
                    setSelectedAddressId("");
                    clearFieldErrors("localityCode");
                    const zone = getCityZone(municipalityCode, nextCode);
                    if (zone) {
                      setPostalCode(zone.defaultPostalCode);
                      clearFieldErrors("postalCode");
                    }
                  }}
                  required={method !== "CLICK_COLLECT"}
                  disabled={pending}
                  aria-invalid={fieldErrors.localityCode ? true : undefined}
                  aria-describedby={describedBy(
                    "checkout-locality-help",
                    fieldErrors.localityCode && "checkout-locality-error",
                  )}
                >
                  <option value="">Selecciona tu {zoneCatalog.zoneLabel.toLowerCase()}…</option>
                  {zoneCatalog.zones.map((zone) => (
                    <option key={zone.code} value={zone.code}>
                      {zone.name}
                    </option>
                  ))}
                </Select>
                {localityHint ? (
                  <p
                    id="checkout-locality-help"
                    role="status"
                    className="flex items-center gap-1.5 text-xs font-medium text-primary"
                  >
                    <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{localityHint}</span>
                  </p>
                ) : (
                  <p id="checkout-locality-help" className="text-xs text-muted-foreground">
                    Usamos tu {zoneCatalog.zoneLabel.toLowerCase()} para sugerir el código postal y
                    habilitar cobertura de envío propio.
                  </p>
                )}
                <FieldErrors id="checkout-locality-error" messages={fieldErrors.localityCode} />
              </div>
            ) : (
              <input type="hidden" name="localityCode" value="" readOnly />
            )}
            <ColombianAddressBuilder
              key={`checkout-address-builder-${savedAddressRevision}`}
              addressLine1={addressLine1}
              isBogota={municipalityCode === "11001"}
              required={method !== "CLICK_COLLECT"}
              disabled={pending}
              error={fieldErrors.addressLine1?.[0]}
              onAddressLine1Change={(nextAddress) => {
                setAddressLine1(nextAddress);
                setSelectedAddressId("");
                clearFieldErrors("addressLine1");
              }}
              onBogotaLocalitySuggested={(zone) => applySuggestedBogotaZone(zone, "dirección")}
              onBlurField={() => validateContactFieldOnBlur("addressLine1")}
            />
            <div className="space-y-2">
              <Label htmlFor="checkout-address-2">Complemento adicional (opcional)</Label>
              <Input
                id="checkout-address-2"
                name="addressLine2"
                autoComplete="address-line2"
                placeholder="Ej. Entregar en recepción"
                value={addressLine2}
                onChange={(event) => {
                  setAddressLine2(event.target.value);
                  setSelectedAddressId("");
                }}
                maxLength={200}
                aria-invalid={fieldErrors.addressLine2 ? true : undefined}
                aria-describedby={describedBy(
                  fieldErrors.addressLine2 && "checkout-address-2-error",
                )}
              />
              <FieldErrors id="checkout-address-2-error" messages={fieldErrors.addressLine2} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="checkout-neighborhood">Barrio (opcional)</Label>
              <Input
                id="checkout-neighborhood"
                name="neighborhood"
                autoComplete="address-level3"
                placeholder="Ej. Cedritos, Chicó, Poblado…"
                value={neighborhood}
                onChange={(event) => {
                  const nextNeighborhood = event.target.value;
                  setNeighborhood(nextNeighborhood);
                  setSelectedAddressId("");
                  if (municipalityCode === "11001" && nextNeighborhood.trim().length >= 4) {
                    const matched = inferBogotaLocalityFromNeighborhood(nextNeighborhood);
                    if (matched) applySuggestedBogotaZone(matched, "barrio");
                  }
                }}
                onBlur={() => {
                  if (neighborhood.trim()) setNeighborhood(normalizePersonName(neighborhood));
                }}
                maxLength={120}
                aria-invalid={fieldErrors.neighborhood ? true : undefined}
                aria-describedby={describedBy(
                  fieldErrors.neighborhood && "checkout-neighborhood-error",
                )}
              />
              <FieldErrors id="checkout-neighborhood-error" messages={fieldErrors.neighborhood} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="checkout-postal-code">Código postal (opcional)</Label>
              <Input
                id="checkout-postal-code"
                name="postalCode"
                type="text"
                inputMode="numeric"
                autoComplete="postal-code"
                placeholder="Ej. 110211"
                className="tabular-nums"
                value={postalCode}
                onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
                onBeforeInput={rejectInvalidCheckoutPostalCodeBeforeInput}
                onPaste={(event) => {
                  event.preventDefault();
                  const next = checkoutPostalCodeWithInsertedText(
                    event.currentTarget,
                    pastedText(event),
                  );
                  if (next !== null) updatePostalCode(next);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const next = checkoutPostalCodeWithInsertedText(
                    event.currentTarget,
                    droppedText(event),
                  );
                  if (next !== null) updatePostalCode(next);
                }}
                onChange={(event) =>
                  updatePostalCode(sanitizeCheckoutPostalCodeInput(event.currentTarget.value))
                }
                onBlur={() => validateContactFieldOnBlur("postalCode")}
                pattern={postalCode.trim().length > 0 ? "[0-9]{6}" : undefined}
                maxLength={6}
                aria-invalid={fieldErrors.postalCode ? true : undefined}
                aria-describedby={describedBy(
                  "checkout-postal-code-help",
                  fieldErrors.postalCode && "checkout-postal-code-error",
                )}
              />
              <p id="checkout-postal-code-help" className="text-xs text-muted-foreground">
                Se sugiere automáticamente según tu ciudad o localidad (6 dígitos, editable).
              </p>
              <FieldErrors id="checkout-postal-code-error" messages={fieldErrors.postalCode} />
            </div>
          </div>
        </section>

        <section
          hidden={step !== 2}
          aria-labelledby="checkout-delivery"
          className="mnt-store-surface min-w-0 space-y-5 rounded-[24px] border border-border/80 p-5 sm:p-6"
        >
          <div>
            <h2
              ref={(node) => {
                stepHeadingRefs.current[2] = node;
              }}
              id="checkout-delivery"
              tabIndex={-1}
              className="text-xl font-bold outline-hidden"
            >
              Elige cómo recibir tu pedido
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              La promesa máxima configurada es de {preview.deliveryPromiseDays} días calendario. El
              stock queda reservado por {preview.reservationMinutes} minutos al confirmar.
            </p>
          </div>
          {selectedMunicipalityName || addressLine1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/40 px-4 py-3 text-xs sm:text-sm">
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  <p className="font-medium text-foreground">
                    Destino:{" "}
                    {selectedMunicipalityName &&
                    selectedDepartmentName &&
                    selectedMunicipalityName.trim().toLocaleLowerCase("es-CO") ===
                      selectedDepartmentName.trim().toLocaleLowerCase("es-CO")
                      ? selectedMunicipalityName
                      : [selectedMunicipalityName, selectedDepartmentName]
                          .filter(Boolean)
                          .join(", ") || "Por definir"}
                    {selectedZone ? ` · ${selectedZone.name}` : ""}
                  </p>
                  {addressLine1 ? <p className="text-muted-foreground">{addressLine1}</p> : null}
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep(1)}
                disabled={pending}
              >
                Cambiar dirección
              </Button>
            </div>
          ) : null}
          <fieldset>
            <legend className="sr-only">Modalidad de envío</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex cursor-pointer gap-3 rounded-xl border border-border p-4 has-checked:border-primary">
                <input
                  type="radio"
                  name="fulfillmentMethod"
                  value="HOME_DELIVERY"
                  checked={method === "HOME_DELIVERY"}
                  onChange={() => {
                    setMethod("HOME_DELIVERY");
                    if (
                      carrierQuoteState.quotedKey !== currentDestinationKey ||
                      carrierQuoteState.status !== "success"
                    ) {
                      requestCarrierQuotes();
                    }
                  }}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                />
                <span>
                  <span className="block font-semibold">Envío a domicilio</span>
                  <span className="mt-1 block text-sm text-muted-foreground tabular-nums">
                    {selectedShippingOffer
                      ? `${selectedShippingOffer.carrierName} · ${
                          BigInt(selectedShippingOffer.shippingCents) === 0n
                            ? "Gratis"
                            : formatCopCents(selectedShippingOffer.shippingCents)
                        }`
                      : "Cotización por destino, peso y medidas"}
                  </span>
                </span>
              </label>
              {preview.localDeliveryEnabled ? (
                <label className="flex cursor-pointer gap-3 rounded-xl border border-border p-4 has-checked:border-primary">
                  <input
                    type="radio"
                    name="fulfillmentMethod"
                    value="LOCAL_DELIVERY"
                    checked={method === "LOCAL_DELIVERY"}
                    onChange={() => setMethod("LOCAL_DELIVERY")}
                    className="mt-1 size-4 shrink-0 accent-primary"
                    required
                  />
                  <span>
                    <span className="block font-semibold">Envío propio en Bogotá</span>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      Cotización por cobertura y horario de corte
                    </span>
                  </span>
                </label>
              ) : null}
              <label
                className={`flex gap-3 rounded-xl border border-border p-4 has-checked:border-primary ${canPickup ? "cursor-pointer" : "opacity-60"}`}
              >
                <input
                  type="radio"
                  name="fulfillmentMethod"
                  value="CLICK_COLLECT"
                  checked={method === "CLICK_COLLECT"}
                  onChange={() => setMethod("CLICK_COLLECT")}
                  disabled={!canPickup}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                />
                <span>
                  <span className="block font-semibold">
                    Recogida en sede<span className="sr-only"> (Click &amp; Collect)</span>
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    {canPickup
                      ? "Gratis · recoge en una sede con stock"
                      : "No hay sedes con stock completo"}
                  </span>
                </span>
              </label>
            </div>
          </fieldset>
          {method === "HOME_DELIVERY" ? (
            <div className="space-y-2">
              <ShippingCarrierSelector
                offers={carrierOffers}
                selectedQuoteId={effectiveShippingQuoteId}
                onSelect={(quoteId) => {
                  setSelectedShippingQuoteId(quoteId);
                  clearFieldErrors("selectedShippingQuoteId");
                }}
                loading={carrierQuotePending}
                error={carrierQuoteState.status === "error" ? carrierQuoteState.message : null}
                estimated={carrierQuoteState.estimated}
                stale={carrierQuotesStale}
                storeCodEnabled={preview.paymentMethods.codEnabled}
                onRefresh={() => requestCarrierQuotes()}
                disabled={pending || carrierQuotePending}
              />
              <FieldErrors
                id="checkout-shipping-quote-error"
                messages={fieldErrors.selectedShippingQuoteId}
              />
            </div>
          ) : null}
          {method === "LOCAL_DELIVERY" ? (
            <fieldset
              aria-describedby={describedBy(
                fieldErrors.localDeliveryZoneId && "checkout-local-delivery-error",
              )}
              className="space-y-4 rounded-xl border border-border p-4"
            >
              <legend className="px-1 text-sm font-medium">
                Cotización de envío propio por coordenadas
              </legend>
              <p className="text-sm text-muted-foreground">
                Usa tu ubicación actual o escribe coordenadas con hasta seis decimales. La tarifa y
                la promesa se validan nuevamente en el servidor.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="delivery-latitude">Latitud</Label>
                  <Input
                    id="delivery-latitude"
                    name="deliveryLatitude"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    className="tabular-nums"
                    value={deliveryLatitude}
                    onKeyDown={handleCoordinateKeyDown}
                    onBeforeInput={rejectInvalidCoordinateBeforeInput}
                    onPaste={(event) => {
                      event.preventDefault();
                      const next = coordinateWithInsertedText(
                        event.currentTarget,
                        pastedText(event),
                      );
                      if (next !== null) updateDeliveryLatitude(next);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const next = coordinateWithInsertedText(
                        event.currentTarget,
                        droppedText(event),
                      );
                      if (next !== null) updateDeliveryLatitude(next);
                    }}
                    onChange={(event) =>
                      updateDeliveryLatitude(sanitizeCoordinateInput(event.currentTarget.value))
                    }
                    placeholder="4.711000"
                    maxLength={24}
                    required
                    aria-invalid={fieldErrors.deliveryLatitude ? true : undefined}
                    aria-describedby={describedBy(
                      fieldErrors.deliveryLatitude && "delivery-latitude-error",
                    )}
                  />
                  <FieldErrors
                    id="delivery-latitude-error"
                    messages={fieldErrors.deliveryLatitude}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="delivery-longitude">Longitud</Label>
                  <Input
                    id="delivery-longitude"
                    name="deliveryLongitude"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    className="tabular-nums"
                    value={deliveryLongitude}
                    onKeyDown={handleCoordinateKeyDown}
                    onBeforeInput={rejectInvalidCoordinateBeforeInput}
                    onPaste={(event) => {
                      event.preventDefault();
                      const next = coordinateWithInsertedText(
                        event.currentTarget,
                        pastedText(event),
                      );
                      if (next !== null) updateDeliveryLongitude(next);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const next = coordinateWithInsertedText(
                        event.currentTarget,
                        droppedText(event),
                      );
                      if (next !== null) updateDeliveryLongitude(next);
                    }}
                    onChange={(event) =>
                      updateDeliveryLongitude(sanitizeCoordinateInput(event.currentTarget.value))
                    }
                    placeholder="-74.072100"
                    maxLength={24}
                    required
                    aria-invalid={fieldErrors.deliveryLongitude ? true : undefined}
                    aria-describedby={describedBy(
                      fieldErrors.deliveryLongitude && "delivery-longitude-error",
                    )}
                  />
                  <FieldErrors
                    id="delivery-longitude-error"
                    messages={fieldErrors.deliveryLongitude}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={locateForFlex}
                  disabled={locating || quotePending}
                  aria-busy={locating}
                >
                  {locating ? "Obteniendo ubicación…" : "Usar mi ubicación"}
                </Button>
                <Button
                  id="checkout-local-delivery-quote"
                  type="button"
                  onClick={quoteFlex}
                  disabled={quotePending || locating}
                  aria-busy={quotePending}
                  aria-describedby={describedBy(
                    fieldErrors.localDeliveryZoneId && "checkout-local-delivery-error",
                  )}
                >
                  {quotePending ? "Cotizando…" : "Cotizar envío"}
                </Button>
              </div>
              <FieldErrors
                id="checkout-local-delivery-error"
                messages={fieldErrors.localDeliveryZoneId}
              />
              {geoError ? (
                <p role="alert" className="text-sm text-destructive">
                  {geoError}
                </p>
              ) : null}
              {quotePending ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Consultando cobertura y tarifa vigentes…
                </p>
              ) : null}
              {quoteState.message ? (
                <p
                  role={quoteState.status === "error" ? "alert" : "status"}
                  className={
                    quoteState.status === "error"
                      ? "text-sm text-destructive"
                      : "text-sm text-muted-foreground"
                  }
                >
                  {quoteState.message}
                </p>
              ) : null}
              {quotesStale && flexQuotes.length ? (
                <p
                  role="alert"
                  className="rounded-lg border border-warning bg-warning/15 p-3 text-sm font-medium text-foreground"
                >
                  Las coordenadas o el municipio cambiaron. Cotiza nuevamente antes de continuar.
                </p>
              ) : null}
              {flexQuotes.length ? (
                <fieldset aria-label="Zonas de envío propio disponibles" className="space-y-3">
                  <legend className="text-sm font-medium">Zonas de envío propio disponibles</legend>
                  {flexQuotes.map((quote) => (
                    <label
                      key={quote.zoneId}
                      className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-checked:border-primary"
                    >
                      <input
                        type="radio"
                        name="localDeliveryZoneId"
                        value={quote.zoneId}
                        checked={selectedZoneId === quote.zoneId}
                        onChange={() => setFlexZoneId(quote.zoneId)}
                        className="mt-1 size-4 shrink-0 accent-primary"
                      />
                      <span>
                        <span className="block font-semibold tabular-nums">
                          {quote.zoneCode} · {formatCopCents(quote.shippingCents)}
                        </span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          Entrega estimada:{" "}
                          {flexPromiseDateFormatter.format(new Date(quote.deliveryPromiseAt))}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
            </fieldset>
          ) : null}
          {method === "CLICK_COLLECT" ? (
            <fieldset
              id="checkout-pickup-locations"
              tabIndex={-1}
              aria-describedby={describedBy(
                fieldErrors.clickCollectLocationId && "checkout-pickup-error",
              )}
              className="space-y-3 outline-hidden"
            >
              <legend className="text-sm font-medium">Sede de recogida</legend>
              {preview.pickupLocations.map((location) => (
                <label
                  key={location.id}
                  className={`flex gap-3 rounded-xl border border-border p-4 has-checked:border-primary ${location.available ? "cursor-pointer" : "opacity-60"}`}
                >
                  <input
                    type="radio"
                    name="clickCollectLocationId"
                    value={location.id}
                    checked={locationId === location.id}
                    onChange={() => {
                      setLocationId(location.id);
                      clearFieldErrors("clickCollectLocationId");
                    }}
                    disabled={!location.available}
                    required={method === "CLICK_COLLECT"}
                    className="mt-1 size-4 shrink-0 accent-primary"
                  />
                  <span>
                    <span className="block font-semibold">{location.name}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      {location.addressLine1} · {location.municipalityName},{" "}
                      {location.departmentName}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {location.available
                        ? (location.instructions ?? "Presenta tu documento y el número de pedido.")
                        : "Stock insuficiente para todo tu carrito en esta sede."}
                    </span>
                  </span>
                </label>
              ))}
              <FieldErrors
                id="checkout-pickup-error"
                messages={fieldErrors.clickCollectLocationId}
              />
            </fieldset>
          ) : (
            <input type="hidden" name="clickCollectLocationId" value="" />
          )}
          <div className="space-y-2">
            <Label htmlFor="checkout-notes">Notas para el envío o recogida (opcional)</Label>
            <Textarea
              id="checkout-notes"
              name="deliveryNotes"
              value={deliveryNotes}
              onChange={(event) => {
                setDeliveryNotes(event.target.value);
                setSelectedAddressId("");
              }}
              maxLength={500}
              rows={3}
              aria-invalid={fieldErrors.deliveryNotes ? true : undefined}
              aria-describedby={describedBy(fieldErrors.deliveryNotes && "checkout-notes-error")}
            />
            <FieldErrors id="checkout-notes-error" messages={fieldErrors.deliveryNotes} />
          </div>
        </section>

        <section
          hidden={step !== 3}
          aria-labelledby="checkout-review"
          className="mnt-store-surface min-w-0 space-y-5 rounded-[24px] border border-border/80 p-5 sm:p-6"
        >
          <div>
            <h2
              ref={(node) => {
                stepHeadingRefs.current[3] = node;
              }}
              id="checkout-review"
              tabIndex={-1}
              className="text-xl font-bold outline-hidden"
            >
              Revisa y confirma
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Verificaremos nuevamente precio, cupón, impuestos, cobertura y disponibilidad antes de
              registrar tu pedido.
            </p>
          </div>
          <fieldset className="space-y-3 border-t border-border pt-5">
            <legend className="mb-2 font-semibold">Elige el método de pago</legend>
            {preview.paymentMethods.wompiAccounts.length ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 has-checked:border-primary">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="WOMPI"
                  checked={effectivePaymentMethod === "WOMPI"}
                  onChange={() => setPaymentMethod("WOMPI")}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                />
                <span>
                  <span className="block font-semibold">Wompi</span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    Continúa en el pago seguro de Wompi. Tu pedido se acredita automáticamente una
                    vez confirmemos la transacción oficial.
                  </span>
                </span>
              </label>
            ) : null}
            {effectivePaymentMethod === "WOMPI" &&
            preview.paymentMethods.wompiAccounts.length > 1 ? (
              <div className="space-y-2">
                <Label htmlFor="wompi-credential">Cuenta Wompi</Label>
                <Select
                  id="wompi-credential"
                  name="wompiCredentialId"
                  value={wompiCredentialId}
                  onChange={(event) => setWompiCredentialId(event.target.value)}
                  required
                >
                  {preview.paymentMethods.wompiAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.accountName}
                    </option>
                  ))}
                </Select>
              </div>
            ) : (
              <input type="hidden" name="wompiCredentialId" value={wompiCredentialId} />
            )}
            {codAllowedForSelection ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 has-checked:border-primary">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="COD"
                  checked={effectivePaymentMethod === "COD"}
                  onChange={() => setPaymentMethod("COD")}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                />
                <span>
                  <span className="block font-semibold">Pago contraentrega</span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    Reservamos el inventario durante la operación logística. El cobro se acredita
                    únicamente cuando la recaudación y la remesa coinciden con el total.
                  </span>
                </span>
              </label>
            ) : preview.paymentMethods.codEnabled && selectedShippingOffer ? (
              <p
                role="status"
                data-testid="cod-disabled-for-carrier"
                className="rounded-xl border border-border bg-secondary/40 p-3.5 text-xs text-muted-foreground"
              >
                El pago contraentrega no está habilitado para{" "}
                <strong className="font-medium text-foreground">
                  {selectedShippingOffer.carrierName}
                </strong>
                . Selecciona otro método de pago o cambia de transportadora en el paso anterior.
              </p>
            ) : null}
            {!hasAnyAvailablePaymentMethod ? (
              <p
                role="alert"
                className="rounded-xl border border-warning bg-card p-4 text-sm text-foreground"
              >
                No hay métodos de pago activos para esta modalidad de envío. Cambia de
                transportadora o contáctanos para asistencia.
              </p>
            ) : null}
            {preview.paymentMethods.bankTransferEnabled ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 has-checked:border-primary">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="BANK_TRANSFER"
                  checked={effectivePaymentMethod === "BANK_TRANSFER"}
                  onChange={() => setPaymentMethod("BANK_TRANSFER")}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                />
                <span>
                  <span className="block font-semibold">Transferencia bancaria</span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    Verás los datos bancarios al registrar tu pedido. Nuestro equipo de finanzas
                    verificará la referencia de transferencia antes de acreditar el pago.
                  </span>
                </span>
              </label>
            ) : null}
            {preview.paymentMethods.storeCreditAvailableCents ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 has-checked:border-primary">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="STORE_CREDIT"
                  checked={effectivePaymentMethod === "STORE_CREDIT"}
                  onChange={() => setPaymentMethod("STORE_CREDIT")}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                />
                <span>
                  <span className="block font-semibold">Crédito de tienda</span>
                  <span className="mt-1 block text-sm text-muted-foreground tabular-nums">
                    Se aplicarán {formatCopCents(creditAmount)} de tu saldo disponible.
                    {creditAmount < BigInt(totalCents)
                      ? ` Después podrás pagar el saldo restante de ${formatCopCents(BigInt(totalCents) - creditAmount)} con otro método.`
                      : " Cubre el total de este pedido."}
                  </span>
                </span>
              </label>
            ) : null}
          </fieldset>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Modalidad</dt>
              <dd className="mt-1 font-medium">
                {method === "HOME_DELIVERY"
                  ? selectedShippingOffer
                    ? selectedShippingOffer.carrierName
                    : "Envío a domicilio"
                  : method === "LOCAL_DELIVERY"
                    ? `Envío propio en Bogotá ${selectedFlexQuote?.zoneCode ?? ""}`
                    : `Recogida en sede (${selectedLocation?.name ?? "por confirmar"})`}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Destino</dt>
              <dd className="mt-1 font-medium">
                {method === "CLICK_COLLECT"
                  ? (selectedLocation?.name ?? "Sede no seleccionada")
                  : [selectedMunicipalityName, selectedZone?.name].filter(Boolean).join(" · ") ||
                    "Dirección registrada en el formulario"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Régimen tributario</dt>
              <dd className="mt-1 font-medium">
                {preview.taxRegime === "NO_RESPONSABLE_IVA"
                  ? "No responsable de IVA"
                  : "Responsable de IVA"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Estado inicial del pago</dt>
              <dd className="mt-1 font-medium">
                {effectivePaymentMethod === "STORE_CREDIT"
                  ? "Débito inmediato del saldo disponible"
                  : "Pendiente hasta validar el medio de pago"}
              </dd>
            </div>
          </dl>
          <div
            data-testid="checkout-retracto-notice"
            className="rounded-xl border border-primary/25 bg-accent/30 p-4 text-xs leading-5 text-foreground sm:text-sm"
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Derecho de retracto (art. 47, Ley 1480 de 2011)</p>
                <p className="text-muted-foreground">
                  Para compras a distancia cuentas con{" "}
                  <strong className="font-semibold text-foreground">5 días hábiles</strong> desde la
                  entrega del bien para ejercer el retracto en productos elegibles, con reembolso en
                  máximo 15 días calendario.{" "}
                  <Link
                    href="/legal/retracto-y-devoluciones"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    Consulta condiciones y excepciones
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </Link>
                  .
                </p>
              </div>
            </div>
          </div>
          <div className="space-y-3 border-t border-border pt-5">
            <div className="space-y-1.5">
              <label className="flex items-start gap-3 text-sm">
                <input
                  id="checkout-terms"
                  type="checkbox"
                  name="termsAccepted"
                  value="true"
                  checked={termsAccepted}
                  onChange={(event) => {
                    setTermsAccepted(event.target.checked);
                    clearFieldErrors("termsAccepted");
                  }}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                  aria-invalid={fieldErrors.termsAccepted ? true : undefined}
                  aria-describedby={describedBy(
                    fieldErrors.termsAccepted && "checkout-terms-error",
                  )}
                />
                <span>
                  Acepto los{" "}
                  <Link
                    href="/legal/terminos-y-condiciones"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline underline-offset-4"
                  >
                    términos y condiciones de compra
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </Link>{" "}
                  y la promesa de entrega informada.
                </span>
              </label>
              <FieldErrors id="checkout-terms-error" messages={fieldErrors.termsAccepted} />
            </div>
            <div className="space-y-1.5">
              <label className="flex items-start gap-3 text-sm">
                <input
                  id="checkout-data-processing"
                  type="checkbox"
                  name="dataProcessingAccepted"
                  value="true"
                  checked={dataProcessingAccepted}
                  onChange={(event) => {
                    setDataProcessingAccepted(event.target.checked);
                    clearFieldErrors("dataProcessingAccepted");
                  }}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                  aria-invalid={fieldErrors.dataProcessingAccepted ? true : undefined}
                  aria-describedby={describedBy(
                    fieldErrors.dataProcessingAccepted && "checkout-data-processing-error",
                  )}
                />
                <span>
                  Autorizo el tratamiento necesario de mis datos según el{" "}
                  <Link
                    href="/legal/privacidad"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline underline-offset-4"
                  >
                    aviso de privacidad
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </Link>{" "}
                  y la{" "}
                  <Link
                    href="/legal/tratamiento-datos-personales"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline underline-offset-4"
                  >
                    política de tratamiento de datos personales
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </Link>
                  . No se activa mercadeo por esta compra.
                </span>
              </label>
              <FieldErrors
                id="checkout-data-processing-error"
                messages={fieldErrors.dataProcessingAccepted}
              />
            </div>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                name="advertisingAccepted"
                checked={advertisingAccepted}
                onChange={(event) => setAdvertisingAccepted(event.target.checked)}
                className="mt-1 size-4 shrink-0 accent-primary"
              />
              <span>
                Opcional: autorizo compartir con Meta identificadores seudonimizados y los datos de
                esta compra para atribución publicitaria. No es necesario para comprar y puedo
                revocarlo desde mi cuenta.
              </span>
            </label>
          </div>
        </section>

        {step === 3 ? (
          <div className="mnt-store-surface rounded-2xl border border-border/80 bg-card p-4">
            <p className="mb-3 text-sm font-medium">Verifica que estás realizando esta compra</p>
            <TurnstileField
              siteKey={turnstileSiteKey}
              action="checkout_confirm"
              nonce={turnstileNonce}
              state={state}
            />
          </div>
        ) : null}
        <div ref={errorContainerRef} id="checkout-error" tabIndex={-1} className="outline-hidden">
          <FormMessage state={state} />
        </div>
        <div className="flex flex-wrap justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={step === 1 || pending}
            onClick={() => {
              setStep((current) => Math.max(1, current - 1));
            }}
          >
            Anterior
          </Button>
          {step < 3 ? (
            <Button
              key="continue"
              type="submit"
              disabled={
                !hydrated || pending || (step === 2 && (quotePending || carrierQuotePending))
              }
            >
              {step === 2 && (quotePending || carrierQuotePending)
                ? "Cotizando envío…"
                : `Continuar al paso ${step + 1}`}
            </Button>
          ) : (
            <Button
              key="submit"
              type="submit"
              disabled={
                !hydrated ||
                pending ||
                !submissionId ||
                !reviewFingerprint ||
                !hasAnyAvailablePaymentMethod
              }
              aria-busy={pending}
              aria-describedby="checkout-confirmation-note"
            >
              {pending ? "Registrando e iniciando el pago…" : "Registrar pedido e iniciar pago"}
            </Button>
          )}
        </div>
        <p id="checkout-confirmation-note" className="text-xs leading-5 text-muted-foreground">
          La reserva se crea una sola vez para este envío. Si la conexión falla, reintenta sin
          cambiar los datos para recuperar la misma orden y comprobante.
        </p>
      </form>

      <aside className="mnt-store-surface min-w-0 space-y-5 rounded-[24px] border border-border/80 p-5 sm:p-6 lg:sticky lg:top-24">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold">Tu pedido</h2>
          {preview.cart.coupon ? (
            <span className="rounded-md border border-border bg-secondary px-2 py-1 font-mono text-xs font-medium">
              {preview.cart.coupon.code}
            </span>
          ) : null}
        </div>
        <ul className="space-y-3">
          {preview.cart.items.map((item) => {
            const tax = preview.taxLines.find((line) => line.lineId === item.id);
            return (
              <li key={item.id} className="border-b border-border pb-3 last:border-0">
                <p className="font-medium">{item.productName}</p>
                <p className="mt-1 font-mono text-xs text-muted-foreground">Ref. {item.sku}</p>
                <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                  {item.quantity} × {formatCopCents(item.unitPriceCents)}
                </p>
                <p className="mt-1 text-sm font-semibold whitespace-nowrap tabular-nums">
                  {formatCopCents(BigInt(item.lineTotalCents) + BigInt(tax?.taxCents ?? "0"))}
                </p>
              </li>
            );
          })}
        </ul>
        <dl className="space-y-3 border-t border-border pt-4 text-sm tabular-nums">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd>{formatCopCents(preview.cart.subtotalCents)}</dd>
          </div>
          {wholesaleDiscountCents > 0n ? (
            <div className="flex justify-between gap-4 text-success">
              <dt>Descuento mayorista</dt>
              <dd>−{formatCopCents(wholesaleDiscountCents)}</dd>
            </div>
          ) : null}
          {bundleDiscountCents > 0n ? (
            <div className="flex justify-between gap-4 text-success">
              <dt>Descuento de paquetes</dt>
              <dd>−{formatCopCents(bundleDiscountCents)}</dd>
            </div>
          ) : null}
          {couponDiscountCents > 0n ? (
            <div className="flex justify-between gap-4 text-success">
              <dt>Cupón</dt>
              <dd>−{formatCopCents(couponDiscountCents)}</dd>
            </div>
          ) : null}
          {totalDiscountCents > 0n ? (
            <div className="flex justify-between gap-4 font-medium text-success">
              <dt>Total descuentos</dt>
              <dd>−{formatCopCents(totalDiscountCents)}</dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">IVA</dt>
            <dd className="shrink-0 whitespace-nowrap">{formatCopCents(taxCents)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="min-w-0 text-muted-foreground">
              Envío
              {method === "HOME_DELIVERY" && selectedShippingOffer ? (
                <span className="block truncate text-xs text-muted-foreground/85">
                  {selectedShippingOffer.carrierName}
                </span>
              ) : null}
            </dt>
            <dd className="shrink-0 whitespace-nowrap">
              {BigInt(shippingCents) === 0n && method === "HOME_DELIVERY" && selectedShippingOffer
                ? "Gratis"
                : formatCopCents(shippingCents)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3 text-lg font-bold">
            <dt>Total</dt>
            <dd className="shrink-0 whitespace-nowrap">{formatCopCents(totalCents)}</dd>
          </div>
        </dl>
        <p className="text-xs leading-5 text-muted-foreground">
          UVT {preview.uvtYear}: {formatCopCents(preview.uvtValueCents)}. Los topes tecnológicos se
          evalúan por unidad neta después de descuentos.
        </p>
        <div className="border-t border-border pt-4">
          <PaymentMethodBadges
            methods={preview.storefrontPaymentMethods}
            codEnabled={preview.paymentMethods.codEnabled}
            daneCoverageText={preview.daneCoverageText}
            variant="on-light"
            testId="checkout-payment-methods"
          />
        </div>
      </aside>
    </div>
  );
}
