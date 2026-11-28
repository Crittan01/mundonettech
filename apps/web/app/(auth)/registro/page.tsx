import Link from "next/link";
import { Suspense } from "react";

import { AuthShell } from "@/components/auth/auth-shell";
import { RegistrationForm } from "@/components/auth/customer-auth-forms";
import { getAuthPageSecurity } from "@/lib/security/auth-page";
import { normalizeInternalNextPath } from "@/lib/security/customer-auth-request";

export const metadata = { title: "Crear cuenta" };

async function RegisterContent({ searchParams }: PageProps<"/registro">) {
  const [security, params] = await Promise.all([getAuthPageSecurity(), searchParams]);
  const next = normalizeInternalNextPath(typeof params.next === "string" ? params.next : undefined);
  return (
    <AuthShell
      title="Crea tu cuenta"
      description="Regístrate con un correo válido. Te enviaremos un código para confirmarla."
      footer={
        <p>
          ¿Ya tienes cuenta?{" "}
          <Link
            className="text-primary underline"
            href={next ? `/ingresar?next=${encodeURIComponent(next)}` : "/ingresar"}
          >
            Inicia sesión
          </Link>
        </p>
      }
    >
      <RegistrationForm {...security} next={next} />
    </AuthShell>
  );
}

export default function RegisterPage(props: PageProps<"/registro">) {
  return (
    <Suspense
      fallback={
        <AuthShell
          title="Crea tu cuenta"
          description="Regístrate con un correo válido. Te enviaremos un código para confirmarla."
          footer={
            <p>
              ¿Ya tienes cuenta?{" "}
              <Link className="text-primary underline" href="/ingresar">
                Inicia sesión
              </Link>
            </p>
          }
        >
          <p role="status" className="text-sm text-muted-foreground">
            Preparando formulario de registro…
          </p>
        </AuthShell>
      }
    >
      <RegisterContent {...props} />
    </Suspense>
  );
}
