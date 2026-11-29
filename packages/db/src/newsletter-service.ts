import { createHmac, timingSafeEqual } from "node:crypto";

import {
  maskEmail,
  maskName,
  normalizeContactIdentity,
  type AdminPermission,
} from "@mundonettech/core";

import { retryableLockDivergenceError } from "./crm-shared.js";
import type { Prisma, PrismaClient } from "./generated/client.js";
import { acquireOperationLocks, assertUuid, inInventoryTransaction } from "./inventory-shared.js";
import { revokeCustomerLifecycleConsentInTransaction } from "./lifecycle-cancellation.js";
import {
  buildNewsletterConsentProof,
  newsletterAnonymousHash,
  newsletterRecipientEmailHash,
} from "./newsletter-shared.js";
import {
  AdminActorAuthorizationError,
  assertAdminActorInTransaction,
  isAdminSelfDealingCustomer,
  recordAdminAction,
} from "./primitives.js";

export type NewsletterErrorCode = "VALIDATION" | "CONFLICT" | "NOT_FOUND" | "FORBIDDEN";

export class NewsletterError extends Error {
  constructor(
    readonly code: NewsletterErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "NewsletterError";
  }
}

export interface NewsletterSubscribeInput {
  readonly email: string;
  readonly givenName?: string | null;
  readonly source: "footer" | "home" | "promo";
  readonly consentAccepted: boolean;
  readonly fallbackPolicyVersion?: string;
  readonly authenticatedCustomerId?: string | null;
  readonly ipHash?: Uint8Array<ArrayBuffer> | null;
  readonly userAgentHash?: Uint8Array<ArrayBuffer> | null;
}

export interface NewsletterSubscribeResult {
  readonly contactId: string;
  readonly status: "SUBSCRIBED" | "ALREADY_SUBSCRIBED" | "SUPPRESSED";
  readonly policyVersion: string;
  readonly unsubscribeToken: string;
}

export interface NewsletterSubscriberItem {
  readonly contactId: string;
  readonly maskedEmail: string;
  readonly maskedName: string | null;
  readonly status: "SUBSCRIBED" | "UNSUBSCRIBED";
  readonly source: string;
  readonly policyVersion: string | null;
  readonly linkedCustomer: boolean;
  readonly consentedAt: string | null;
  readonly unsubscribedAt: string | null;
  readonly createdAt: string;
}

export interface NewsletterSubscribersPage {
  readonly items: readonly NewsletterSubscriberItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly stats: {
    readonly total: number;
    readonly subscribed: number;
    readonly unsubscribed: number;
  };
}

export interface NewsletterAdminAudit {
  readonly actorAdminUserId: string;
  readonly requestId?: string;
  readonly ipHash: Uint8Array<ArrayBuffer>;
  readonly userAgentHash: Uint8Array<ArrayBuffer> | null;
}

const NEWSLETTER_TOPIC = "newsletter";
const DEFAULT_RETENTION_MONTHS = 24;
const controlCharsPattern = /[\u0000-\u001f\u007f]/;
const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
const policyVersionPattern = /^[A-Za-z0-9._-]+$/;
const allowedSources = new Set(["footer", "home", "promo"]);
const canonicalLowerUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hmacBase64UrlPattern = /^[A-Za-z0-9_-]{43}$/;

function recipientEmailHash(normalizedEmail: string): Uint8Array<ArrayBuffer> {
  return newsletterRecipientEmailHash(normalizedEmail);
}

function validateOptionalHash(
  value: Uint8Array<ArrayBuffer> | null | undefined,
  field: string,
): Uint8Array<ArrayBuffer> | null {
  if (value === null || value === undefined) return null;
  if (!(value instanceof Uint8Array) || value.byteLength !== 32) {
    throw new NewsletterError("VALIDATION", `${field} must be a 32-byte digest.`);
  }
  return Uint8Array.from(value);
}

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new NewsletterError("VALIDATION", "Email is required.");
  }
  const trimmed = raw.trim().toLowerCase();
  if (
    !trimmed ||
    trimmed.length > 320 ||
    controlCharsPattern.test(trimmed) ||
    !emailPattern.test(trimmed)
  ) {
    throw new NewsletterError("VALIDATION", "Invalid email address.");
  }
  return normalizeContactIdentity("EMAIL", trimmed);
}

function normalizeGivenName(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") {
    throw new NewsletterError("VALIDATION", "Name must be a string.");
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.length > 100 ||
    controlCharsPattern.test(trimmed) ||
    /<(?:[a-zA-Z!/])/.test(trimmed)
  ) {
    throw new NewsletterError("VALIDATION", "Name contains invalid characters or exceeds length.");
  }
  return trimmed;
}

function buildConsentProof(payload: {
  readonly subject: string;
  readonly status: "GRANTED" | "REVOKED";
  readonly policyVersion: string;
  readonly source: string;
  readonly revokesId?: string;
}): Uint8Array<ArrayBuffer> {
  return buildNewsletterConsentProof(payload);
}

