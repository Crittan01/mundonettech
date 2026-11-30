export const ADMIN_MFA_REAUTH_EVENT = "admin:mfa-reauth-required";

export function requestAdminMfaReauth(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ADMIN_MFA_REAUTH_EVENT));
}
