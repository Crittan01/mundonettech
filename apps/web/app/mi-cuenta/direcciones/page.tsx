import { ChevronDown, MapPin } from "lucide-react";

import {
  AddressForm,
  DeleteAddressForm,
  type DaneDepartmentOption,
} from "@/components/account/account-forms";
import { accountService } from "@/lib/account";
import { requireCustomerPage } from "@/lib/security/customer-auth";

export const metadata = {
  title: "Mis direcciones",
  robots: { index: false, follow: false, nocache: true },
};

export default async function AddressesPage() {
  const { profile } = await requireCustomerPage();
  const service = accountService();
  const [account, directory] = await Promise.all([
    service.getProfile(profile.id),
    service.getDaneDirectory(),
  ]);
  const departments: DaneDepartmentOption[] = directory.map((department) => ({
    code: department.code,
    name: department.name,
    municipalities: department.municipalities.map((municipality) => ({
      code: municipality.code,
      name: municipality.name,
    })),
  }));
  return (
    <div className="space-y-8">
      <header className="mnt-store-surface flex flex-wrap items-start justify-between gap-4 rounded-[24px] border border-border/80 p-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Direcciones</h1>
          <p className="text-muted-foreground">
            Guarda hasta veinte direcciones con municipios validados por DANE. La primera será la
            predeterminada.
          </p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-border bg-studio-canvas px-3.5 py-1.5 text-xs font-semibold text-foreground tabular-nums">
          <MapPin className="size-3.5 text-primary" aria-hidden="true" />
          <span>{account.addresses.length} de 20 guardadas</span>
        </span>
      </header>
      <section aria-labelledby="saved-addresses" className="space-y-4">
        <h2 id="saved-addresses" className="text-2xl font-semibold">
          Direcciones guardadas
        </h2>
        {account.addresses.length === 0 ? (
          <p className="mnt-store-surface rounded-[22px] border border-border/80 p-5 text-muted-foreground">
            Todavía no tienes direcciones guardadas.
          </p>
        ) : (
          <div className="space-y-4">
            {account.addresses.map((address) => (
              <details
                key={address.id}
                className="mnt-store-surface group rounded-[22px] border border-border/80 p-5"
              >
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  <span>{address.label}</span>
                  <span className="inline-flex items-center gap-2">
                    {address.isDefault ? (
                      <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
                        Predeterminada
                      </span>
                    ) : null}
                    <ChevronDown
                      className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </span>
                </summary>
                <p className="mt-3 text-sm text-muted-foreground">
                  {address.recipientName} · {address.addressLine1}, {address.municipality.name},{" "}
                  {address.municipality.department.name}
                </p>
                <div className="mt-5">
                  <AddressForm
                    departments={departments}
                    initial={{
                      id: address.id,
                      updatedAt: address.updatedAt.toISOString(),
                      label: address.label,
                      recipientName: address.recipientName,
                      phoneE164: address.phoneE164,
                      departmentCode: address.departmentCode,
                      municipalityCode: address.municipalityCode,
                      addressLine1: address.addressLine1,
                      addressLine2: address.addressLine2 ?? "",
                      neighborhood: address.neighborhood ?? "",
                      postalCode: address.postalCode ?? "",
                      deliveryNotes: address.deliveryNotes ?? "",
                      isDefault: address.isDefault,
                    }}
                  />
                </div>
                <div className="mt-3">
                  <DeleteAddressForm addressId={address.id} />
                </div>
              </details>
            ))}
          </div>
        )}
      </section>
      <section aria-labelledby="new-address" className="space-y-4">
        <h2 id="new-address" className="text-2xl font-semibold">
          Nueva dirección
        </h2>
        {account.addresses.length >= 20 ? (
          <p
            role="status"
            className="mnt-store-surface rounded-[22px] border border-border/80 p-5 text-sm text-muted-foreground"
          >
            Ya alcanzaste el máximo de veinte direcciones guardadas. Elimina o edita una dirección
            existente si necesitas registrar otra.
          </p>
        ) : (
          <AddressForm
            departments={departments}
            initial={{
              recipientName: `${account.givenName ?? ""} ${account.familyName ?? ""}`.trim(),
              phoneE164: account.phoneE164 ?? "",
            }}
          />
        )}
      </section>
    </div>
  );
}
