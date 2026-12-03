import Link from "next/link";
import { Suspense } from "react";

import { AdminInvitationForm } from "@/components/admin/admin-invitation-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { getAuthPageSecurity } from "@/lib/security/auth-page";

export const metadata = { title: "Activar invitación administrativa" };

function AdminInvitationFooter() {
  return (
    <p>
      ¿Ya activaste tu cuenta?{" "}
      <Link href="/admin/login" className="font-medium text-primary underline underline-offset-4">
        Ir al acceso administrativo
      </Link>
    </p>
  );
}

async function AdminInvitationContent({ searchParams }: PageProps<"/admin/invitacion">) {
  const [security, params] = await Promise.all([getAuthPageSecurity(), searchParams]);
  const email = typeof params.email === "string" ? params.email.slice(0, 320) : "";
  return (
    <AuthShell
      context="admin"
      title="Activa tu invitación"
      description="Verifica el código recibido y define una contraseña segura. Después configurarás tu autenticador."
      footer={<AdminInvitationFooter />}
    >
      <AdminInvitationForm {...security} defaultEmail={email} />
    </AuthShell>
  );
}

export default function AdminInvitationPage(props: PageProps<"/admin/invitacion">) {
  return (
    <Suspense
      fallback={
        <AuthShell
          context="admin"
          title="Activa tu invitación"
          description="Verifica el código recibido y define una contraseña segura. Después configurarás tu autenticador."
          footer={<AdminInvitationFooter />}
        >
          <p role="status" className="text-sm text-muted-foreground">
            Preparando activación segura…
          </p>
        </AuthShell>
      }
    >
      <AdminInvitationContent {...props} />
    </Suspense>
  );
}
