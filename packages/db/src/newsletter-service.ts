import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import {
  maskEmail,
  maskName,
  normalizeContactIdentity,
  type AdminPermission,
} from "@mundonettech/core";

import type { Prisma, PrismaClient } from "./generated/client.js";
import { acquireOperationLocks, assertUuid, inInventoryTransaction } from "./inventory-shared.js";
import {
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
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sha256Bytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(createHash("sha256").update(value, "utf8").digest());
}

function newsletterAnonymousHash(normalizedEmail: string): Uint8Array<ArrayBuffer> {
  return sha256Bytes(`newsletter-email:${normalizedEmail}`);
}

function recipientEmailHash(normalizedEmail: string): Uint8Array<ArrayBuffer> {
  return sha256Bytes(normalizedEmail);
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
  return sha256Bytes(JSON.stringify(payload));
}

function addMonthsUtc(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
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
    if (!uuidPattern.test(contactId) || !/^[A-Za-z0-9_-]{40,64}$/.test(signature)) {
      throw new NewsletterError("VALIDATION", "Newsletter unsubscribe token is malformed.");
    }
    return { contactId, signature };
  }

  private verifyTokenSignature(contactId: string, normalizedEmail: string, signature: string) {
    const expected = createHmac("sha256", this.options.hmacSecret)
      .update(`newsletter-unsubscribe:${contactId}:${normalizedEmail}`, "utf8")
      .digest("base64url");
    const a = Buffer.from(signature, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new NewsletterError("VALIDATION", "Newsletter unsubscribe token is invalid.");
    }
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
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('store-settings-default'))`;
      const settings = await tx.storeSettings.findUnique({
        where: { key: "default" },
        select: { privacyPolicyVersion: true },
      });
      const policyVersion = settings?.privacyPolicyVersion?.trim() || fallbackPolicy;

      const customer = await tx.customer.findFirst({
        where: {
          status: { in: ["ACTIVE", "GUEST"] },
          deletedAt: null,
          ...(input.authenticatedCustomerId
            ? {
                OR: [
                  {
                    id: input.authenticatedCustomerId,
                    email: { equals: normalizedEmail, mode: "insensitive" },
                  },
                  { email: { equals: normalizedEmail, mode: "insensitive" } },
                ],
              }
            : { email: { equals: normalizedEmail, mode: "insensitive" } }),
        },
        select: { id: true, givenName: true, familyName: true },
        orderBy: [{ status: "asc" }, { createdAt: "asc" }],
      });

      const locks = [`newsletter-email:${emailHashHex}`];
      if (customer) {
        locks.push(`growth-customer:${customer.id}`);
      }
      await acquireOperationLocks(tx, locks);

      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
      const now = nowRows[0]!.now;

      let contact = await this.resolveActiveContactByEmail(tx, normalizedEmail, emailHash);
      if (!contact && customer) {
        contact = await tx.contact.findFirst({
          where: { customerId: customer.id, status: "ACTIVE", deletedAt: null },
          orderBy: [{ createdAt: "asc" }],
        });
      }

      if (!contact) {
        contact = await tx.contact.create({
          data: {
            customerId: customer?.id ?? null,
            givenName: givenName ?? customer?.givenName ?? null,
            familyName: customer?.familyName ?? null,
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
        };
        if (!contact.email) {
          updateData.email = normalizedEmail;
        }
        if (!contact.givenName && givenName) {
          updateData.givenName = givenName;
        }
        if (!contact.customerId && customer) {
          updateData.customer = { connect: { id: customer.id } };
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
      } else if (existingIdentity.retiredAt) {
        await tx.contactIdentity.update({
          where: { id: existingIdentity.id },
          data: { retiredAt: null },
        });
      }

      const unsubscribeToken = this.createUnsubscribeToken(contact.id, normalizedEmail);

      // Respect durable RFC 8058 suppression (ADR-033)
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
          contactId: contact.id,
          status: "SUPPRESSED",
          policyVersion,
          unsubscribeToken,
        };
      }

      const subjectWhere: Prisma.ConsentWhereInput = customer
        ? { customerId: customer.id }
        : { anonymousSubjectHash: anonSubjectHash };

      const latestGrant = await tx.consent.findFirst({
        where: {
          ...subjectWhere,
          purpose: "MARKETING_EMAIL",
          status: "GRANTED",
          revokedBy: null,
        },
        orderBy: [{ occurredAt: "desc" }],
        select: { id: true, policyVersion: true },
      });

      if (latestGrant && latestGrant.policyVersion === policyVersion) {
        return {
          contactId: contact.id,
          status: "ALREADY_SUBSCRIBED",
          policyVersion,
          unsubscribeToken,
        };
      }

      const subjectDescriptor = customer
        ? `customer:${customer.id}`
        : `newsletter:${Buffer.from(anonSubjectHash).toString("hex")}`;

      await tx.consent.create({
        data: {
          customerId: customer?.id ?? null,
          anonymousSubjectHash: customer ? null : anonSubjectHash,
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
    const contact = await this.db.contact.findFirst({
      where: { id: contactId, status: "ACTIVE", deletedAt: null, email: { not: null } },
      select: { id: true, email: true },
    });
    if (!contact?.email) {
      throw new NewsletterError("NOT_FOUND", "Unsubscribe link is no longer available.");
    }
    const normalizedEmail = normalizeContactIdentity("EMAIL", contact.email);
    this.verifyTokenSignature(contact.id, normalizedEmail, signature);
    return { contactId: contact.id, topic: NEWSLETTER_TOPIC };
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
      const contact = await tx.contact.findFirst({
        where: { id: contactId, status: "ACTIVE", deletedAt: null, email: { not: null } },
        select: { id: true, email: true, customerId: true },
      });
      if (!contact?.email) {
        throw new NewsletterError("NOT_FOUND", "Unsubscribe link is no longer available.");
      }
      const normalizedEmail = normalizeContactIdentity("EMAIL", contact.email);
      this.verifyTokenSignature(contact.id, normalizedEmail, signature);

      const emailHash = recipientEmailHash(normalizedEmail);
      const anonSubjectHash = newsletterAnonymousHash(normalizedEmail);
      const emailHashHex = Buffer.from(emailHash).toString("hex");
      const locks = [`newsletter-email:${emailHashHex}`];
      if (contact.customerId) {
        locks.push(`growth-customer:${contact.customerId}`);
      }
      await acquireOperationLocks(tx, locks);

      const replayed = await this.revokeAndSuppressInTransaction(tx, {
        normalizedEmail,
        emailHash,
        anonSubjectHash,
        customerId: contact.customerId,
        reason: "UNSUBSCRIBE",
        source: "newsletter:one_click_unsubscribe",
        ipHash,
        userAgentHash,
      });

      return { contactId: contact.id, topic: NEWSLETTER_TOPIC, replayed };
    });
  }

  private async revokeAndSuppressInTransaction(
    tx: Prisma.TransactionClient,
    params: {
      readonly normalizedEmail: string;
      readonly emailHash: Uint8Array<ArrayBuffer>;
      readonly anonSubjectHash: Uint8Array<ArrayBuffer>;
      readonly customerId: string | null;
      readonly reason: "UNSUBSCRIBE" | "MANUAL";
      readonly source: string;
      readonly ipHash: Uint8Array<ArrayBuffer> | null;
      readonly userAgentHash: Uint8Array<ArrayBuffer> | null;
    },
  ): Promise<boolean> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('store-settings-default'))`;
    const settings = await tx.storeSettings.findUnique({
      where: { key: "default" },
      select: { privacyPolicyVersion: true },
    });
    const policyVersion = settings?.privacyPolicyVersion?.trim() || "1.1.0";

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

    for (const grant of activeGrants) {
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
          policyVersion,
          revokesId: grant.id,
          proofHash: buildConsentProof({
            subject: subjectDescriptor,
            status: "REVOKED",
            policyVersion,
            source: params.source,
            revokesId: grant.id,
          }),
          ipHash: params.ipHash,
          userAgentHash: params.userAgentHash,
        },
      });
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

    return inInventoryTransaction(this.db, async (tx) => {
      await assertAdminActorInTransaction(tx, actorAdminUserId, "crm:read" as AdminPermission);

      const contacts = await tx.contact.findMany({
        where: {
          status: "ACTIVE",
          deletedAt: null,
          email: { not: null },
          OR: [
            { source: { startsWith: "newsletter" } },
            {
              customer: {
                consents: {
                  some: { purpose: "MARKETING_EMAIL" },
                },
              },
            },
          ],
          ...(q
            ? {
                AND: [
                  {
                    OR: [
                      { givenName: { contains: q, mode: "insensitive" } },
                      { familyName: { contains: q, mode: "insensitive" } },
                      { source: { contains: q, mode: "insensitive" } },
                      { email: { contains: q, mode: "insensitive" } },
                    ],
                  },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          email: true,
          givenName: true,
          familyName: true,
          source: true,
          customerId: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1000,
      });

      const normalizedByContact = new Map<
        string,
        {
          readonly email: string;
          readonly emailHash: Uint8Array<ArrayBuffer>;
          readonly anonHash: Uint8Array<ArrayBuffer>;
        }
      >();
      const emailHashes: Uint8Array<ArrayBuffer>[] = [];
      const anonHashes: Uint8Array<ArrayBuffer>[] = [];
      const customerIds: string[] = [];

      for (const contact of contacts) {
        if (!contact.email) continue;
        const normalized = normalizeContactIdentity("EMAIL", contact.email);
        const eHash = recipientEmailHash(normalized);
        const aHash = newsletterAnonymousHash(normalized);
        normalizedByContact.set(contact.id, {
          email: normalized,
          emailHash: eHash,
          anonHash: aHash,
        });
        emailHashes.push(eHash);
        anonHashes.push(aHash);
        if (contact.customerId) customerIds.push(contact.customerId);
      }

      const [consents, suppressions] = await Promise.all([
        contacts.length === 0
          ? Promise.resolve([])
          : tx.consent.findMany({
              where: {
                purpose: "MARKETING_EMAIL",
                OR: [
                  ...(anonHashes.length > 0 ? [{ anonymousSubjectHash: { in: anonHashes } }] : []),
                  ...(customerIds.length > 0 ? [{ customerId: { in: customerIds } }] : []),
                ],
              },
              select: {
                id: true,
                customerId: true,
                anonymousSubjectHash: true,
                status: true,
                policyVersion: true,
                source: true,
                occurredAt: true,
                revokedBy: { select: { id: true, occurredAt: true } },
              },
              orderBy: [{ occurredAt: "desc" }],
            }),
        emailHashes.length === 0
          ? Promise.resolve([])
          : tx.emailSuppression.findMany({
              where: {
                topic: NEWSLETTER_TOPIC,
                recipientHash: { in: emailHashes },
              },
              select: { recipientHash: true, createdAt: true },
            }),
      ]);

      const suppressionByHex = new Map<string, Date>();
      for (const row of suppressions) {
        suppressionByHex.set(Buffer.from(row.recipientHash).toString("hex"), row.createdAt);
      }

      const evaluated: NewsletterSubscriberItem[] = [];
      for (const contact of contacts) {
        const meta = normalizedByContact.get(contact.id);
        if (!meta) continue;
        const emailHex = Buffer.from(meta.emailHash).toString("hex");
        const anonHex = Buffer.from(meta.anonHash).toString("hex");
        const relevantConsents = consents.filter(
          (entry) =>
            (contact.customerId !== null && entry.customerId === contact.customerId) ||
            (entry.anonymousSubjectHash !== null &&
              Buffer.from(entry.anonymousSubjectHash).toString("hex") === anonHex),
        );
        const activeGrant = relevantConsents.find(
          (entry) => entry.status === "GRANTED" && entry.revokedBy === null,
        );
        const latestConsent = relevantConsents[0] ?? null;
        const suppressedAt = suppressionByHex.get(emailHex) ?? null;
        const latestRevocation = relevantConsents.find((entry) => entry.status === "REVOKED");
        const isSubscribed = Boolean(activeGrant) && suppressedAt === null;
        const unsubscribedAt = suppressedAt ?? latestRevocation?.occurredAt ?? null;
        const fullName = [contact.givenName, contact.familyName].filter(Boolean).join(" ").trim();

        evaluated.push({
          contactId: contact.id,
          maskedEmail: maskEmail(meta.email),
          maskedName: fullName ? maskName(fullName) : null,
          status: isSubscribed ? "SUBSCRIBED" : "UNSUBSCRIBED",
          source: latestConsent?.source ?? contact.source,
          policyVersion: activeGrant?.policyVersion ?? latestConsent?.policyVersion ?? null,
          linkedCustomer: contact.customerId !== null,
          consentedAt: (activeGrant ?? latestConsent)?.occurredAt.toISOString() ?? null,
          unsubscribedAt: isSubscribed ? null : (unsubscribedAt?.toISOString() ?? null),
          createdAt: contact.createdAt.toISOString(),
        });
      }

      const stats = {
        total: evaluated.length,
        subscribed: evaluated.filter((item) => item.status === "SUBSCRIBED").length,
        unsubscribed: evaluated.filter((item) => item.status === "UNSUBSCRIBED").length,
      };

      const filtered =
        statusFilter === "ALL"
          ? evaluated
          : evaluated.filter((item) => item.status === statusFilter);

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requestedPage, totalPages);
      const start = (page - 1) * pageSize;

      return {
        items: filtered.slice(start, start + pageSize),
        total,
        page,
        pageSize,
        totalPages,
        stats,
      };
    });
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

    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await assertAdminActorInTransaction(
        tx,
        input.audit.actorAdminUserId,
        "crm:write" as AdminPermission,
      );
      const contact = await tx.contact.findFirst({
        where: { id: input.contactId, status: "ACTIVE", deletedAt: null, email: { not: null } },
        select: { id: true, email: true, customerId: true },
      });
      if (!contact?.email) {
        throw new NewsletterError("NOT_FOUND", "Newsletter contact not found.");
      }
      const normalizedEmail = normalizeContactIdentity("EMAIL", contact.email);
      const emailHash = recipientEmailHash(normalizedEmail);
      const anonSubjectHash = newsletterAnonymousHash(normalizedEmail);
      const emailHashHex = Buffer.from(emailHash).toString("hex");
      const locks = [`newsletter-email:${emailHashHex}`];
      if (contact.customerId) {
        locks.push(`growth-customer:${contact.customerId}`);
      }
      await acquireOperationLocks(tx, locks);

      const replayed = await this.revokeAndSuppressInTransaction(tx, {
        normalizedEmail,
        emailHash,
        anonSubjectHash,
        customerId: contact.customerId,
        reason: "MANUAL",
        source: "newsletter:admin_unsubscribe",
        ipHash,
        userAgentHash,
      });

      const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
        customerId: contact.customerId,
        email: normalizedEmail,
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
        contact.id,
        {
          topic: NEWSLETTER_TOPIC,
          replayed,
        },
        { selfDealing },
      );

      return { contactId: contact.id, replayed };
    });
  }
}
