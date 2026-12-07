import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AdminMfaForm } from "@/components/admin/admin-auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { signOutAdminAction } from "@/lib/actions/admin-auth";
import { normalizeAdminNextPath } from "@/lib/admin-presenters";
import { AdminAuthorizationError, getAdminSession } from "@/lib/security/admin-auth";
import { getAuthPageSecurity } from "@/lib/security/auth-page";

export const metadata = { title: "Verificación administrativa" };

async function sessionOrRedirect() {
  try {
    return await getAdminSession({ requireAal2: false });
  } catch (error) {
    if (error instanceof AdminAuthorizationError) redirect("/admin/login?reason=security");
    throw error;
  }
}

async function AdminMfaContent({ searchParams }: PageProps<"/admin/login/mfa">) {
  const session = await sessionOrRedirect();
  const [security, factors, params] = await Promise.all([
    getAuthPageSecurity(),
    session.supabase.auth.mfa.listFactors(),
    searchParams,
  ]);
  if (factors.error) throw new Error("Unable to list MFA factors.");
  const verified = factors.data.totp.find((factor) => factor.status === "verified");
  const canUseRecoveryCode = Boolean(verified) || session.profile.mfaEnrolledAt !== null;
  const returnHref =
    normalizeAdminNextPath(typeof params.next === "string" ? params.next : undefined) ?? "/admin";
  return (
    <AuthShell
      context="admin"
      title="Verifica tu identidad"
      description="El panel exige un segundo factor válido y una sesión reciente."
      footer={
        <form action={signOutAdminAction} method="post">
          <Button type="submit" variant="outline" size="sm">
            Cerrar sesión
          </Button>
        </form>
      }
    >
      <AdminMfaForm
        {...security}
        verifiedFactorId={verified?.id ?? null}
        canUseRecoveryCode={canUseRecoveryCode}
        returnHref={returnHref}
      />
    </AuthShell>
  );
}

export default function AdminMfaPage(props: PageProps<"/admin/login/mfa">) {
  return (
    <Suspense
      fallback={
        <AuthShell
          context="admin"
          title="Verifica tu identidad"
          description="El panel exige un segundo factor válido y una sesión reciente."
        >
          <p role="status" className="text-sm text-muted-foreground">
            Consultando estado de tu autenticador…
          </p>
        </AuthShell>
      }
    >
      <AdminMfaContent {...props} />
    </Suspense>
  );
}
