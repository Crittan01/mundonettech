import { createHash } from "node:crypto";

import type { ConsentPurpose, PrismaClient } from "./generated/client.js";
import { acquireOperationLocks, assertUuid, inInventoryTransaction } from "./inventory-shared.js";
import { cancelPendingMetaCapiForCustomerInTransaction } from "./meta-capi.js";

export type CookieConsentSubject =
  | { readonly kind: "CUSTOMER"; readonly customerId: string }
  | { readonly kind: "ANONYMOUS"; readonly anonymousSubjectHash: Uint8Array<ArrayBuffer> };

export interface CookiePreferencesAuditInput {
  readonly subject: CookieConsentSubject;
  readonly policyVersion: string;
  readonly fallbackPolicyVersion?: string;
  readonly source: string;
  readonly functional: boolean;
  readonly analytics: boolean;
  readonly marketing: boolean;
  readonly ipHash: Uint8Array<ArrayBuffer>;
  readonly userAgentHash: Uint8Array<ArrayBuffer> | null;
}

export interface CookiePreferencesAuditResult {
  readonly recordedCount: number;
  readonly policyVersion: string;
}

export class CookieConsentError extends Error {
  constructor(
    readonly code: "VALIDATION" | "NOT_FOUND" | "POLICY_VERSION_MISMATCH",
    message: string,
    readonly currentPolicyVersion?: string,
  ) {
    super(message);
    this.name = "CookieConsentError";
  }
}

const policyVersionPattern = /^[A-Za-z0-9._-]+$/;
const sourcePattern = /^[A-Za-z0-9._:-]+$/;

const cookiePurposes: ReadonlyArray<{
  readonly purpose: ConsentPurpose;
  readonly key: "functional" | "analytics" | "marketing";
}> = [
  { purpose: "FUNCTIONAL", key: "functional" },
  { purpose: "ANALYTICS", key: "analytics" },
  { purpose: "ADVERTISING", key: "marketing" },
];

function buildProofHash(payload: {
  readonly subject: string;
  readonly purpose: ConsentPurpose;
  readonly status: "GRANTED" | "REVOKED";
  readonly policyVersion: string;
  readonly source: string;
  readonly revokesId?: string;
}): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(createHash("sha256").update(JSON.stringify(payload)).digest());
}

function validateHash(value: Uint8Array<ArrayBuffer>, field: string): Uint8Array<ArrayBuffer> {
  if (!(value instanceof Uint8Array) || value.byteLength !== 32) {
    throw new CookieConsentError("VALIDATION", `${field} must be a 32-byte digest.`);
  }
  return Uint8Array.from(value);
}

export class CookieConsentService {
  constructor(private readonly db: PrismaClient) {}

