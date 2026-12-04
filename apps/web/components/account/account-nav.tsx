"use client";

import {
  Gift,
  Heart,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { useFormStatus } from "react-dom";

import { resetWishlistStore } from "@/components/catalog/wishlist-button";
import { Button } from "@/components/ui/button";
import { signOutCustomerAction } from "@/lib/actions/customer-auth";
import { cn } from "@/lib/utils";

const links = [
  { href: "/mi-cuenta", label: "Resumen", icon: LayoutDashboard },
  { href: "/mi-cuenta/pedidos", label: "Pedidos", icon: Package },
  { href: "/mi-cuenta/favoritos", label: "Favoritos", icon: Heart },
  { href: "/mi-cuenta/direcciones", label: "Direcciones", icon: MapPin },
  { href: "/mi-cuenta/beneficios", label: "Beneficios y Referidos", icon: Gift },
  { href: "/mi-cuenta/soporte", label: "Soporte", icon: LifeBuoy },
  { href: "/mi-cuenta/privacidad", label: "Privacidad", icon: ShieldCheck },
] as const;

function SignOutSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="ghost"
      size="sm"
      disabled={pending}
      aria-busy={pending}
      className="text-muted-foreground hover:text-foreground"
    >
      <LogOut className="size-4" aria-hidden="true" />
      <span>{pending ? "Cerrando sesión…" : "Cerrar sesión"}</span>
    </Button>
  );
}

function AccountNavContent({ pathname }: { readonly pathname: string | null }) {
  return (
    <div className="mnt-store-pill-bar mb-8 flex flex-col gap-3 rounded-[22px] border border-border/80 p-2.5 text-sm lg:flex-row lg:items-center lg:justify-between">
      <nav aria-label="Mi cuenta" className="flex min-w-0 flex-wrap items-center gap-1">
        {links.map(({ href, label, icon: Icon }) => {
          const active = pathname
            ? href === "/mi-cuenta"
              ? pathname === "/mi-cuenta"
              : pathname === href || pathname.startsWith(`${href}/`)
            : false;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 py-1.5 outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                active
                  ? "bg-studio-frame font-semibold text-brand-surface-foreground shadow-xs"
                  : "font-medium text-muted-foreground hover:bg-card hover:text-foreground",
              )}
            >
              <Icon
                className={cn("size-4 shrink-0", active && "text-brand-cyan")}
                aria-hidden="true"
              />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
      <form
        action={signOutCustomerAction}
        onSubmit={() => resetWishlistStore()}
        className="shrink-0 self-start lg:self-auto"
      >
        <SignOutSubmitButton />
      </form>
    </div>
  );
}

function ActiveAccountNav() {
  const pathname = usePathname();
  return <AccountNavContent pathname={pathname} />;
}

export function AccountNav() {
  return (
    <Suspense fallback={<AccountNavContent pathname={null} />}>
      <ActiveAccountNav />
    </Suspense>
  );
}