function addMonthsUtc(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

function hasNewIds(previous: readonly string[], current: readonly string[]): boolean {
  const held = new Set(previous);
  return current.some((id) => !held.has(id));
}

async function peekEnteredSegmentIdsForCustomer(
  tx: Prisma.TransactionClient,
  customerId: string,
): Promise<string[]> {
  const rows = await tx.$queryRaw<Array<{ segmentId: string }>>`
    WITH latest AS (
      SELECT DISTINCT ON (membership."segmentId", membership."customerId")
        membership."segmentId",
        membership."status"
      FROM "CustomerSegmentMembership" membership
      WHERE membership."customerId" = ${customerId}::uuid
      ORDER BY membership."segmentId", membership."customerId", membership."sequence" DESC
    )
    SELECT DISTINCT "segmentId" FROM latest WHERE "status" = 'ENTERED' ORDER BY "segmentId"
  `;
  return rows.map((row) => row.segmentId);
}

interface SqlSubscriberRow {
  readonly contactId: string;
  readonly email: string;
  readonly givenName: string | null;
  readonly familyName: string | null;
  readonly contactSource: string;
  readonly customerId: string | null;
  readonly createdAt: Date;
  readonly isSubscribed: boolean;
  readonly effectiveSource: string;
  readonly effectivePolicyVersion: string | null;
  readonly consentedAt: Date | null;
  readonly unsubscribedAt: Date | null;
}

interface SqlSubscriberStatsRow {
  readonly total: bigint;
  readonly subscribed: bigint;
  readonly unsubscribed: bigint;
}

export class NewsletterService {
  constructor(
    private readonly db: PrismaClient,
    private readonly options: { readonly hmacSecret: string },
  ) {
    if (!options.hmacSecret || options.hmacSecret.length < 16) {
      throw new NewsletterError("VALIDATION", "Newsletter HMAC secret must be at least 16 chars.");
    }
  }

  createUnsubscribeToken(contactId: string, normalizedEmail: string): string {
    assertUuid(contactId, "contactId");
    const sig = createHmac("sha256", this.options.hmacSecret)
      .update(`newsletter-unsubscribe:${contactId}:${normalizedEmail}`, "utf8")
      .digest("base64url");
    return `nl.${contactId}.${sig}`;
  }

  private parseToken(token: string): { readonly contactId: string; readonly signature: string } {
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== "nl") {
      throw new NewsletterError("VALIDATION", "Newsletter unsubscribe token is malformed.");
    }
    const contactId = parts[1] ?? "";
    const signature = parts[2] ?? "";
    if (!canonicalLowerUuidPattern.test(contactId) || !hmacBase64UrlPattern.test(signature)) {
      throw new NewsletterError("VALIDATION", "Newsletter unsubscribe token is malformed.");
    }
    return { contactId, signature };
  }

  private isSignatureValid(contactId: string, normalizedEmail: string, signature: string): boolean {
    const expected = createHmac("sha256", this.options.hmacSecret)
      .update(`newsletter-unsubscribe:${contactId}:${normalizedEmail}`, "utf8")
      .digest("base64url");
    const a = Buffer.from(signature, "utf8");
    const b = Buffer.from(expected, "utf8");
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private async resolveActiveTargetFromContact(
    tx: Prisma.TransactionClient | PrismaClient,
    startContact: {
      readonly id: string;
      readonly status: string;
      readonly email: string | null;
      readonly customerId: string | null;
      readonly mergedIntoContactId: string | null;
    },
  ) {
    if (startContact.status === "ACTIVE") return startContact;
    let targetId = startContact.mergedIntoContactId;
    const visited = new Set<string>([startContact.id]);
    for (let depth = 0; depth < 8 && targetId; depth += 1) {
      if (visited.has(targetId)) break;
      visited.add(targetId);
      const candidate = await tx.contact.findUnique({
        where: { id: targetId },
        select: {
          id: true,
          status: true,
          deletedAt: true,
          email: true,
          customerId: true,
          mergedIntoContactId: true,
        },
      });
      if (!candidate || candidate.deletedAt) break;
      if (candidate.status === "ACTIVE") return candidate;
      targetId = candidate.mergedIntoContactId;
    }
    return null;
  }

  private async resolveTokenContactAndEmail(
    tx: Prisma.TransactionClient | PrismaClient,
    contactId: string,
    signature: string,
  ): Promise<{
    readonly targetContactId: string;
    readonly normalizedEmail: string;
    readonly customerId: string | null;
  }> {
    const tokenContact = await tx.contact.findFirst({
      where: {
        id: contactId,
        status: { in: ["ACTIVE", "MERGED"] },
        deletedAt: null,
      },
      select: {
        id: true,
        status: true,
        email: true,
        customerId: true,
        mergedIntoContactId: true,
      },
    });
    if (!tokenContact) {
      throw new NewsletterError("NOT_FOUND", "Unsubscribe link is no longer available.");
    }
    const activeTarget = await this.resolveActiveTargetFromContact(tx, tokenContact);
    if (!activeTarget) {
      throw new NewsletterError("NOT_FOUND", "Unsubscribe link is no longer available.");
    }

    const candidateEmails: string[] = [];
    for (const raw of [tokenContact.email, activeTarget.email]) {
      if (!raw) continue;
      try {
        const normalized = normalizeContactIdentity("EMAIL", raw);
        if (!candidateEmails.includes(normalized)) {
          candidateEmails.push(normalized);
        }
      } catch {
        continue;
      }
    }
    if (candidateEmails.length === 0) {
      throw new NewsletterError("NOT_FOUND", "Unsubscribe link is no longer available.");
    }

    let matchedEmail: string | null = null;
    for (const candidateEmail of candidateEmails) {
      if (this.isSignatureValid(contactId, candidateEmail, signature)) {
        matchedEmail = candidateEmail;
        break;
      }
    }
    if (!matchedEmail) {
      throw new NewsletterError("VALIDATION", "Newsletter unsubscribe token is invalid.");
    }

    return {
      targetContactId: activeTarget.id,
      normalizedEmail: matchedEmail,
      customerId: activeTarget.customerId ?? tokenContact.customerId,
    };
  }

  private async resolveActiveContactByEmail(
    tx: Prisma.TransactionClient,
    normalizedEmail: string,
    emailHash: Uint8Array<ArrayBuffer>,
  ) {
    const direct = await tx.contact.findFirst({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        OR: [
          { email: { equals: normalizedEmail, mode: "insensitive" } },
          {
            identities: {
              some: {
                kind: "EMAIL",
                valueHash: emailHash,
                retiredAt: null,
              },
            },
          },
        ],
      },
      orderBy: [{ createdAt: "asc" }],
    });
    if (direct) return direct;

    const merged = await tx.contact.findFirst({
      where: {
        status: "MERGED",
        deletedAt: null,
        mergedIntoContactId: { not: null },
        email: { equals: normalizedEmail, mode: "insensitive" },
      },
      select: { mergedIntoContactId: true },
    });
    let targetId = merged?.mergedIntoContactId ?? null;
    for (let depth = 0; depth < 8 && targetId; depth += 1) {
      const candidate = await tx.contact.findUnique({ where: { id: targetId } });
      if (!candidate || candidate.deletedAt) break;
      if (candidate.status === "ACTIVE") return candidate;
      targetId = candidate.mergedIntoContactId;
    }
    return null;
  }

  async subscribe(input: NewsletterSubscribeInput): Promise<NewsletterSubscribeResult> {
    if (input.consentAccepted !== true) {
      throw new NewsletterError("VALIDATION", "Explicit Ley 1581 consent is required.");
    }
    if (!allowedSources.has(input.source)) {
      throw new NewsletterError("VALIDATION", "Invalid newsletter subscription source.");
    }
    const normalizedEmail = normalizeEmail(input.email);
    const givenName = normalizeGivenName(input.givenName);
    const fallbackPolicy = input.fallbackPolicyVersion?.trim() || "1.1.0";
    if (!policyVersionPattern.test(fallbackPolicy) || fallbackPolicy.length > 50) {
      throw new NewsletterError("VALIDATION", "Invalid fallback policy version.");
    }
    if (input.authenticatedCustomerId) {
      assertUuid(input.authenticatedCustomerId, "authenticatedCustomerId");
    }
    const ipHash = validateOptionalHash(input.ipHash, "ipHash");
    const userAgentHash = validateOptionalHash(input.userAgentHash, "userAgentHash");
    const emailHash = recipientEmailHash(normalizedEmail);
    const anonSubjectHash = newsletterAnonymousHash(normalizedEmail);
    const emailHashHex = Buffer.from(emailHash).toString("hex");
    const consentSource = `newsletter:${input.source}`;

    return inInventoryTransaction(this.db, async (tx) => {
      // Lock order (ADR-048): store-settings-default -> growth-customer / newsletter-email -> crm-contact -> Contact FOR UPDATE
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('store-settings-default'))`;
      const settings = await tx.storeSettings.findUnique({
        where: { key: "default" },
        select: { privacyPolicyVersion: true },
      });
      const policyVersion = settings?.privacyPolicyVersion?.trim() || fallbackPolicy;

      // Only bind to a Customer account when authenticatedCustomerId matches that ACTIVE customer and email.
      const authenticatedCustomer = input.authenticatedCustomerId
        ? await tx.customer.findFirst({
            where: {
              id: input.authenticatedCustomerId,
              status: "ACTIVE",
              deletedAt: null,
              email: { equals: normalizedEmail, mode: "insensitive" },
            },
            select: { id: true, givenName: true, familyName: true },
          })
        : null;

      // Check if an unauthenticated request targets an existing registered ACTIVE customer account.
      const existingRegisteredCustomer = authenticatedCustomer
        ? null
        : await tx.customer.findFirst({
            where: {
              status: "ACTIVE",
              deletedAt: null,
              email: { equals: normalizedEmail, mode: "insensitive" },
            },
            select: { id: true },
          });

      const locks = [`newsletter-email:${emailHashHex}`];
      const lockCustomerId = authenticatedCustomer?.id ?? existingRegisteredCustomer?.id ?? null;
      if (lockCustomerId) {
        locks.push(`growth-customer:${lockCustomerId}`);
      }
      await acquireOperationLocks(tx, locks);

      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
      const now = nowRows[0]!.now;

      let contact = await this.resolveActiveContactByEmail(tx, normalizedEmail, emailHash);
      if (!contact && authenticatedCustomer) {
        contact = await tx.contact.findFirst({
          where: { customerId: authenticatedCustomer.id, status: "ACTIVE", deletedAt: null },
          orderBy: [{ createdAt: "asc" }],
        });
      }

      if (contact) {
        await acquireOperationLocks(tx, [`crm-contact:${contact.id}`]);
        const lockedRows = await tx.$queryRaw<
          Array<{ id: string; status: string; deletedAt: Date | null }>
        >`
          SELECT "id", "status", "deletedAt" FROM "Contact" WHERE "id" = ${contact.id}::uuid FOR UPDATE
        `;
        const locked = lockedRows[0];
        if (!locked || locked.status !== "ACTIVE" || locked.deletedAt !== null) {
          throw retryableLockDivergenceError("Newsletter contact state changed concurrently.");
        }
        contact = await tx.contact.findUnique({ where: { id: contact.id } });
        if (!contact || contact.status !== "ACTIVE" || contact.deletedAt !== null) {
          throw retryableLockDivergenceError("Newsletter contact state changed concurrently.");
        }
      }

      // Respect durable RFC 8058 suppression BEFORE mutating Contact, ContactIdentity, or Consent (ADR-033).
      const suppression = await tx.emailSuppression.findUnique({
        where: {
          recipientHash_topic: {
            recipientHash: emailHash,
            topic: NEWSLETTER_TOPIC,
          },
        },
        select: { id: true },
      });
      if (suppression) {
        return {
          contactId:
            contact?.id ?? authenticatedCustomer?.id ?? existingRegisteredCustomer?.id ?? "",
          status: "SUPPRESSED",
          policyVersion,
          unsubscribeToken: contact ? this.createUnsubscribeToken(contact.id, normalizedEmail) : "",
        };
      }

      // Prevent unauthenticated MARKETING_EMAIL consent forgery or retention extension on registered Customer accounts.
      if (!authenticatedCustomer && existingRegisteredCustomer) {
        const activeCustomerGrant = await tx.consent.findFirst({
          where: {
            customerId: existingRegisteredCustomer.id,
            purpose: "MARKETING_EMAIL",
            status: "GRANTED",
            revokedBy: null,
          },
          select: { id: true },
        });
        return {
          contactId: contact?.id ?? existingRegisteredCustomer.id,
          status: activeCustomerGrant ? "ALREADY_SUBSCRIBED" : "SUPPRESSED",
          policyVersion,
          unsubscribeToken: contact ? this.createUnsubscribeToken(contact.id, normalizedEmail) : "",
        };
      }

      if (!contact) {
        contact = await tx.contact.create({
          data: {
            customerId: authenticatedCustomer?.id ?? null,
            givenName: givenName ?? authenticatedCustomer?.givenName ?? null,
            familyName: authenticatedCustomer?.familyName ?? null,
            email: normalizedEmail,
            status: "ACTIVE",
            verificationLevel: "UNVERIFIED",
            source: "newsletter",
            retentionReviewAt: addMonthsUtc(now, DEFAULT_RETENTION_MONTHS),
            lastActivityAt: now,
          },
        });
      } else {
        const updateData: Prisma.ContactUpdateInput = {
          lastActivityAt: now,
          retentionReviewAt: addMonthsUtc(now, DEFAULT_RETENTION_MONTHS),
          version: { increment: 1 },
        };
        if (!contact.email) {
          updateData.email = normalizedEmail;
        }
        if (!contact.givenName && givenName) {
          updateData.givenName = givenName;
        }
        if (!contact.customerId && authenticatedCustomer) {
          updateData.customer = { connect: { id: authenticatedCustomer.id } };
        }
        contact = await tx.contact.update({
          where: { id: contact.id },
          data: updateData,
        });
      }

      const existingIdentity = await tx.contactIdentity.findUnique({
        where: {
          contactId_kind_normalizedValue: {
            contactId: contact.id,
            kind: "EMAIL",
            normalizedValue: normalizedEmail,
          },
        },
      });
      if (!existingIdentity) {
        await tx.contactIdentity.create({
          data: {
            contactId: contact.id,
            kind: "EMAIL",
            normalizedValue: normalizedEmail,
            valueHash: emailHash,
          },
        });
      } else if (
        existingIdentity.retiredAt &&
        contact.email &&
        normalizeContactIdentity("EMAIL", contact.email) === normalizedEmail
      ) {
        await tx.contactIdentity.update({
          where: { id: existingIdentity.id },
          data: { retiredAt: null },
        });
      }

      const unsubscribeToken = this.createUnsubscribeToken(contact.id, normalizedEmail);

      const subjectWhere: Prisma.ConsentWhereInput = authenticatedCustomer
        ? { customerId: authenticatedCustomer.id }
        : { anonymousSubjectHash: anonSubjectHash };

      const activeGrants = await tx.consent.findMany({
        where: {
          ...subjectWhere,
          purpose: "MARKETING_EMAIL",
          status: "GRANTED",
          revokedBy: null,
        },
        orderBy: [{ occurredAt: "desc" }],
        select: { id: true, policyVersion: true },
      });

      const latestGrant = activeGrants[0] ?? null;
      if (latestGrant && latestGrant.policyVersion === policyVersion) {
        return {
          contactId: contact.id,
          status: "ALREADY_SUBSCRIBED",
          policyVersion,
          unsubscribeToken,
        };
      }

      const subjectDescriptor = authenticatedCustomer
        ? `customer:${authenticatedCustomer.id}`
        : `newsletter:${Buffer.from(anonSubjectHash).toString("hex")}`;

      // Supersede stale-version active grants before appending the new policy-version grant.
      for (const staleGrant of activeGrants) {
        await tx.consent.create({
          data: {
            customerId: authenticatedCustomer?.id ?? null,
            anonymousSubjectHash: authenticatedCustomer ? null : anonSubjectHash,
            purpose: "MARKETING_EMAIL",
            status: "REVOKED",
            source: consentSource,
            policyVersion,
            revokesId: staleGrant.id,
            proofHash: buildConsentProof({
              subject: subjectDescriptor,
              status: "REVOKED",
              policyVersion,
              source: consentSource,
              revokesId: staleGrant.id,
            }),
            ipHash,
            userAgentHash,
          },
        });
      }

      await tx.consent.create({
        data: {
          customerId: authenticatedCustomer?.id ?? null,
          anonymousSubjectHash: authenticatedCustomer ? null : anonSubjectHash,
          purpose: "MARKETING_EMAIL",
          status: "GRANTED",
          source: consentSource,
          policyVersion,
          proofHash: buildConsentProof({
            subject: subjectDescriptor,
            status: "GRANTED",
            policyVersion,
            source: consentSource,
          }),
          ipHash,
          userAgentHash,
        },
      });

      return {
        contactId: contact.id,
        status: "SUBSCRIBED",
        policyVersion,
        unsubscribeToken,
      };
    });
  }

  async inspectUnsubscribeToken(token: string): Promise<{ contactId: string; topic: string }> {
    const { contactId, signature } = this.parseToken(token);
    const resolved = await this.resolveTokenContactAndEmail(this.db, contactId, signature);
    return { contactId: resolved.targetContactId, topic: NEWSLETTER_TOPIC };
  }

  async unsubscribeByToken(
    token: string,
    context?: {
      readonly ipHash?: Uint8Array<ArrayBuffer> | null;
      readonly userAgentHash?: Uint8Array<ArrayBuffer> | null;
    },
  ): Promise<{ contactId: string; topic: string; replayed: boolean }> {
    const { contactId, signature } = this.parseToken(token);
    const ipHash = validateOptionalHash(context?.ipHash, "ipHash");
    const userAgentHash = validateOptionalHash(context?.userAgentHash, "userAgentHash");

    return inInventoryTransaction(this.db, async (tx) => {
      // Lock order (ADR-048): store-settings-default -> customer-segment -> growth-customer / newsletter-email -> crm-contact -> Contact FOR UPDATE
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('store-settings-default'))`;
      const settings = await tx.storeSettings.findUnique({
        where: { key: "default" },
        select: { privacyPolicyVersion: true },
      });
      const policyVersion = settings?.privacyPolicyVersion?.trim() || "1.1.0";

      const peeked = await this.resolveTokenContactAndEmail(tx, contactId, signature);
      const peekSegments = peeked.customerId
        ? await peekEnteredSegmentIdsForCustomer(tx, peeked.customerId)
        : [];
      if (peekSegments.length > 0) {
        await acquireOperationLocks(
          tx,
          peekSegments.map((id) => `customer-segment:${id}`),
        );
      }

      const emailHash = recipientEmailHash(peeked.normalizedEmail);
      const anonSubjectHash = newsletterAnonymousHash(peeked.normalizedEmail);
      const emailHashHex = Buffer.from(emailHash).toString("hex");
      const locks = [`newsletter-email:${emailHashHex}`];
      if (peeked.customerId) {
        locks.push(`growth-customer:${peeked.customerId}`);
      }
      await acquireOperationLocks(tx, locks);
      await acquireOperationLocks(tx, [`crm-contact:${peeked.targetContactId}`]);
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Contact" WHERE "id" = ${peeked.targetContactId}::uuid FOR UPDATE
      `;

      // Re-verify lineage, customerId, email, and entered segments under lock.
      const verified = await this.resolveTokenContactAndEmail(tx, contactId, signature);
      if (
        verified.targetContactId !== peeked.targetContactId ||
        verified.customerId !== peeked.customerId ||
        verified.normalizedEmail !== peeked.normalizedEmail
      ) {
        throw retryableLockDivergenceError("Newsletter contact lineage changed concurrently.");
      }
      if (verified.customerId) {
        const verifiedSegments = await peekEnteredSegmentIdsForCustomer(tx, verified.customerId);
        if (hasNewIds(peekSegments, verifiedSegments)) {
          throw retryableLockDivergenceError("Customer segment membership changed concurrently.");
        }
      }

      const replayed = await this.revokeAndSuppressInTransaction(tx, {
        policyVersion,
        emailHash,
        anonSubjectHash,
        customerId: verified.customerId,
        reason: "UNSUBSCRIBE",
        source: "newsletter:one_click_unsubscribe",
        ipHash,
        userAgentHash,
      });

      return { contactId: verified.targetContactId, topic: NEWSLETTER_TOPIC, replayed };
    });
  }

  private async revokeAndSuppressInTransaction(
    tx: Prisma.TransactionClient,
    params: {
      readonly policyVersion: string;
      readonly emailHash: Uint8Array<ArrayBuffer>;
      readonly anonSubjectHash: Uint8Array<ArrayBuffer>;
      readonly customerId: string | null;
      readonly reason: "UNSUBSCRIBE" | "MANUAL";
      readonly source: string;
      readonly ipHash: Uint8Array<ArrayBuffer> | null;
      readonly userAgentHash: Uint8Array<ArrayBuffer> | null;
    },
  ): Promise<boolean> {
    const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
    const now = nowRows[0]!.now;

    const activeGrants = await tx.consent.findMany({
      where: {
        purpose: "MARKETING_EMAIL",
        status: "GRANTED",
        revokedBy: null,
        OR: [
          { anonymousSubjectHash: params.anonSubjectHash },
          ...(params.customerId ? [{ customerId: params.customerId }] : []),
        ],
      },
      orderBy: [{ occurredAt: "asc" }],
      select: { id: true, customerId: true, anonymousSubjectHash: true },
    });

    let revokedCustomerGrant = false;
    for (const grant of activeGrants) {
      if (grant.customerId) revokedCustomerGrant = true;
      const subjectDescriptor = grant.customerId
        ? `customer:${grant.customerId}`
        : `newsletter:${Buffer.from(params.anonSubjectHash).toString("hex")}`;
      await tx.consent.create({
        data: {
          customerId: grant.customerId,
          anonymousSubjectHash: grant.customerId ? null : params.anonSubjectHash,
          purpose: "MARKETING_EMAIL",
          status: "REVOKED",
          source: params.source,
          policyVersion: params.policyVersion,
          revokesId: grant.id,
          proofHash: buildConsentProof({
            subject: subjectDescriptor,
            status: "REVOKED",
            policyVersion: params.policyVersion,
            source: params.source,
            revokesId: grant.id,
          }),
          ipHash: params.ipHash,
          userAgentHash: params.userAgentHash,
        },
      });
    }

    // ADR-039 / ADR-040: revoking customer MARKETING_EMAIL cancels Lifecycle enrollments and queued recovery emails.
    if (params.customerId && revokedCustomerGrant) {
      await tx.emailEvent.updateMany({
        where: {
          customerId: params.customerId,
          templateKey: "cart.recovery",
          status: { in: ["QUEUED", "SENDING"] },
        },
        data: { status: "SUPPRESSED", statusRank: 70, finalAt: now, nextAttemptAt: null },
      });
      await tx.$executeRaw`
        UPDATE "AbandonedCart" SET
          "lastReminderActivityAt" = "lastActivityAt",
          "lastReminderOutcome" = 'NO_CONSENT'
        WHERE "customerId" = ${params.customerId}::uuid AND "status" = 'DETECTED'
      `;
      await revokeCustomerLifecycleConsentInTransaction(tx, params.customerId, now);
    }

    const inserted = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "EmailSuppression" ("recipientHash", "topic", "reason")
      VALUES (${params.emailHash}, ${NEWSLETTER_TOPIC}, ${params.reason}::"EmailSuppressionReason")
      ON CONFLICT ("recipientHash", "topic") DO NOTHING
      RETURNING "id"
    `;

    return inserted.length === 0 && activeGrants.length === 0;
  }

  async listSubscribersPage(
    actorAdminUserId: string,
    options: {
      readonly q?: string;
      readonly status?: "ALL" | "SUBSCRIBED" | "UNSUBSCRIBED";
      readonly page?: number;
      readonly pageSize?: number;
    } = {},
  ): Promise<NewsletterSubscribersPage> {
    assertUuid(actorAdminUserId, "actorAdminUserId");
    const statusFilter = options.status ?? "ALL";
    if (!["ALL", "SUBSCRIBED", "UNSUBSCRIBED"].includes(statusFilter)) {
      throw new NewsletterError("VALIDATION", "Invalid subscriber status filter.");
    }
    const requestedPage = options.page ?? 1;
    const pageSize = options.pageSize ?? 20;
    if (
      !Number.isInteger(requestedPage) ||
      requestedPage < 1 ||
      requestedPage > 10_000 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100
    ) {
      throw new NewsletterError("VALIDATION", "Invalid pagination parameters.");
    }
    const q = (options.q ?? "")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim()
      .toLowerCase()
      .slice(0, 120);
    const likePattern = q ? `%${q.replace(/[\\%_]/g, (match) => `\\${match}`)}%` : null;

    try {
      return await inInventoryTransaction(this.db, async (tx) => {
        await assertAdminActorInTransaction(tx, actorAdminUserId, "crm:read" as AdminPermission);

        // Real PG17 SQL evaluation, stats aggregation, count, and LIMIT/OFFSET pagination (ADR-054).
        const statsRows = await tx.$queryRaw<SqlSubscriberStatsRow[]>`
          WITH candidates AS (
            SELECT
              c."id" AS "contactId",
              c."customerId",
              pg_catalog.sha256(convert_to(lower(trim(c."email")), 'UTF8')) AS "emailHash",
              pg_catalog.sha256(convert_to('newsletter-email:' || lower(trim(c."email")), 'UTF8')) AS "anonHash"
            FROM "Contact" c
            WHERE c."status" = 'ACTIVE'
              AND c."deletedAt" IS NULL
              AND c."email" IS NOT NULL
              AND (
                ${likePattern}::text IS NULL
                OR lower(COALESCE(c."givenName", '')) LIKE ${likePattern} ESCAPE '\\'
                OR lower(COALESCE(c."familyName", '')) LIKE ${likePattern} ESCAPE '\\'
                OR lower(c."source") LIKE ${likePattern} ESCAPE '\\'
                OR lower(c."email") LIKE ${likePattern} ESCAPE '\\'
              )
              AND (
                c."source" LIKE 'newsletter%'
                OR EXISTS (
                  SELECT 1 FROM "Consent" cs
                  WHERE cs."purpose" = 'MARKETING_EMAIL'
                    AND (
                      (c."customerId" IS NOT NULL AND cs."customerId" = c."customerId")
                      OR cs."anonymousSubjectHash" = pg_catalog.sha256(convert_to('newsletter-email:' || lower(trim(c."email")), 'UTF8'))
                    )
                )
              )
          ),
          evaluated AS (
            SELECT
              cand."contactId",
              (
                EXISTS (
                  SELECT 1 FROM "Consent" g
                  WHERE g."purpose" = 'MARKETING_EMAIL'
                    AND g."status" = 'GRANTED'
                    AND NOT EXISTS (SELECT 1 FROM "Consent" r WHERE r."revokesId" = g."id")
                    AND (
                      (cand."customerId" IS NOT NULL AND g."customerId" = cand."customerId")
                      OR g."anonymousSubjectHash" = cand."anonHash"
                    )
                )
                AND NOT EXISTS (
                  SELECT 1 FROM "EmailSuppression" s
                  WHERE s."topic" = ${NEWSLETTER_TOPIC}
                    AND s."recipientHash" = cand."emailHash"
                )
              ) AS "isSubscribed"
            FROM candidates cand
          )
          SELECT
            COUNT(*)::bigint AS "total",
            COUNT(*) FILTER (WHERE "isSubscribed")::bigint AS "subscribed",
            COUNT(*) FILTER (WHERE NOT "isSubscribed")::bigint AS "unsubscribed"
          FROM evaluated
        `;

        const statsRow = statsRows[0];
        const stats = {
          total: Number(statsRow?.total ?? 0n),
          subscribed: Number(statsRow?.subscribed ?? 0n),
          unsubscribed: Number(statsRow?.unsubscribed ?? 0n),
        };

        const total =
          statusFilter === "ALL"
            ? stats.total
            : statusFilter === "SUBSCRIBED"
              ? stats.subscribed
              : stats.unsubscribed;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const page = Math.min(requestedPage, totalPages);
        const offset = (page - 1) * pageSize;

        if (total === 0) {
          return { items: [], total: 0, page: 1, pageSize, totalPages: 1, stats };
        }

        const rows = await tx.$queryRaw<SqlSubscriberRow[]>`
          WITH candidates AS (
            SELECT
              c."id" AS "contactId",
              c."email",
              c."givenName",
              c."familyName",
              c."source" AS "contactSource",
              c."customerId",
              c."createdAt",
              pg_catalog.sha256(convert_to(lower(trim(c."email")), 'UTF8')) AS "emailHash",
              pg_catalog.sha256(convert_to('newsletter-email:' || lower(trim(c."email")), 'UTF8')) AS "anonHash"
            FROM "Contact" c
            WHERE c."status" = 'ACTIVE'
              AND c."deletedAt" IS NULL
              AND c."email" IS NOT NULL
              AND (
                ${likePattern}::text IS NULL
                OR lower(COALESCE(c."givenName", '')) LIKE ${likePattern} ESCAPE '\\'
                OR lower(COALESCE(c."familyName", '')) LIKE ${likePattern} ESCAPE '\\'
                OR lower(c."source") LIKE ${likePattern} ESCAPE '\\'
                OR lower(c."email") LIKE ${likePattern} ESCAPE '\\'
              )
              AND (
                c."source" LIKE 'newsletter%'
                OR EXISTS (
                  SELECT 1 FROM "Consent" cs
                  WHERE cs."purpose" = 'MARKETING_EMAIL'
                    AND (
                      (c."customerId" IS NOT NULL AND cs."customerId" = c."customerId")
                      OR cs."anonymousSubjectHash" = pg_catalog.sha256(convert_to('newsletter-email:' || lower(trim(c."email")), 'UTF8'))
                    )
                )
              )
          ),
          evaluated AS (
            SELECT
              cand."contactId",
              cand."email",
              cand."givenName",
              cand."familyName",
              cand."contactSource",
              cand."customerId",
              cand."createdAt",
              (active_grant."id" IS NOT NULL AND supp."createdAt" IS NULL) AS "isSubscribed",
              COALESCE(latest_consent."source", cand."contactSource") AS "effectiveSource",
              COALESCE(active_grant."policyVersion", latest_consent."policyVersion") AS "effectivePolicyVersion",
              COALESCE(active_grant."occurredAt", latest_consent."occurredAt") AS "consentedAt",
              COALESCE(supp."createdAt", latest_revocation."occurredAt") AS "unsubscribedAt"
            FROM candidates cand
            LEFT JOIN LATERAL (
              SELECT g."id", g."policyVersion", g."occurredAt"
              FROM "Consent" g
              WHERE g."purpose" = 'MARKETING_EMAIL'
                AND g."status" = 'GRANTED'
                AND NOT EXISTS (SELECT 1 FROM "Consent" r WHERE r."revokesId" = g."id")
                AND (
                  (cand."customerId" IS NOT NULL AND g."customerId" = cand."customerId")
                  OR g."anonymousSubjectHash" = cand."anonHash"
                )
              ORDER BY g."occurredAt" DESC, g."id" DESC
              LIMIT 1
            ) active_grant ON true
            LEFT JOIN LATERAL (
              SELECT cs."source", cs."policyVersion", cs."occurredAt"
              FROM "Consent" cs
              WHERE cs."purpose" = 'MARKETING_EMAIL'
                AND (
                  (cand."customerId" IS NOT NULL AND cs."customerId" = cand."customerId")
                  OR cs."anonymousSubjectHash" = cand."anonHash"
                )
              ORDER BY cs."occurredAt" DESC, cs."id" DESC
              LIMIT 1
            ) latest_consent ON true
            LEFT JOIN LATERAL (
              SELECT rv."occurredAt"
              FROM "Consent" rv
              WHERE rv."purpose" = 'MARKETING_EMAIL'
                AND rv."status" = 'REVOKED'
                AND (
                  (cand."customerId" IS NOT NULL AND rv."customerId" = cand."customerId")
                  OR rv."anonymousSubjectHash" = cand."anonHash"
                )
              ORDER BY rv."occurredAt" DESC, rv."id" DESC
              LIMIT 1
            ) latest_revocation ON true
            LEFT JOIN "EmailSuppression" supp
              ON supp."topic" = ${NEWSLETTER_TOPIC}
              AND supp."recipientHash" = cand."emailHash"
          )
          SELECT
            "contactId",
            "email",
            "givenName",
            "familyName",
            "contactSource",
            "customerId",
            "createdAt",
            "isSubscribed",
            "effectiveSource",
            "effectivePolicyVersion",
            "consentedAt",
            "unsubscribedAt"
          FROM evaluated
          WHERE (
            ${statusFilter} = 'ALL'
            OR (${statusFilter} = 'SUBSCRIBED' AND "isSubscribed")
            OR (${statusFilter} = 'UNSUBSCRIBED' AND NOT "isSubscribed")
          )
          ORDER BY "createdAt" DESC, "contactId" DESC
          LIMIT ${pageSize} OFFSET ${offset}
        `;

        const items: NewsletterSubscriberItem[] = rows.map((row) => {
          const normalized = normalizeContactIdentity("EMAIL", row.email);
          const fullName = [row.givenName, row.familyName].filter(Boolean).join(" ").trim();
          return {
            contactId: row.contactId,
            maskedEmail: maskEmail(normalized),
            maskedName: fullName ? maskName(fullName) : null,
            status: row.isSubscribed ? "SUBSCRIBED" : "UNSUBSCRIBED",
            source: row.effectiveSource,
            policyVersion: row.effectivePolicyVersion,
            linkedCustomer: row.customerId !== null,
            consentedAt: row.consentedAt ? row.consentedAt.toISOString() : null,
            unsubscribedAt: row.isSubscribed
              ? null
              : row.unsubscribedAt
                ? row.unsubscribedAt.toISOString()
                : null,
            createdAt: row.createdAt.toISOString(),
          };
        });

        return {
          items,
          total,
          page,
          pageSize,
          totalPages,
          stats,
        };
      });
    } catch (error) {
      if (error instanceof AdminActorAuthorizationError) {
        throw new NewsletterError("FORBIDDEN", "Admin actor is not authorized for this action.");
      }
      throw error;
    }
  }

  async unsubscribeByAdmin(input: {
    readonly contactId: string;
    readonly audit: NewsletterAdminAudit;
  }): Promise<{ contactId: string; replayed: boolean }> {
    assertUuid(input.contactId, "contactId");
    assertUuid(input.audit.actorAdminUserId, "actorAdminUserId");
    if (input.audit.requestId !== undefined) {
      assertUuid(input.audit.requestId, "requestId");
    }
    const ipHash = validateOptionalHash(input.audit.ipHash, "ipHash");
    if (!ipHash) {
      throw new NewsletterError("VALIDATION", "ipHash must be a 32-byte digest.");
    }
    const userAgentHash = validateOptionalHash(input.audit.userAgentHash, "userAgentHash");

    try {
      return await inInventoryTransaction(this.db, async (tx) => {
        const actor = await assertAdminActorInTransaction(
          tx,
          input.audit.actorAdminUserId,
          "crm:write" as AdminPermission,
        );
        // Lock order (ADR-048): AdminUser FOR SHARE -> store-settings-default -> customer-segment -> growth-customer / newsletter-email -> crm-contact -> Contact FOR UPDATE
        await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('store-settings-default'))`;
        const settings = await tx.storeSettings.findUnique({
          where: { key: "default" },
          select: { privacyPolicyVersion: true },
        });
        const policyVersion = settings?.privacyPolicyVersion?.trim() || "1.1.0";

        const peeked = await tx.contact.findFirst({
          where: { id: input.contactId, status: "ACTIVE", deletedAt: null, email: { not: null } },
          select: { id: true, email: true, customerId: true },
        });
        if (!peeked?.email) {
          throw new NewsletterError("NOT_FOUND", "Newsletter contact not found.");
        }
        const normalizedEmail = normalizeContactIdentity("EMAIL", peeked.email);
        const peekSegments = peeked.customerId
          ? await peekEnteredSegmentIdsForCustomer(tx, peeked.customerId)
          : [];
        if (peekSegments.length > 0) {
          await acquireOperationLocks(
            tx,
            peekSegments.map((id) => `customer-segment:${id}`),
          );
        }

        const emailHash = recipientEmailHash(normalizedEmail);
        const anonSubjectHash = newsletterAnonymousHash(normalizedEmail);
        const emailHashHex = Buffer.from(emailHash).toString("hex");
        const locks = [`newsletter-email:${emailHashHex}`];
        if (peeked.customerId) {
          locks.push(`growth-customer:${peeked.customerId}`);
        }
        await acquireOperationLocks(tx, locks);
        await acquireOperationLocks(tx, [`crm-contact:${peeked.id}`]);
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Contact" WHERE "id" = ${peeked.id}::uuid FOR UPDATE
        `;

        const verified = await tx.contact.findFirst({
          where: { id: input.contactId, status: "ACTIVE", deletedAt: null, email: { not: null } },
          select: { id: true, email: true, customerId: true },
        });
        if (!verified?.email) {
          throw new NewsletterError("NOT_FOUND", "Newsletter contact not found.");
        }
        const verifiedEmail = normalizeContactIdentity("EMAIL", verified.email);
        if (verifiedEmail !== normalizedEmail || verified.customerId !== peeked.customerId) {
          throw retryableLockDivergenceError("Newsletter contact changed concurrently.");
        }
        if (verified.customerId) {
          const verifiedSegments = await peekEnteredSegmentIdsForCustomer(tx, verified.customerId);
          if (hasNewIds(peekSegments, verifiedSegments)) {
            throw retryableLockDivergenceError("Customer segment membership changed concurrently.");
          }
        }

        const replayed = await this.revokeAndSuppressInTransaction(tx, {
          policyVersion,
          emailHash,
          anonSubjectHash,
          customerId: verified.customerId,
          reason: "MANUAL",
          source: "newsletter:admin_unsubscribe",
          ipHash,
          userAgentHash,
        });

        const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
          customerId: verified.customerId,
          email: verifiedEmail,
        });

        await recordAdminAction(
          tx,
          {
            actorAdminUserId: input.audit.actorAdminUserId,
            ...(input.audit.requestId ? { requestId: input.audit.requestId } : {}),
            ipHash,
            userAgentHash,
          },
          "NEWSLETTER_SUBSCRIBER_UNSUBSCRIBED",
          "Contact",
          verified.id,
          {
            topic: NEWSLETTER_TOPIC,
            replayed,
          },
          { selfDealing },
        );

        return { contactId: verified.id, replayed };
      });
    } catch (error) {
      if (error instanceof AdminActorAuthorizationError) {
        throw new NewsletterError("FORBIDDEN", "Admin actor is not authorized for this action.");
      }
      throw error;
    }
  }
}