  async recordPreferences(
    input: CookiePreferencesAuditInput,
  ): Promise<CookiePreferencesAuditResult> {
    const policyVersion = input.policyVersion.trim();
    if (!policyVersion || policyVersion.length > 50 || !policyVersionPattern.test(policyVersion)) {
      throw new CookieConsentError(
        "VALIDATION",
        "policyVersion must be 1 to 50 safe identifier characters.",
      );
    }
    const fallbackPolicyVersion = input.fallbackPolicyVersion?.trim();
    if (
      fallbackPolicyVersion !== undefined &&
      (!fallbackPolicyVersion ||
        fallbackPolicyVersion.length > 50 ||
        !policyVersionPattern.test(fallbackPolicyVersion))
    ) {
      throw new CookieConsentError(
        "VALIDATION",
        "fallbackPolicyVersion must be 1 to 50 safe identifier characters.",
      );
    }
    const source = input.source.trim();
    if (!source || source.length > 100 || !sourcePattern.test(source)) {
      throw new CookieConsentError(
        "VALIDATION",
        "source must be 1 to 100 safe identifier characters.",
      );
    }
    const ipHash = validateHash(input.ipHash, "ipHash");
    const userAgentHash =
      input.userAgentHash === null ? null : validateHash(input.userAgentHash, "userAgentHash");

    if (input.subject.kind === "CUSTOMER") {
      try {
        assertUuid(input.subject.customerId, "customerId");
      } catch {
        throw new CookieConsentError("VALIDATION", "customerId must be a valid UUID.");
      }
    } else {
      validateHash(input.subject.anonymousSubjectHash, "anonymousSubjectHash");
    }

    return inInventoryTransaction(this.db, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('store-settings-default'))`;
      const settings = await tx.storeSettings.findUnique({
        where: { key: "default" },
        select: { privacyPolicyVersion: true },
      });
      const authoritativePolicyVersion =
        settings?.privacyPolicyVersion?.trim() || fallbackPolicyVersion || "1.1.0";
      if (policyVersion !== authoritativePolicyVersion) {
        throw new CookieConsentError(
          "POLICY_VERSION_MISMATCH",
          `Policy version ${policyVersion} does not match active version ${authoritativePolicyVersion}.`,
          authoritativePolicyVersion,
        );
      }

      let subjectWhere:
        | { customerId: string; anonymousSubjectHash: null }
        | { customerId: null; anonymousSubjectHash: Uint8Array<ArrayBuffer> };
      let subjectIdentity: string;

      if (input.subject.kind === "CUSTOMER") {
        await acquireOperationLocks(tx, [`growth-customer:${input.subject.customerId}`]);
        const customer = await tx.customer.findFirst({
          where: {
            id: input.subject.customerId,
            status: { in: ["GUEST", "ACTIVE"] },
            deletedAt: null,
          },
          select: { id: true },
        });
        if (!customer) {
          throw new CookieConsentError("NOT_FOUND", "Active customer account not found.");
        }
        subjectWhere = { customerId: customer.id, anonymousSubjectHash: null };
        subjectIdentity = `customer:${customer.id}`;
      } else {
        const subjectHash = Uint8Array.from(input.subject.anonymousSubjectHash);
        const hex = Buffer.from(subjectHash).toString("hex");
        await acquireOperationLocks(tx, [`cookie-anon:${hex}`]);
        subjectWhere = { customerId: null, anonymousSubjectHash: subjectHash };
        subjectIdentity = `anon:${hex}`;
      }

      const activeConsents = await tx.consent.findMany({
        where: {
          ...subjectWhere,
          purpose: { in: ["FUNCTIONAL", "ANALYTICS", "ADVERTISING"] },
          status: "GRANTED",
          revokedBy: null,
        },
        select: { id: true, purpose: true, policyVersion: true },
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      });

      let recordedCount = 0;
      let revokedAdvertising = false;

      for (const entry of cookiePurposes) {
        const desired = input[entry.key];
        const matchingActive = activeConsents.filter((item) => item.purpose === entry.purpose);

        if (desired) {
          const currentVersionActive = matchingActive.find(
            (item) => item.policyVersion === authoritativePolicyVersion,
          );
          const staleConsents = currentVersionActive
            ? matchingActive.filter((item) => item.id !== currentVersionActive.id)
            : matchingActive;

          for (const stale of staleConsents) {
            await tx.consent.create({
              data: {
                ...subjectWhere,
                purpose: entry.purpose,
                status: "REVOKED",
                source,
                policyVersion: authoritativePolicyVersion,
                proofHash: buildProofHash({
                  subject: subjectIdentity,
                  purpose: entry.purpose,
                  status: "REVOKED",
                  policyVersion: authoritativePolicyVersion,
                  source,
                  revokesId: stale.id,
                }),
                ipHash,
                userAgentHash,
                revokesId: stale.id,
              },
            });
            recordedCount += 1;
          }

          if (!currentVersionActive) {
            await tx.consent.create({
              data: {
                ...subjectWhere,
                purpose: entry.purpose,
                status: "GRANTED",
                source,
                policyVersion: authoritativePolicyVersion,
                proofHash: buildProofHash({
                  subject: subjectIdentity,
                  purpose: entry.purpose,
                  status: "GRANTED",
                  policyVersion: authoritativePolicyVersion,
                  source,
                }),
                ipHash,
                userAgentHash,
                revokesId: null,
              },
            });
            recordedCount += 1;
          }
        } else if (matchingActive.length > 0) {
          for (const active of matchingActive) {
            await tx.consent.create({
              data: {
                ...subjectWhere,
                purpose: entry.purpose,
                status: "REVOKED",
                source,
                policyVersion: authoritativePolicyVersion,
                proofHash: buildProofHash({
                  subject: subjectIdentity,
                  purpose: entry.purpose,
                  status: "REVOKED",
                  policyVersion: authoritativePolicyVersion,
                  source,
                  revokesId: active.id,
                }),
                ipHash,
                userAgentHash,
                revokesId: active.id,
              },
            });
            recordedCount += 1;
          }
          if (entry.purpose === "ADVERTISING") revokedAdvertising = true;
        }
      }

      if (revokedAdvertising && input.subject.kind === "CUSTOMER") {
        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
        const now = nowRows[0]?.now ?? new Date();
        await cancelPendingMetaCapiForCustomerInTransaction(tx, input.subject.customerId, now);
      }

      return { recordedCount, policyVersion: authoritativePolicyVersion };
    });
  }
}
