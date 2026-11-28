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
    readonly code: "VALIDATION" | "NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "CookieConsentError";
  }
}

const cookiePurposes: ReadonlyArray<{
  readonly purpose: ConsentPurpose;
  readonly key: "functional" | "analytics" | "marketing";
}> = [
  { purpose: "FUNCTIONAL", key: "functional" },
  { purpose: "ANALYTICS", key: "analytics" },
  { purpose: "ADVERTISING", key: "marketing" },
];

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
    if (!policyVersion || policyVersion.length > 50) {
      throw new CookieConsentError("VALIDATION", "policyVersion must be 1 to 50 characters.");
    }
    const source = input.source.trim();
    if (!source || source.length > 100) {
      throw new CookieConsentError("VALIDATION", "source must be 1 to 100 characters.");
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
        const proofHash = Uint8Array.from(
          createHash("sha256")
            .update(
              JSON.stringify({
                subject: subjectIdentity,
                purpose: entry.purpose,
                granted: desired,
                policyVersion,
                source,
              }),
            )
            .digest(),
        );

        if (desired) {
          const alreadyActiveForVersion = matchingActive.some(
            (item) => item.policyVersion === policyVersion,
          );
          if (!alreadyActiveForVersion) {
            for (const stale of matchingActive) {
              await tx.consent.create({
                data: {
                  ...subjectWhere,
                  purpose: entry.purpose,
                  status: "REVOKED",
                  source,
                  policyVersion,
                  proofHash,
                  ipHash,
                  userAgentHash,
                  revokesId: stale.id,
                },
              });
              recordedCount += 1;
            }
            await tx.consent.create({
              data: {
                ...subjectWhere,
                purpose: entry.purpose,
                status: "GRANTED",
                source,
                policyVersion,
                proofHash,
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
                policyVersion,
                proofHash,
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

      return { recordedCount, policyVersion };
    });
  }
}
