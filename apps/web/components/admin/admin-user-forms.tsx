"use client";

import { adminRing, adminRoles, canAssignAdminRole, type AdminRoleValue } from "@mundonettech/core";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { AdminCharacterCount } from "@/components/admin/admin-character-count";
import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { FieldHelpHint, TitleCaseInput, ValidatedEmailInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { inviteAdministratorAction, updateAdministratorAction } from "@/lib/actions/admin-users";
import { useHydrated } from "@/lib/use-hydrated";

function roleOptionLabel(role: AdminRoleValue, labels: Record<AdminRoleValue, string>): string {
  return `${labels[role]} (Anillo ${adminRing(role)})`;
}

export function InviteAdministratorForm({
  actorRole,
  labels,
}: {
  actorRole: AdminRoleValue;
  labels: Record<AdminRoleValue, string>;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(inviteAdministratorAction, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const nameFieldRef = useRef<HTMLDivElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  const [revision, setRevision] = useState(0);
  const [displayName, setDisplayName] = useState("");
  const roles = adminRoles.filter((role) => canAssignAdminRole(actorRole, role));
  const nameError =
    displayName.trim().length === 1 ? "El nombre debe tener entre 2 y 120 caracteres." : undefined;

  useEffect(() => {
    const input = nameFieldRef.current?.querySelector<HTMLInputElement>("#invite-name");
    if (!input) return;
    const current = (input.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter((token) => Boolean(token));
    if (!current.includes("invite-name-count")) {
      input.setAttribute("aria-describedby", [...current, "invite-name-count"].join(" "));
    }
  }, [displayName, nameError, revision]);

  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
      setDisplayName("");
      setRevision((current) => current + 1);
    }
  }, [state]);

  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const form = event.currentTarget;
        const nativeValid = form.checkValidity();
        if (nameError || !nativeValid) {
          window.requestAnimationFrame(() => {
            form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
          });
          return;
        }
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="grid min-w-0 gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 sm:p-5"
    >
      <ValidatedEmailInput
        key={`email-${revision}`}
        id="invite-email"
        name="email"
        label="Correo del administrador"
        description="Elimina espacios y normaliza mayúsculas antes de enviar. Usa una cuenta a la que la persona invitada tenga acceso."
        impact="Entrega de la invitación y futura activación con MFA"
        required
        disabled={pending}
      />
      <div ref={nameFieldRef} className="min-w-0">
        <TitleCaseInput
          key={`name-${revision}`}
          id="invite-name"
          name="displayName"
          label="Nombre para identificar la cuenta"
          description="Usa entre 2 y 120 caracteres. No incluyas contraseñas, códigos ni datos de contacto adicionales."
          required
          maxLength={120}
          disabled={pending}
          error={nameError}
          onValueChange={setDisplayName}
        />
        <AdminCharacterCount id="invite-name-count" length={displayName.length} maximum={120} />
      </div>
      <div className="min-w-0 space-y-2">
        <Label htmlFor="invite-role">Rol y anillo de acceso</Label>
        <Select
          key={`role-${revision}`}
          id="invite-role"
          name="role"
          required
          disabled={pending}
          aria-describedby="invite-role-help"
        >
          {roles.map((role) => (
            <option key={role} value={role}>
              {roleOptionLabel(role, labels)}
            </option>
          ))}
        </Select>
        <FieldHelpHint
          id="invite-role-help"
          description="Anillo 1: gobierno · Anillo 2: gestión · Anillo 3: operación. Solo aparecen los roles que tu anillo puede asignar; el servidor vuelve a validar esta autorización antes de crear la invitación."
        />
      </div>
      <div className="flex items-start sm:pt-7">
        <Button type="submit" disabled={!hydrated || pending || roles.length === 0}>
          {pending ? "Invitando…" : "Enviar invitación"}
        </Button>
      </div>
      <div className="min-w-0 sm:col-span-2">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function AdministratorEditor({
  target,
  actorRole,
  labels,
}: {
  target: {
    id: string;
    role: AdminRoleValue;
    status: "INVITED" | "ACTIVE" | "SUSPENDED";
    canReactivate?: boolean;
  };
  actorRole: AdminRoleValue;
  labels: Record<AdminRoleValue, string>;
}) {
  const hydrated = useHydrated();
  const [confirmSuspendOpen, setConfirmSuspendOpen] = useState(false);
  const [confirmActionKind, setConfirmActionKind] = useState<
    "suspend" | "reactivate" | "escalate" | null
  >(null);
  const pendingFormDataRef = useRef<FormData | null>(null);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await updateAdministratorAction(previous, formData);
      setConfirmSuspendOpen(false);
      setConfirmActionKind(null);
      pendingFormDataRef.current = null;
      return result;
    },
    initialActionState,
  );
  const serverStateKey = `${target.role}:${target.status}:${target.canReactivate ? "1" : "0"}`;
  const [syncedKey, setSyncedKey] = useState(serverStateKey);
  const [selectedRole, setSelectedRole] = useState<AdminRoleValue>(target.role);
  const [selectedStatus, setSelectedStatus] = useState(target.status);
  if (syncedKey !== serverStateKey) {
    setSyncedKey(serverStateKey);
    setSelectedRole(target.role);
    setSelectedStatus(target.status);
  }
  const roles = adminRoles.filter((role) => canAssignAdminRole(actorRole, role));
  const allowedStatuses: Array<{ value: "INVITED" | "ACTIVE" | "SUSPENDED"; label: string }> =
    target.status === "INVITED"
      ? [
          { value: "INVITED", label: "Invitado" },
          { value: "SUSPENDED", label: "Suspendido" },
        ]
      : target.status === "ACTIVE"
        ? [
            { value: "ACTIVE", label: "Activo" },
            { value: "SUSPENDED", label: "Suspendido" },
          ]
        : target.canReactivate === false
          ? [{ value: "SUSPENDED", label: "Suspendido" }]
          : [
              { value: "SUSPENDED", label: "Suspendido" },
              { value: "ACTIVE", label: "Activo" },
            ];
  if (!canAssignAdminRole(actorRole, target.role)) {
    return (
      <p className="text-sm text-muted-foreground">
        Solo lectura: tu rol no permite administrar una cuenta de este anillo.
      </p>
    );
  }
  const willSuspend = selectedStatus === "SUSPENDED" && target.status !== "SUSPENDED";
  const willReactivate = target.status === "SUSPENDED" && selectedStatus === "ACTIVE";
  const willEscalateToRingOne =
    selectedRole !== target.role &&
    ((adminRing(selectedRole) === 1 && adminRing(target.role) !== 1) ||
      selectedRole === "SUPERADMIN");
  const confirmDialogProps =
    confirmActionKind === "reactivate"
      ? {
          title: "Reactivar cuenta administrativa",
          description: willEscalateToRingOne
            ? "Se retirará el bloqueo de autenticación, la cuenta volverá al estado activo y recibirá permisos de Anillo 1 (gobierno). Este cambio exige MFA reciente y queda en el registro de auditoría."
            : "Se retirará el bloqueo de autenticación y la cuenta podrá volver a iniciar sesión con MFA. Este cambio exige MFA reciente y queda en el registro de auditoría.",
          confirmLabel: "Reactivar administrador",
          tone: "primary" as const,
        }
      : confirmActionKind === "escalate"
        ? {
            title: "Confirmar ascenso a Anillo 1",
            description:
              selectedRole === "SUPERADMIN"
                ? "Asignarás el rol de superadministrador con acceso total de gobierno sobre cuentas, credenciales y configuración. Este cambio exige MFA reciente y queda en el registro de auditoría."
                : "Esta cuenta pasará a Anillo 1 (gobierno) con privilegios ampliados sobre el panel. Este cambio exige MFA reciente y queda en el registro de auditoría.",
            confirmLabel: "Confirmar ascenso",
            tone: "destructive" as const,
          }
        : {
            title: "Suspender cuenta administrativa",
            description:
              "Al suspender esta cuenta se bloquea su autenticación y se revocan todas sus sesiones activas. Este cambio exige MFA reciente y queda en el registro de auditoría.",
            confirmLabel: "Suspender administrador",
            tone: "destructive" as const,
          };
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const form = event.currentTarget;
        if (!form.checkValidity()) {
          window.requestAnimationFrame(() => {
            form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
          });
          return;
        }
        const formData = new FormData(form);
        if (willSuspend) {
          pendingFormDataRef.current = formData;
          setConfirmActionKind("suspend");
          setConfirmSuspendOpen(true);
          return;
        }
        if (willReactivate) {
          pendingFormDataRef.current = formData;
          setConfirmActionKind("reactivate");
          setConfirmSuspendOpen(true);
          return;
        }
        if (willEscalateToRingOne) {
          pendingFormDataRef.current = formData;
          setConfirmActionKind("escalate");
          setConfirmSuspendOpen(true);
          return;
        }
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-3"
    >
      <input type="hidden" name="targetId" value={target.id} />
      <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={`role-${target.id}`}>Nuevo rol</Label>
          <Select
            id={`role-${target.id}`}
            name="role"
            value={selectedRole}
            onChange={(event) => setSelectedRole(event.target.value as AdminRoleValue)}
            disabled={pending}
            required
            aria-describedby={`role-help-${target.id}`}
          >
            {roles.map((role) => (
              <option key={role} value={role}>
                {roleOptionLabel(role, labels)}
              </option>
            ))}
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={`status-${target.id}`}>Nuevo estado</Label>
          <Select
            id={`status-${target.id}`}
            name="status"
            value={selectedStatus}
            onChange={(event) =>
              setSelectedStatus(event.target.value as "INVITED" | "ACTIVE" | "SUSPENDED")
            }
            disabled={pending}
            required
            aria-describedby={`status-help-${target.id}`}
          >
            {allowedStatuses.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="outline" disabled={!hydrated || pending}>
          {pending ? "Guardando…" : "Guardar"}
        </Button>
      </div>
      <FieldHelpHint
        id={`role-help-${target.id}`}
        description="Anillo 1: gobierno · Anillo 2: gestión · Anillo 3: operación."
      />
      <p id={`status-help-${target.id}`} className="text-xs text-muted-foreground">
        {willSuspend
          ? "Al suspender se bloquea la autenticación y se revocan las sesiones activas. El cambio exige confirmación y MFA reciente."
          : willReactivate
            ? "Al reactivar se retira el bloqueo de autenticación para permitir nuevos accesos con MFA. El cambio exige confirmación y MFA reciente."
            : willEscalateToRingOne
              ? "El ascenso a Anillo 1 otorga permisos de gobierno. El cambio exige confirmación y MFA reciente."
              : "Los cambios de rol o estado exigen MFA reciente y quedan en el registro de auditoría."}
      </p>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={confirmSuspendOpen}
        onOpenChange={(nextOpen) => {
          setConfirmSuspendOpen(nextOpen);
          if (!nextOpen) {
            setConfirmActionKind(null);
            pendingFormDataRef.current = null;
          }
        }}
        title={confirmDialogProps.title}
        description={confirmDialogProps.description}
        confirmLabel={confirmDialogProps.confirmLabel}
        tone={confirmDialogProps.tone}
        busy={pending}
        onConfirm={() => {
          if (!hydrated || pending || !pendingFormDataRef.current) return;
          const formData = pendingFormDataRef.current;
          startTransition(() => action(formData));
        }}
      />
    </form>
  );
}
