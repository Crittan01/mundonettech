import { createHash } from "node:crypto";

import { normalizeContactIdentity } from "@mundonettech/core";

import type { Prisma } from "./generated/client.js";

const NEWSLETTER_TOPIC = "newsletter";
const controlCharsPattern = /[\u0000-\u001f\u007f]/;
const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

function sha256Bytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(createHash("sha256").update(value, "utf8").digest());
}

export function newsletterAnonymousHash(normalizedEmail: string): Uint8Array<ArrayBuffer> {
  return sha256Bytes(`newsletter-email:${normalizedEmail}`);
}

export function newsletterRecipientEmailHash(normalizedEmail: string): Uint8Array<ArrayBuffer> {
  return sha256Bytes(normalizedEmail);
}

export function buildNewsletterConsentProof(payload: {
  readonly subject: string;
  readonly status: "GRANTED" | "REVOKED";
  readonly policyVersion: string;
  readonly source: string;
  readonly revokesId?: string;
}): Uint8Array<ArrayBuffer> {
  return sha256Bytes(JSON.stringify(payload));
}

export async function revokeNewsletterConsentForEmailsInTransaction(
  tx: Prisma.TransactionClient,
  emails: readonly (string | null | undefined)[],
  options: {
    readonly source: string;
    readonly policyVersion: string;
    readonly reason: "UNSUBSCRIBE" | "MANUAL";
    readonly suppress: boolean;
    readonly ipHash?: Uint8Array<ArrayBuffer> | null;
    readonly userAgentHash?: Uint8Array<ArrayBuffer> | null;
  },
): Promise<number> {
  const uniqueEmails = new Set<string>();
  for (const raw of emails) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed || trimmed.length > 320 || controlCharsPattern.test(trimmed)) continue;
    if (!emailPattern.test(trimmed)) continue;
    try {
      uniqueEmails.add(normalizeContactIdentity("EMAIL", trimmed));
    } catch {
      continue;
    }
  }
  if (uniqueEmails.size === 0) return 0;

  let revokedCount = 0;
  for (const normalizedEmail of [...uniqueEmails].sort()) {
    const anonSubjectHash = newsletterAnonymousHash(normalizedEmail);
    const emailHash = newsletterRecipientEmailHash(normalizedEmail);
    const activeAnonGrants = await tx.consent.findMany({
      where: {
        anonymousSubjectHash: anonSubjectHash,
        purpose: "MARKETING_EMAIL",
        status: "GRANTED",
        revokedBy: null,
      },
      orderBy: [{ occurredAt: "asc" }],
      select: { id: true },
    });
    for (const grant of activeAnonGrants) {
      const subjectDescriptor = `newsletter:${Buffer.from(anonSubjectHash).toString("hex")}`;
      await tx.consent.create({
        data: {
          customerId: null,
          anonymousSubjectHash: anonSubjectHash,
          purpose: "MARKETING_EMAIL",
          status: "REVOKED",
          source: options.source,
          policyVersion: options.policyVersion,
          revokesId: grant.id,
          proofHash: buildNewsletterConsentProof({
            subject: subjectDescriptor,
            status: "REVOKED",
            policyVersion: options.policyVersion,
            source: options.source,
            revokesId: grant.id,
          }),
          ipHash: options.ipHash ?? null,
          userAgentHash: options.userAgentHash ?? null,
        },
      });
      revokedCount += 1;
    }
    if (options.suppress) {
      await tx.$executeRaw`
        INSERT INTO "EmailSuppression" ("recipientHash", "topic", "reason")
        VALUES (${emailHash}, ${NEWSLETTER_TOPIC}, ${options.reason}::"EmailSuppressionReason")
        ON CONFLICT ("recipientHash", "topic") DO NOTHING
      `;
    }
  }
  return revokedCount;
}
