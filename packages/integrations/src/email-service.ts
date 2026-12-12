import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

import { normalizeEmail } from "@mundonettech/core";
import {
  IdempotencyStatus,
  LifecycleService,
  acquireIdempotencyKey,
  acquireOperationLocks,
  assertAdminActorInTransaction,
  completeIdempotencyKey,
  hasUniqueViolation,
  inInventoryTransaction,
  marketingEmailConsentGranted,
  type EmailEvent,
  type EmailEventStatus,
} from "@mundonettech/db";

import { CredentialNotFoundError, CredentialRevokedError } from "./credential-vault.js";

import {
  defaultEmailTemplate,
  renderEmailTemplate,
  validateEmailTemplate,
} from "./email-templates.js";
import {
  EmailConflictError,
  EmailNotFoundError,
  EmailProviderError,
  EmailValidationError,
  type EmailAuditContext,
  type EmailCredentials,
  type EmailProvider,
  type EmailQueueInput,
  type EmailServiceOptions,
  type EmailTemplateInput,
} from "./email-types.js";
import {
  assertIntegrationKey,
  assertIntegrationUuid,
  hash32,
  integrationDigest,
  publicHttpsUrl,
} from "./integration-utils.js";
import { parseEmailCredentials, ResendEmailProvider } from "./resend.js";
import { verifySvixWebhook } from "./svix.js";

export interface EmailSendOutcome {
  readonly id: string;
  readonly status: string;
  readonly providerMessageId: string | null;
  readonly nextAttemptAt: Date | null;
  readonly deferredByPause?: boolean;
}

const finalStatuses = new Set(["BOUNCED", "COMPLAINED", "SUPPRESSED", "CANCELLED", "FAILED"]);
const sendLeaseMs = 5 * 60_000;

function templateKey(value: string): string {
  if (typeof value !== "string" || !/^[a-z][a-z0-9.-]{1,79}$/.test(value))
    throw new EmailValidationError("templateKey is invalid.");
  return value;
}

function topicKey(value: string): string {
  return templateKey(value);
}

function statusRank(status: string): number {
  const ranks: Record<string, number> = {
    QUEUED: 0,
    SENDING: 10,
    SENT: 20,
    DELIVERY_DELAYED: 25,
    DELIVERED: 30,
    BOUNCED: 50,
    COMPLAINED: 60,
    SUPPRESSED: 70,
    CANCELLED: 70,
    FAILED: 70,
  };
  const rank = ranks[status];
  if (rank === undefined) throw new EmailValidationError("Unsupported email status.");
  return rank;
}

function errorCode(error: unknown): string {
  return error instanceof EmailProviderError ? error.code : "PROVIDER_FAILURE";
}

function assertSendLease(current: EmailEvent, claimed: EmailEvent, now: Date): void {
  if (
    !current.nextAttemptAt ||
    !claimed.nextAttemptAt ||
    current.nextAttemptAt.getTime() !== claimed.nextAttemptAt.getTime() ||
    current.nextAttemptAt <= now
  ) {
    throw new EmailConflictError(
      "Email claim expired before its provider outcome could be recorded.",
      "PROVIDER_UNCERTAIN",
    );
  }
}

function matchesPayloadHash(stored: Uint8Array, incoming: Uint8Array): boolean {
  const left = Buffer.from(stored);
  const right = Buffer.from(incoming);
  return left.length === right.length && timingSafeEqual(left, right);
}

function isSvixEventUniqueConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "P2002") {
    return false;
  }
  if (!("meta" in error)) return true;
  const meta = error.meta;
  if (typeof meta !== "object" || meta === null) return true;
  const allowedConstraints = [
    "EmailWebhookEvent_credentialId_svixEventId_key",
    "credentialId_svixEventId",
    "credentialId,svixEventId",
    "credentialId, svixEventId",
  ];
  if ("target" in meta && meta.target !== undefined) {
    const rawTarget = meta.target;
    const target = Array.isArray(rawTarget) ? rawTarget : [rawTarget];
    if (target.some((entry) => typeof entry !== "string")) return false;
    const fields = target.map((entry) => String(entry).trim());
    if (fields.length === 2 && fields.includes("credentialId") && fields.includes("svixEventId")) {
      return true;
    }
    return fields.length === 1 && allowedConstraints.includes(fields[0]!);
  }
  // Prisma 7 + @prisma/adapter-pg stores unique constraint metadata inside driverAdapterError.cause.
  if (
    "driverAdapterError" in meta &&
    typeof meta.driverAdapterError === "object" &&
    meta.driverAdapterError !== null
  ) {
    const cause = (
      meta.driverAdapterError as { cause?: { constraint?: { fields?: unknown; index?: unknown } } }
    ).cause;
    const fields = cause?.constraint?.fields;
    if (Array.isArray(fields) && fields.every((entry) => typeof entry === "string")) {
      return (
        fields.length === 2 && fields.includes("credentialId") && fields.includes("svixEventId")
      );
    }
    const index = cause?.constraint?.index;
    if (typeof index === "string") {
      return allowedConstraints.includes(index.trim());
    }
  }
  return true;
}

export class EmailService {
  private readonly allowLoopback: boolean;

  constructor(
    private readonly db: import("@mundonettech/db").PrismaClient,
    private readonly options: EmailServiceOptions,
  ) {
    const environment = options.environment ?? "PRD";
    this.allowLoopback = environment === "LOCAL";
    this.options = {
      ...options,
      publicSiteUrl: publicHttpsUrl(options.publicSiteUrl, "publicSiteUrl", {
        allowLoopback: this.allowLoopback,
      }).replace(/\/$/, ""),
      environment,
    };
  }

  private async credentials(credentialId: string): Promise<EmailCredentials> {
    const plaintext = await this.options.vault.reveal(credentialId);
    try {
      return parseEmailCredentials(plaintext, this.options.environment);
    } finally {
      plaintext.fill(0);
    }
  }

  private provider(credentials: EmailCredentials): EmailProvider {
    return (
      this.options.providerFactory?.(credentials) ??
      new ResendEmailProvider(credentials, { allowLoopback: this.allowLoopback })
    );
  }

  async saveTemplate(input: EmailTemplateInput, audit: EmailAuditContext): Promise<string> {
    const key = templateKey(input.templateKey);
    if (key === "lifecycle.campaign") {
      throw new EmailValidationError(
        "Lifecycle campaign templates are sealed per journey step and do not accept overrides.",
      );
    }
    assertIntegrationKey(input.idempotencyKey, "idempotencyKey");
    assertIntegrationUuid(audit.actorAdminUserId, "actorAdminUserId");
    if (audit.requestId !== undefined) {
      assertIntegrationUuid(audit.requestId, "requestId");
    }
    if (typeof input.publish !== "boolean") {
      throw new EmailValidationError("publish must be boolean.");
    }
    const template = validateEmailTemplate({
      templateKey: key,
      subject: input.subject,
      htmlBody: input.htmlBody,
      textBody: input.textBody,
      variables: input.variables,
    });
    const allowedVariables = new Set(defaultEmailTemplate(key).variables);
    if (template.variables.some((variable) => !allowedVariables.has(variable))) {
      throw new EmailValidationError(
        "Email template variables must belong to the template contract.",
      );
    }
    const scope = "email-template-save";
    const idempotency = {
      keyHash: createHash("sha256").update(input.idempotencyKey, "utf8").digest(),
      subjectHash: integrationDigest({ actorAdminUserId: audit.actorAdminUserId }),
      requestHash: integrationDigest({ ...template, publish: input.publish }),
      expiresAt: new Date(Date.now() + 24 * 3_600_000),
    };
    return inInventoryTransaction(this.db, async (tx) => {
      await assertAdminActorInTransaction(tx, audit.actorAdminUserId, "communications:write");
      let acquired;
      try {
        acquired = await acquireIdempotencyKey(tx, { scope, ...idempotency });
      } catch (error) {
        if (hasUniqueViolation(error)) {
          throw new EmailConflictError(
            "Email template idempotency key was already used for another request.",
            "IDEMPOTENCY_CONFLICT",
          );
        }
        throw error;
      }
      if (!acquired.acquired) {
        if (
          acquired.status === IdempotencyStatus.SUCCEEDED &&
          acquired.resultType === "EmailTemplateOverride" &&
          acquired.resultId
        ) {
          const existing = await tx.emailTemplateOverride.findUnique({
            where: { id: acquired.resultId },
          });
          if (existing?.templateKey === key && existing.locale === "es-CO") return existing.id;
        }
        throw new EmailConflictError(
          "The email template request is already in progress or its replay is inconsistent.",
          "INVALID_STATE",
        );
      }
      await acquireOperationLocks(tx, [`email-template:${key}:es-CO`]);
      const latest = await tx.emailTemplateOverride.aggregate({
        where: { templateKey: key, locale: "es-CO" },
        _max: { version: true },
      });
      const version = (latest._max.version ?? 0) + 1;
      if (version > 2_147_483_647)
        throw new EmailConflictError("Email template version sequence is exhausted.");
      if (input.publish) {
        await tx.emailTemplateOverride.updateMany({
          where: { templateKey: key, locale: "es-CO", status: "PUBLISHED" },
          data: { status: "ARCHIVED" },
        });
      }
      const created = await tx.emailTemplateOverride.create({
        data: {
          templateKey: key,
          locale: "es-CO",
          version,
          status: input.publish ? "PUBLISHED" : "DRAFT",
          subject: template.subject,
          htmlBody: template.htmlBody,
          textBody: template.textBody,
          variables: [...template.variables],
          createdByAdminUserId: audit.actorAdminUserId,
        },
      });
      await tx.adminActionLog.create({
        data: {
          actorAdminUserId: audit.actorAdminUserId,
          action: input.publish ? "EMAIL_TEMPLATE_PUBLISHED" : "EMAIL_TEMPLATE_DRAFT_CREATED",
          targetType: "EmailTemplateOverride",
          targetId: created.id,
          requestId: audit.requestId ?? randomUUID(),
          ipHash: hash32(audit.ipHash, "ipHash"),
          userAgentHash: audit.userAgentHash ? hash32(audit.userAgentHash, "userAgentHash") : null,
          metadata: { templateKey: key, version },
        },
      });
      const completed = await completeIdempotencyKey(tx, {
        scope,
        ...idempotency,
        status: IdempotencyStatus.SUCCEEDED,
        responseStatus: 201,
        resultType: "EmailTemplateOverride",
        resultId: created.id,
      });
      if (!completed) {
        throw new EmailConflictError("Unable to seal email template idempotency.", "INVALID_STATE");
      }
      return created.id;
    });
  }

  private unsubscribeToken(
    secret: string,
    eventId: string,
    recipientHash: Uint8Array,
    topic: string,
  ): string {
    const key = Buffer.from(secret, "base64");
    if (key.length < 32)
      throw new EmailValidationError("unsubscribeSecret must decode to at least 32 bytes.");
    const signature = createHmac("sha256", key)
      .update(`${eventId}.${Buffer.from(recipientHash).toString("hex")}.${topic}`)
      .digest("base64url");
    return `${eventId}.${signature}`;
  }

  private async verifyQueueReplay(
    existing: EmailEvent,
    params: {
      key: string;
      topic: string;
      recipientEmail: string;
      input: EmailQueueInput;
      snapshot: ReturnType<typeof validateEmailTemplate> | null;
    },
  ): Promise<{ id: string; status: string }> {
    let sameSnapshot = true;
    if (params.snapshot) {
      const unsubscribeUrl = (existing.variablesSnapshot as Record<string, unknown>).unsubscribeUrl;
      if (typeof unsubscribeUrl !== "string") {
        throw new EmailConflictError(
          "Stored lifecycle email is missing its unsubscribe URL.",
          "IDEMPOTENCY_CONFLICT",
        );
      }
      const rendered = renderEmailTemplate(params.snapshot, {
        ...params.input.variables,
        unsubscribeUrl,
      });
      sameSnapshot =
        existing.subjectSnapshot === rendered.subject &&
        existing.htmlBodySnapshot === rendered.htmlBody &&
        existing.textBodySnapshot === rendered.textBody;
    }
    const storedVariables = existing.variablesSnapshot as Record<string, unknown>;
    const inputVariableNames = Object.keys(params.input.variables).sort();
    const storedVariableNames = Object.keys(storedVariables)
      .filter((name) => name !== "unsubscribeUrl")
      .sort();
    const sameVariables =
      inputVariableNames.length === storedVariableNames.length &&
      inputVariableNames.every(
        (name, index) =>
          name === storedVariableNames[index] &&
          storedVariables[name] === params.input.variables[name],
      );
    const same =
      existing.templateKey === params.key &&
      existing.topic === params.topic &&
      existing.recipientEmail === params.recipientEmail &&
      existing.credentialId === params.input.credentialId &&
      (existing.orderId ?? null) === (params.input.orderId ?? null) &&
      (existing.customerId ?? null) === (params.input.customerId ?? null) &&
      (existing.abandonedCartId ?? null) === (params.input.abandonedCartId ?? null) &&
      (existing.lifecycleMessageId ?? null) === (params.input.lifecycleMessageId ?? null) &&
      sameSnapshot &&
      sameVariables;
    if (!same)
      throw new EmailConflictError(
        "Email idempotency key was already used for another message.",
        "IDEMPOTENCY_CONFLICT",
      );
    if (params.input.lifecycleMessageId) {
      await new LifecycleService(this.db).markQueued(
        params.input.lifecycleMessageId,
        existing.id,
        existing.status,
      );
    }
    return { id: existing.id, status: existing.status };
  }

  async queue(input: EmailQueueInput): Promise<{ id: string; status: string }> {
    const key = templateKey(input.templateKey);
    const topic = topicKey(input.topic);
    assertIntegrationKey(input.idempotencyKey);
    assertIntegrationUuid(input.credentialId, "credentialId");
    if (input.orderId !== undefined) assertIntegrationUuid(input.orderId, "orderId");
    if (input.customerId !== undefined) assertIntegrationUuid(input.customerId, "customerId");
    if (input.abandonedCartId !== undefined)
      assertIntegrationUuid(input.abandonedCartId, "abandonedCartId");
    if (input.lifecycleMessageId !== undefined) {
      assertIntegrationUuid(input.lifecycleMessageId, "lifecycleMessageId");
    }
    if (
      (key === "cart.recovery" &&
        (topic !== "cart-recovery" ||
          input.orderId !== undefined ||
          input.customerId === undefined ||
          input.abandonedCartId === undefined ||
          input.lifecycleMessageId !== undefined)) ||
      (key === "lifecycle.campaign" &&
        (topic !== "lifecycle" ||
          input.orderId !== undefined ||
          input.abandonedCartId !== undefined ||
          input.customerId === undefined ||
          input.lifecycleMessageId === undefined ||
          input.templateSnapshot === undefined)) ||
      (!["cart.recovery", "lifecycle.campaign"].includes(key) &&
        (input.abandonedCartId !== undefined || input.lifecycleMessageId !== undefined)) ||
      (key !== "lifecycle.campaign" && input.templateSnapshot !== undefined)
    ) {
      throw new EmailValidationError("Email relations or template snapshot are inconsistent.");
    }
    const snapshot = input.templateSnapshot
      ? validateEmailTemplate({ ...input.templateSnapshot, templateKey: key })
      : null;
    let recipientEmail: string;
    try {
      recipientEmail = normalizeEmail(input.recipientEmail);
    } catch {
      throw new EmailValidationError("recipientEmail must be a valid normalized address.");
    }
    const recipientHash = createHash("sha256").update(recipientEmail, "utf8").digest();
    const existing = await this.db.emailEvent.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      return this.verifyQueueReplay(existing, { key, topic, recipientEmail, input, snapshot });
    }
    const credentials = await this.credentials(input.credentialId);
    const override = snapshot
      ? null
      : await this.db.emailTemplateOverride.findFirst({
          where: { templateKey: key, locale: "es-CO", status: "PUBLISHED" },
        });
    let variables: readonly string[];
    if (override) {
      if (
        !Array.isArray(override.variables) ||
        override.variables.some((value) => typeof value !== "string")
      )
        throw new EmailValidationError("Stored email template variables are invalid.");
      variables = override.variables as string[];
    } else {
      variables = snapshot?.variables ?? defaultEmailTemplate(key).variables;
    }
    const baseTemplate = snapshot
      ? snapshot
      : override
        ? {
            templateKey: key,
            subject: override.subject,
            htmlBody: override.htmlBody,
            textBody: override.textBody,
            variables,
          }
        : defaultEmailTemplate(key);
    const eventId = randomUUID();
    const token = this.unsubscribeToken(
      credentials.unsubscribeSecret,
      eventId,
      recipientHash,
      topic,
    );
    const unsubscribeUrl = `${this.options.publicSiteUrl}/email/baja/${encodeURIComponent(token)}`;
    const allowedContractVars = new Set(defaultEmailTemplate(key).variables);
    const baseVars = new Set(baseTemplate.variables);
    for (const name of Object.keys(input.variables)) {
      if (name === "unsubscribeUrl" || (!allowedContractVars.has(name) && !baseVars.has(name))) {
        throw new EmailValidationError(`Unknown email variable ${name}.`);
      }
    }
    const values: Record<string, string> = { ...input.variables, unsubscribeUrl };
    for (const [name, value] of Object.entries(values)) {
      if (name.endsWith("Url")) {
        publicHttpsUrl(value, `variables.${name}`, { allowLoopback: this.allowLoopback });
      }
    }
    const renderValues = Object.fromEntries(
      baseTemplate.variables
        .filter((name) => Object.hasOwn(values, name))
        .map((name) => [name, values[name]!]),
    );
    const rendered = renderEmailTemplate(baseTemplate, renderValues);
    try {
      return await inInventoryTransaction(this.db, async (tx) => {
        if (key === "cart.recovery") {
          const customerId = input.customerId!;
          const abandonedCartId = input.abandonedCartId!;
          await acquireOperationLocks(tx, [`growth-customer:${customerId}`]);
          const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
          const now = nowRows[0]!.now;
          const abandoned = await tx.abandonedCart.findUnique({
            where: { id: abandonedCartId },
            include: {
              customer: true,
              cart: {
                select: {
                  status: true,
                  kind: true,
                  itemCount: true,
                  updatedAt: true,
                  expiresAt: true,
                  order: { select: { id: true } },
                },
              },
            },
          });
          if (!abandoned) {
            throw new EmailConflictError("Abandoned cart is stale.", "STALE");
          }
          const activityPrefix = `domain:cart.recovery:${abandonedCartId}:`;
          const activityAt = input.idempotencyKey.startsWith(activityPrefix)
            ? input.idempotencyKey.slice(activityPrefix.length)
            : null;
          if (
            abandoned.status !== "DETECTED" ||
            abandoned.lastActivityAt.toISOString() !== activityAt ||
            abandoned.cart.status !== "ACTIVE" ||
            abandoned.cart.kind === "B2B" ||
            abandoned.cart.itemCount <= 0 ||
            abandoned.cart.expiresAt <= now ||
            abandoned.cart.updatedAt.getTime() !== abandoned.lastActivityAt.getTime() ||
            abandoned.cart.order !== null
          ) {
            throw new EmailConflictError("Abandoned cart is stale.", "STALE");
          }
          if (
            !abandoned.customer ||
            abandoned.customer.id !== customerId ||
            abandoned.customer.status !== "ACTIVE" ||
            abandoned.customer.deletedAt !== null ||
            abandoned.contactEmail !== recipientEmail ||
            abandoned.customer.email !== recipientEmail
          ) {
            throw new EmailConflictError("Abandoned cart has no active contact.", "NO_CONTACT");
          }
          if (!(await marketingEmailConsentGranted(tx, customerId))) {
            throw new EmailConflictError("Marketing email consent is not current.", "NO_CONSENT");
          }
        }
        const suppression = await tx.emailSuppression.findUnique({
          where: { recipientHash_topic: { recipientHash, topic } },
        });
        const created = await tx.emailEvent.create({
          data: {
            id: eventId,
            orderId: input.orderId ?? null,
            customerId: input.customerId ?? null,
            abandonedCartId: input.abandonedCartId ?? null,
            lifecycleMessageId: input.lifecycleMessageId ?? null,
            credentialId: input.credentialId,
            templateKey: key,
            topic,
            subjectSnapshot: rendered.subject,
            htmlBodySnapshot: rendered.htmlBody,
            textBodySnapshot: rendered.textBody,
            variablesSnapshot: values,
            recipientEmail,
            recipientHash,
            idempotencyKey: input.idempotencyKey,
            unsubscribeTokenHash: createHash("sha256").update(token).digest(),
            status: suppression ? "SUPPRESSED" : "QUEUED",
            statusRank: suppression ? statusRank("SUPPRESSED") : statusRank("QUEUED"),
            finalAt: suppression ? new Date() : null,
          },
        });
        if (!suppression) {
          await tx.domainOutbox.create({
            data: {
              eventType: "email.requested.v1",
              aggregateType: "EmailEvent",
              aggregateId: created.id,
              deduplicationKey: `email:${created.id}:requested:v1`,
              payload: {
                emailEventId: created.id,
                ...(input.orderId ? { orderId: input.orderId } : {}),
                ...(input.lifecycleMessageId
                  ? { lifecycleMessageId: input.lifecycleMessageId }
                  : {}),
              },
            },
          });
        }
        if (input.lifecycleMessageId) {
          await new LifecycleService(tx).markQueued(
            input.lifecycleMessageId,
            created.id,
            created.status,
          );
        }
        return { id: created.id, status: created.status };
      });
    } catch (error) {
      if (hasUniqueViolation(error)) {
        const replay = await this.db.emailEvent.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (replay) {
          return this.verifyQueueReplay(replay, { key, topic, recipientEmail, input, snapshot });
        }
        if (input.lifecycleMessageId) {
          const byLifecycle = await this.db.emailEvent.findUnique({
            where: { lifecycleMessageId: input.lifecycleMessageId },
          });
          if (byLifecycle) {
            throw new EmailConflictError(
              "Email idempotency key was already used for another message.",
              "IDEMPOTENCY_CONFLICT",
            );
          }
        }
      }
      throw error;
    }
  }

  async queueLifecycle(options: {
    readonly lifecycleMessageId: string;
    readonly dispatchVersion?: number;
    readonly credentialId: string;
    readonly storeName: string;
    readonly accountUrl: string;
  }): Promise<{ id: string; status: string } | null> {
    assertIntegrationUuid(options.lifecycleMessageId, "lifecycleMessageId");
    assertIntegrationUuid(options.credentialId, "credentialId");
    publicHttpsUrl(options.accountUrl, "accountUrl", { allowLoopback: this.allowLoopback });
    const idempotencyKey = `domain:lifecycle.campaign:${options.lifecycleMessageId}`;
    const existing = await this.db.emailEvent.findUnique({ where: { idempotencyKey } });
    if (existing) {
      if (
        existing.credentialId !== options.credentialId ||
        existing.lifecycleMessageId !== options.lifecycleMessageId
      ) {
        throw new EmailConflictError(
          "Lifecycle email idempotency key was already used for another message.",
          "IDEMPOTENCY_CONFLICT",
        );
      }
      await new LifecycleService(this.db).markQueued(
        options.lifecycleMessageId,
        existing.id,
        existing.status,
      );
      return { id: existing.id, status: existing.status };
    }
    const credentials = await this.credentials(options.credentialId);
    try {
      return await inInventoryTransaction(this.db, async (tx) => {
        const lifecycle = new LifecycleService(tx);
        const alreadyQueued = await tx.emailEvent.findUnique({ where: { idempotencyKey } });
        if (alreadyQueued) {
          if (
            alreadyQueued.credentialId !== options.credentialId ||
            alreadyQueued.lifecycleMessageId !== options.lifecycleMessageId
          ) {
            throw new EmailConflictError(
              "Lifecycle email idempotency key was already used for another message.",
              "IDEMPOTENCY_CONFLICT",
            );
          }
          await lifecycle.markQueued(
            options.lifecycleMessageId,
            alreadyQueued.id,
            alreadyQueued.status,
          );
          return { id: alreadyQueued.id, status: alreadyQueued.status };
        }
        const message = await lifecycle.dispatch(
          options.lifecycleMessageId,
          options.dispatchVersion,
        );
        if (!message) return null;
        const snapshot = validateEmailTemplate({
          templateKey: "lifecycle.campaign",
          subject: message.step.subject,
          htmlBody: message.step.htmlBody,
          textBody: message.step.textBody,
          variables: message.step.variables,
        });
        let recipientEmail: string;
        try {
          recipientEmail = normalizeEmail(message.recipientEmail);
        } catch {
          throw new EmailValidationError("recipientEmail must be a valid normalized address.");
        }
        const recipientHash = createHash("sha256").update(recipientEmail, "utf8").digest();
        const eventId = randomUUID();
        const token = this.unsubscribeToken(
          credentials.unsubscribeSecret,
          eventId,
          recipientHash,
          "lifecycle",
        );
        const unsubscribeUrl = `${this.options.publicSiteUrl}/email/baja/${encodeURIComponent(token)}`;
        const availableValues: Record<string, string> = {
          storeName: options.storeName,
          customerFirstName: message.customerFirstName,
          accountUrl: options.accountUrl,
          unsubscribeUrl,
        };
        const values = Object.fromEntries(
          snapshot.variables.map((variable) => {
            const value = availableValues[variable];
            if (typeof value !== "string") {
              throw new EmailValidationError(`Missing lifecycle email variable ${variable}.`);
            }
            if (variable.endsWith("Url")) {
              publicHttpsUrl(value, `variables.${variable}`, {
                allowLoopback: this.allowLoopback,
              });
            }
            return [variable, value];
          }),
        );
        const rendered = renderEmailTemplate(snapshot, values);
        const suppression = await tx.emailSuppression.findUnique({
          where: { recipientHash_topic: { recipientHash, topic: "lifecycle" } },
        });
        const created = await tx.emailEvent.create({
          data: {
            id: eventId,
            customerId: message.customerId,
            lifecycleMessageId: message.id,
            credentialId: options.credentialId,
            templateKey: "lifecycle.campaign",
            topic: "lifecycle",
            subjectSnapshot: rendered.subject,
            htmlBodySnapshot: rendered.htmlBody,
            textBodySnapshot: rendered.textBody,
            variablesSnapshot: values,
            recipientEmail,
            recipientHash,
            idempotencyKey,
            unsubscribeTokenHash: createHash("sha256").update(token).digest(),
            status: suppression ? "SUPPRESSED" : "QUEUED",
            statusRank: suppression ? statusRank("SUPPRESSED") : statusRank("QUEUED"),
            finalAt: suppression ? new Date() : null,
          },
        });
        if (!suppression) {
          await tx.domainOutbox.create({
            data: {
              eventType: "email.requested.v1",
              aggregateType: "EmailEvent",
              aggregateId: created.id,
              deduplicationKey: `email:${created.id}:requested:v1`,
              payload: {
                emailEventId: created.id,
                lifecycleMessageId: message.id,
              },
            },
          });
        }
        await lifecycle.markQueued(message.id, created.id, created.status);
        return { id: created.id, status: created.status };
      });
    } catch (error) {
      if (hasUniqueViolation(error)) {
        const replay = await this.db.emailEvent.findUnique({ where: { idempotencyKey } });
        if (replay) {
          if (
            replay.credentialId !== options.credentialId ||
            replay.lifecycleMessageId !== options.lifecycleMessageId
          ) {
            throw new EmailConflictError(
              "Lifecycle email idempotency key was already used for another message.",
              "IDEMPOTENCY_CONFLICT",
            );
          }
          await new LifecycleService(this.db).markQueued(
            options.lifecycleMessageId,
            replay.id,
            replay.status,
          );
          return { id: replay.id, status: replay.status };
        }
      }
      throw error;
    }
  }

  private async suppressedBeforeSend(
    claimed: EmailEvent,
    options: { readonly deferOnPause?: boolean } = {},
  ): Promise<EmailSendOutcome | null> {
    const suppression = await this.db.emailSuppression.findUnique({
      where: {
        recipientHash_topic: { recipientHash: claimed.recipientHash, topic: claimed.topic },
      },
      select: { id: true },
    });
    let outcome: "SUPPRESSED" | "NO_CONSENT" | "STALE" | "CANCELLED" | null = suppression
      ? "SUPPRESSED"
      : null;
    let abandonedCartId: string | null = null;
    let lastActivityAt: Date | null = null;
    let lifecycleReason:
      | "CONSENT_REVOKED"
      | "CUSTOMER_INACTIVE"
      | "SEGMENT_EXITED"
      | "JOURNEY_ARCHIVED"
      | "SUPPRESSED"
      | null = null;
    const lifecycle = new LifecycleService(this.db);
    if (!outcome && claimed.templateKey === "lifecycle.campaign" && claimed.lifecycleMessageId) {
      const eligibility = await lifecycle.messageEligibility(claimed.lifecycleMessageId);
      if (eligibility.reason === "PAUSED" && options.deferOnPause !== false) {
        const deferred = await inInventoryTransaction(this.db, async (tx) => {
          const lockedRows = await tx.$queryRaw<
            EmailEvent[]
          >`SELECT * FROM "EmailEvent" WHERE "id" = ${claimed.id}::uuid FOR UPDATE`;
          const locked = lockedRows[0];
          if (!locked) throw new EmailNotFoundError();
          if (locked.status !== "SENDING" || locked.attemptCount !== claimed.attemptCount) {
            return { event: locked, deferredByPause: false };
          }
          const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
          const now = nowRows[0]!.now;
          assertSendLease(locked, claimed, now);
          const updated = await tx.emailEvent.update({
            where: { id: claimed.id },
            data: {
              status: "SENDING",
              statusRank: statusRank("SENDING"),
              attemptCount: Math.max(0, locked.attemptCount - 1),
              nextAttemptAt: new Date(now.getTime() + 5 * 60_000),
            },
          });
          return { event: updated, deferredByPause: true };
        });
        if (!deferred.deferredByPause) {
          await this.reconcileLifecycleTerminal(deferred.event);
        }
        return {
          id: deferred.event.id,
          status: deferred.event.status,
          providerMessageId: deferred.event.providerMessageId,
          nextAttemptAt: deferred.event.nextAttemptAt,
          ...(deferred.deferredByPause ? { deferredByPause: true } : {}),
        };
      }
      if (eligibility.reason === "ENROLLMENT_INACTIVE" || eligibility.reason === "MISSING") {
        outcome = "CANCELLED";
      } else if (!["ELIGIBLE", "PAUSED"].includes(eligibility.reason)) {
        outcome = "SUPPRESSED";
        lifecycleReason =
          eligibility.reason === "CUSTOMER_INACTIVE"
            ? "CUSTOMER_INACTIVE"
            : eligibility.reason === "SEGMENT_EXITED"
              ? "SEGMENT_EXITED"
              : eligibility.reason === "JOURNEY_ARCHIVED"
                ? "JOURNEY_ARCHIVED"
                : eligibility.reason === "SUPPRESSED"
                  ? "SUPPRESSED"
                  : "CONSENT_REVOKED";
      }
    }
    if (!outcome && claimed.templateKey === "cart.recovery") {
      const nowRows = await this.db.$queryRaw<
        Array<{ now: Date }>
      >`SELECT CURRENT_TIMESTAMP AS now`;
      const checkNow = nowRows[0]!.now;
      const abandoned = claimed.abandonedCartId
        ? await this.db.abandonedCart.findUnique({
            where: { id: claimed.abandonedCartId },
            include: {
              customer: true,
              cart: {
                select: {
                  status: true,
                  kind: true,
                  itemCount: true,
                  updatedAt: true,
                  expiresAt: true,
                  order: { select: { id: true } },
                },
              },
            },
          })
        : null;
      const activityPrefix = `domain:cart.recovery:${claimed.abandonedCartId}:`;
      const activityAt = claimed.idempotencyKey.startsWith(activityPrefix)
        ? claimed.idempotencyKey.slice(activityPrefix.length)
        : null;
      abandonedCartId = abandoned?.id ?? null;
      lastActivityAt = abandoned?.lastActivityAt ?? null;
      const stale =
        !abandoned ||
        abandoned.status !== "DETECTED" ||
        abandoned.cart.status !== "ACTIVE" ||
        abandoned.cart.kind === "B2B" ||
        abandoned.cart.itemCount <= 0 ||
        abandoned.cart.expiresAt <= checkNow ||
        abandoned.cart.updatedAt.getTime() !== abandoned.lastActivityAt.getTime() ||
        abandoned.cart.order !== null ||
        !abandoned.customer ||
        abandoned.customer.id !== claimed.customerId ||
        abandoned.customer.status !== "ACTIVE" ||
        abandoned.customer.deletedAt !== null ||
        abandoned.customer.email !== claimed.recipientEmail ||
        typeof activityAt !== "string" ||
        abandoned.lastActivityAt.toISOString() !== activityAt;
      if (stale) {
        outcome = "STALE";
      } else if (!(await marketingEmailConsentGranted(this.db, abandoned.customer!.id))) {
        outcome = "NO_CONSENT";
      }
    }
    if (!outcome) return null;
    const { current, suppressedNow } = await inInventoryTransaction(this.db, async (tx) => {
      if (claimed.customerId) {
        await acquireOperationLocks(tx, [`growth-customer:${claimed.customerId}`]);
      }
      const lockedRows = await tx.$queryRaw<
        EmailEvent[]
      >`SELECT * FROM "EmailEvent" WHERE "id" = ${claimed.id}::uuid FOR UPDATE`;
      const locked = lockedRows[0];
      if (!locked) throw new EmailNotFoundError();
      if (locked.status !== "SENDING" || locked.attemptCount !== claimed.attemptCount) {
        return { current: locked, suppressedNow: false };
      }
      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
      const now = nowRows[0]!.now;
      assertSendLease(locked, claimed, now);
      const nextStatus: EmailEventStatus = outcome === "CANCELLED" ? "CANCELLED" : "SUPPRESSED";
      const updated = await tx.emailEvent.update({
        where: { id: claimed.id },
        data: {
          status: nextStatus,
          statusRank: statusRank(nextStatus),
          finalAt: now,
          nextAttemptAt: null,
        },
      });
      if (abandonedCartId && lastActivityAt) {
        await tx.abandonedCart.updateMany({
          where: { id: abandonedCartId, lastActivityAt },
          data: { lastReminderActivityAt: lastActivityAt, lastReminderOutcome: outcome },
        });
      }
      return { current: updated, suppressedNow: true };
    });
    if (claimed.templateKey === "lifecycle.campaign" && claimed.lifecycleMessageId) {
      if (outcome !== "CANCELLED" && (suppressedNow || current.status === "SUPPRESSED")) {
        await lifecycle.markEmailSuppressed(
          claimed.lifecycleMessageId,
          lifecycleReason ?? "SUPPRESSED",
        );
      } else if (outcome !== "CANCELLED") {
        await this.reconcileLifecycleTerminal(current);
      }
    }
    return {
      id: current.id,
      status: current.status,
      providerMessageId: current.providerMessageId,
      nextAttemptAt: current.nextAttemptAt,
    };
  }

  private async reconcileLifecycleTerminal(claimed: EmailEvent): Promise<void> {
    if (!claimed.lifecycleMessageId) return;
    const lifecycle = new LifecycleService(this.db);
    if (["SENT", "DELIVERY_DELAYED", "DELIVERED"].includes(claimed.status)) {
      await lifecycle.markEmailSent(claimed.lifecycleMessageId, claimed.id);
    } else if (claimed.status === "FAILED") {
      await lifecycle.markEmailFailed(
        claimed.lifecycleMessageId,
        claimed.id,
        claimed.lastError ?? "PROVIDER_FAILURE",
      );
    } else if (["BOUNCED", "COMPLAINED", "SUPPRESSED"].includes(claimed.status)) {
      await lifecycle.markEmailSuppressed(claimed.lifecycleMessageId, "SUPPRESSED");
    }
  }

  async send(emailEventId: string): Promise<EmailSendOutcome> {
    assertIntegrationUuid(emailEventId, "emailEventId");
    const claimResult = await this.db.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<
        EmailEvent[]
      >`SELECT * FROM "EmailEvent" WHERE "id" = ${emailEventId}::uuid FOR UPDATE`;
      const current = lockedRows[0];
      if (!current) throw new EmailNotFoundError();
      if (current.status !== "QUEUED" && current.status !== "SENDING") {
        return { event: current, claimed: false as const, deferredByPause: false };
      }
      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
      const now = nowRows[0]!.now;
      if (current.anonymizedAt !== null) {
        const cancelled = await tx.emailEvent.update({
          where: { id: emailEventId },
          data: {
            status: "CANCELLED",
            statusRank: statusRank("CANCELLED"),
            finalAt: now,
            nextAttemptAt: null,
          },
        });
        return { event: cancelled, claimed: false as const, deferredByPause: false };
      }
      if (current.nextAttemptAt && current.nextAttemptAt > now) {
        return { event: current, claimed: false as const, deferredByPause: false };
      }
      if (current.templateKey === "lifecycle.campaign" && current.lifecycleMessageId) {
        const pausedUntil = await new LifecycleService(tx).deferEmailIfPaused(
          current.lifecycleMessageId,
        );
        if (pausedUntil) {
          const deferred = await tx.emailEvent.update({
            where: { id: emailEventId },
            data: {
              status: "SENDING",
              statusRank: statusRank("SENDING"),
              nextAttemptAt: pausedUntil,
            },
          });
          return { event: deferred, claimed: false as const, deferredByPause: true };
        }
      }
      const leased = await tx.emailEvent.update({
        where: { id: emailEventId },
        data: {
          status: "SENDING",
          statusRank: statusRank("SENDING"),
          attemptCount: { increment: 1 },
          nextAttemptAt: new Date(now.getTime() + sendLeaseMs),
          lastError: null,
        },
      });
      return {
        event: leased,
        claimed: true as const,
        deferredByPause: false,
      };
    });
    const claimed = claimResult.event;
    if (claimResult.deferredByPause) {
      return {
        id: claimed.id,
        status: claimed.status,
        providerMessageId: claimed.providerMessageId,
        nextAttemptAt: claimed.nextAttemptAt,
        deferredByPause: true,
      };
    }
    if (!claimResult.claimed) {
      await this.reconcileLifecycleTerminal(claimed);
      return {
        id: claimed.id,
        status: claimed.status,
        providerMessageId: claimed.providerMessageId,
        nextAttemptAt: claimed.nextAttemptAt,
      };
    }
    const claimedAttemptCount = claimed.attemptCount;
    const suppressed = await this.suppressedBeforeSend(claimed);
    if (suppressed) return suppressed;
    try {
      const credentials = await this.credentials(claimed.credentialId);
      const tokenEventUrl = (claimed.variablesSnapshot as Record<string, unknown>).unsubscribeUrl;
      if (typeof tokenEventUrl !== "string")
        throw new EmailValidationError("Stored unsubscribe URL is missing.");
      const provider = this.provider(credentials);
      const revalidated = await this.suppressedBeforeSend(claimed);
      if (revalidated) return revalidated;
      const result = await provider.send({
        idempotencyKey: claimed.idempotencyKey,
        to: claimed.recipientEmail,
        subject: claimed.subjectSnapshot,
        html: claimed.htmlBodySnapshot,
        text: claimed.textBodySnapshot,
        unsubscribeUrl: tokenEventUrl,
      });
      const { event: sent, updated } = await inInventoryTransaction(this.db, async (tx) => {
        if (claimed.customerId) {
          await acquireOperationLocks(tx, [`growth-customer:${claimed.customerId}`]);
        }
        const lockedRows = await tx.$queryRaw<
          EmailEvent[]
        >`SELECT * FROM "EmailEvent" WHERE "id" = ${emailEventId}::uuid FOR UPDATE`;
        const current = lockedRows[0];
        if (!current) throw new EmailNotFoundError();
        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
        const now = nowRows[0]!.now;
        if (current.status !== "SENDING" || current.attemptCount !== claimedAttemptCount) {
          if (current.providerMessageId === null) {
            const linked = await tx.emailEvent.update({
              where: { id: emailEventId },
              data: {
                providerMessageId: result.providerMessageId,
                sentAt: current.sentAt ?? now,
              },
            });
            return { event: linked, updated: false };
          }
          return { event: current, updated: false };
        }
        assertSendLease(current, claimed, now);
        const saved = await tx.emailEvent.update({
          where: { id: emailEventId },
          data: {
            status: "SENT",
            statusRank: statusRank("SENT"),
            providerMessageId: result.providerMessageId,
            sentAt: now,
            nextAttemptAt: null,
            lastError: null,
          },
        });
        return { event: saved, updated: true };
      });
      if (updated && sent.lifecycleMessageId) {
        const lifecycle = new LifecycleService(this.db);
        const postSendSuppression = await this.db.emailSuppression.findUnique({
          where: {
            recipientHash_topic: { recipientHash: sent.recipientHash, topic: sent.topic },
          },
          select: { id: true },
        });
        const eligibility = postSendSuppression
          ? { reason: "SUPPRESSED" as const }
          : await lifecycle.messageEligibility(sent.lifecycleMessageId);
        if (
          postSendSuppression ||
          (eligibility.reason !== "ELIGIBLE" && eligibility.reason !== "PAUSED")
        ) {
          const reason =
            eligibility.reason === "CUSTOMER_INACTIVE"
              ? "CUSTOMER_INACTIVE"
              : eligibility.reason === "SEGMENT_EXITED"
                ? "SEGMENT_EXITED"
                : eligibility.reason === "JOURNEY_ARCHIVED"
                  ? "JOURNEY_ARCHIVED"
                  : eligibility.reason === "SUPPRESSED"
                    ? "SUPPRESSED"
                    : "CONSENT_REVOKED";
          await lifecycle.markEmailSuppressed(sent.lifecycleMessageId, reason);
        } else {
          await lifecycle.markEmailSent(sent.lifecycleMessageId, sent.id);
        }
      } else if (!updated) {
        await this.reconcileLifecycleTerminal(sent);
      }
      return {
        id: sent.id,
        status: sent.status,
        providerMessageId: sent.providerMessageId,
        nextAttemptAt: sent.nextAttemptAt,
      };
    } catch (error) {
      const credentialUnavailable =
        error instanceof CredentialNotFoundError || error instanceof CredentialRevokedError;
      if (!(error instanceof EmailProviderError) && !credentialUnavailable) throw error;
      const transient =
        error instanceof EmailProviderError &&
        ["NETWORK_UNCERTAIN", "INVALID_RESPONSE"].includes(error.code);
      const code = credentialUnavailable ? "CREDENTIAL_UNAVAILABLE" : errorCode(error);
      if (transient) {
        const { event: retry, updated } = await this.db.$transaction(async (tx) => {
          const lockedRows = await tx.$queryRaw<
            EmailEvent[]
          >`SELECT * FROM "EmailEvent" WHERE "id" = ${emailEventId}::uuid FOR UPDATE`;
          const current = lockedRows[0];
          if (!current) throw new EmailNotFoundError();
          if (current.status !== "SENDING" || current.attemptCount !== claimedAttemptCount) {
            return { event: current, updated: false };
          }
          const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
          const now = nowRows[0]!.now;
          assertSendLease(current, claimed, now);
          const delay = Math.min(15 * 60_000, 5_000 * 2 ** Math.min(claimedAttemptCount, 8));
          const nextAttemptAt = new Date(now.getTime() + delay);
          const saved = await tx.emailEvent.update({
            where: { id: emailEventId },
            data: {
              status: "SENDING",
              statusRank: statusRank("SENDING"),
              nextAttemptAt,
              lastError: code,
            },
          });
          return { event: saved, updated: true };
        });
        if (!updated) await this.reconcileLifecycleTerminal(retry);
        return {
          id: retry.id,
          status: retry.status,
          providerMessageId: retry.providerMessageId,
          nextAttemptAt: retry.nextAttemptAt,
        };
      }
      const { event: failed, updated } = await this.db.$transaction(async (tx) => {
        const lockedRows = await tx.$queryRaw<
          EmailEvent[]
        >`SELECT * FROM "EmailEvent" WHERE "id" = ${emailEventId}::uuid FOR UPDATE`;
        const current = lockedRows[0];
        if (!current) throw new EmailNotFoundError();
        if (current.status !== "SENDING" || current.attemptCount !== claimedAttemptCount) {
          return { event: current, updated: false };
        }
        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
        const now = nowRows[0]!.now;
        assertSendLease(current, claimed, now);
        const saved = await tx.emailEvent.update({
          where: { id: emailEventId },
          data: {
            status: "FAILED",
            statusRank: statusRank("FAILED"),
            finalAt: now,
            lastError: code,
            nextAttemptAt: null,
          },
        });
        return { event: saved, updated: true };
      });
      if (updated && failed.lifecycleMessageId) {
        await new LifecycleService(this.db).markEmailFailed(
          failed.lifecycleMessageId,
          failed.id,
          code,
        );
      } else if (!updated) {
        await this.reconcileLifecycleTerminal(failed);
      }
      return {
        id: failed.id,
        status: failed.status,
        providerMessageId: failed.providerMessageId,
        nextAttemptAt: failed.nextAttemptAt,
      };
    }
  }

  private validUnsubscribeEvent(token: string) {
    const [eventId, signature, extra] = token.split(".");
    if (!eventId || !signature || extra !== undefined)
      throw new EmailValidationError("Unsubscribe token is malformed.");
    assertIntegrationUuid(eventId, "eventId");
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(signature))
      throw new EmailValidationError("Unsubscribe token signature is malformed.");
    return eventId;
  }

  async unsubscribe(token: string): Promise<{ eventId: string; topic: string; replayed: boolean }> {
    const eventId = this.validUnsubscribeEvent(token);
    const event = await this.db.emailEvent.findUnique({ where: { id: eventId } });
    if (!event) throw new EmailNotFoundError("Unsubscribe link is no longer available.");
    const actual = createHash("sha256").update(token).digest();
    const expected = Buffer.from(event.unsubscribeTokenHash);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new EmailValidationError("Unsubscribe token is invalid.");
    return inInventoryTransaction(this.db, async (tx) => {
      let customerId = event.customerId;
      if (!customerId && event.lifecycleMessageId) {
        const lifecycleMessage = await tx.lifecycleMessage.findUnique({
          where: { id: event.lifecycleMessageId },
          select: { enrollment: { select: { customerId: true } } },
        });
        customerId = lifecycleMessage?.enrollment.customerId ?? null;
      }
      if (customerId) {
        await acquireOperationLocks(tx, [`growth-customer:${customerId}`]);
      }
      const lockedRows = await tx.$queryRaw<
        EmailEvent[]
      >`SELECT * FROM "EmailEvent" WHERE "id" = ${eventId}::uuid FOR UPDATE`;
      const locked = lockedRows[0];
      if (!locked) throw new EmailNotFoundError("Unsubscribe link is no longer available.");
      const inserted = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO "EmailSuppression" ("recipientHash", "topic", "reason", "sourceEventId")
        VALUES (${locked.recipientHash}, ${locked.topic}, 'UNSUBSCRIBE', ${locked.id}::uuid)
        ON CONFLICT ("recipientHash", "topic") DO NOTHING RETURNING "id"
      `;
      if (locked.status === "QUEUED" || locked.status === "SENDING") {
        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
        await tx.emailEvent.update({
          where: { id: locked.id },
          data: {
            status: "SUPPRESSED",
            statusRank: statusRank("SUPPRESSED"),
            finalAt: nowRows[0]!.now,
            nextAttemptAt: null,
          },
        });
      }
      if (locked.abandonedCartId) {
        await tx.$executeRaw`
          UPDATE "AbandonedCart" SET
            "lastReminderActivityAt" = COALESCE("lastReminderActivityAt", "lastActivityAt"),
            "lastReminderOutcome" = 'SUPPRESSED'
          WHERE "id" = ${locked.abandonedCartId}::uuid
        `;
      }
      if (locked.lifecycleMessageId) {
        await new LifecycleService(tx).markEmailSuppressed(locked.lifecycleMessageId, "SUPPRESSED");
      } else if (locked.topic === "lifecycle" && locked.customerId) {
        await new LifecycleService(tx).suppressCustomerTopic(locked.customerId, "SUPPRESSED");
      }
      return { eventId: locked.id, topic: locked.topic, replayed: inserted.length === 0 };
    });
  }

  async unsubscribeTopic(token: string): Promise<string> {
    const eventId = this.validUnsubscribeEvent(token);
    const event = await this.db.emailEvent.findUnique({
      where: { id: eventId },
      select: { topic: true, unsubscribeTokenHash: true },
    });
    if (!event) throw new EmailNotFoundError("Unsubscribe link is no longer available.");
    const actual = createHash("sha256").update(token).digest();
    const expected = Buffer.from(event.unsubscribeTokenHash);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new EmailValidationError("Unsubscribe token is invalid.");
    return event.topic;
  }

  async processWebhook(options: {
    body: string;
    id: string | null;
    timestamp: string | null;
    signature: string | null;
  }): Promise<{ eventId: string | null; status: string; replayed: boolean }> {
    if (
      !options.id ||
      !/^[A-Za-z0-9._:-]{3,128}$/.test(options.id) ||
      !options.timestamp ||
      !/^[0-9]{9,13}$/.test(options.timestamp) ||
      !options.signature ||
      options.signature.length > 2048
    ) {
      throw new EmailValidationError("Svix webhook envelope is invalid.", "INVALID_SIGNATURE");
    }
    const credentials = await this.options.vault.list({ includeRevoked: false, limit: 100 });
    const active = credentials.items.filter(
      (item) => item.provider === "resend" && !item.revokedAt,
    );
    if (credentials.items.length === 100) {
      throw new EmailProviderError(
        "Active integration credential list reached the lookup limit.",
        "INVALID_CREDENTIAL",
      );
    }
    if (active.length === 0)
      throw new EmailValidationError(
        "An unambiguous active Resend credential is required.",
        "INVALID_SIGNATURE",
      );
    let operationalError: unknown = null;
    let signatureFailure: EmailValidationError | null = null;
    let verified: { credentialId: string; event: import("./svix.js").VerifiedSvixEvent } | null =
      null;
    for (const descriptor of active) {
      let secret: EmailCredentials;
      try {
        secret = await this.credentials(descriptor.id);
      } catch (error) {
        operationalError ??= error;
        continue;
      }
      try {
        const event = verifySvixWebhook({
          body: options.body,
          secret: secret.svixSecret,
          id: options.id,
          timestamp: options.timestamp,
          signature: options.signature,
        });
        verified = { credentialId: descriptor.id, event };
        break;
      } catch (error) {
        if (error instanceof EmailValidationError && error.code === "INVALID_INPUT") {
          throw error;
        }
        if (error instanceof EmailValidationError && error.code === "INVALID_SIGNATURE") {
          signatureFailure ??= error;
          continue;
        }
        operationalError ??= error;
      }
    }
    if (verified) return this.persistWebhook(verified.credentialId, verified.event);
    if (operationalError !== null) {
      throw operationalError instanceof Error
        ? operationalError
        : new EmailProviderError(
            "A configured Resend webhook credential could not be evaluated.",
            "INVALID_CREDENTIAL",
          );
    }
    throw (
      signatureFailure ??
      new EmailValidationError("No Resend credential accepted the webhook.", "INVALID_SIGNATURE")
    );
  }

  private async webhookReplay(
    credentialId: string,
    event: import("./svix.js").VerifiedSvixEvent,
    payloadHash: Uint8Array,
  ): Promise<{ eventId: string | null; status: string; replayed: true } | null> {
    const existing = await this.db.emailWebhookEvent.findUnique({
      where: { credentialId_svixEventId: { credentialId, svixEventId: event.svixEventId } },
      include: { emailEvent: { select: { id: true, status: true } } },
    });
    if (!existing) return null;
    if (!matchesPayloadHash(existing.payloadHash, payloadHash)) {
      throw new EmailConflictError(
        "Svix event ID was already used for a different payload.",
        "IDEMPOTENCY_CONFLICT",
      );
    }
    return {
      eventId: existing.emailEvent?.id ?? null,
      status: existing.emailEvent?.status ?? "IGNORED",
      replayed: true,
    };
  }

  private async persistWebhook(
    credentialId: string,
    event: import("./svix.js").VerifiedSvixEvent,
  ): Promise<{ eventId: string | null; status: string; replayed: boolean }> {
    const payloadHash = createHash("sha256").update(event.payloadHashInput).digest();
    const existing = await this.webhookReplay(credentialId, event, payloadHash);
    if (existing) return existing;
    try {
      return await inInventoryTransaction(this.db, async (tx) => {
        const candidate = await tx.emailEvent.findFirst({
          where: { credentialId, providerMessageId: event.providerMessageId },
          select: { id: true, customerId: true },
        });
        if (candidate?.customerId) {
          await acquireOperationLocks(tx, [`growth-customer:${candidate.customerId}`]);
        }
        const lockedEmails = await tx.$queryRaw<EmailEvent[]>`
          SELECT * FROM "EmailEvent"
          WHERE "credentialId" = ${credentialId}::uuid
            AND "providerMessageId" = ${event.providerMessageId}
          FOR UPDATE
        `;
        const email = lockedEmails[0] ?? null;
        if (!candidate && email?.customerId) {
          const retry = new Error("Email webhook customer lock diverged.") as Error & {
            code: string;
          };
          retry.code = "40001";
          throw retry;
        }
        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
        const now = nowRows[0]!.now;
        if (!email) {
          const guestChallenge = await tx.guestOrderChallenge.findFirst({
            where: { providerMessageId: event.providerMessageId },
            select: { id: true },
          });
          if (!guestChallenge) {
            const inFlight = await tx.emailEvent.findFirst({
              where: {
                credentialId,
                status: "SENDING",
                attemptCount: { gt: 0 },
                lastError: null,
                nextAttemptAt: { gt: now },
              },
              select: { id: true },
            });
            if (inFlight) {
              throw new EmailProviderError(
                "Email delivery commit is in flight; retry webhook.",
                "NETWORK_UNCERTAIN",
              );
            }
          }
        }
        await tx.emailWebhookEvent.create({
          data: {
            credentialId,
            emailEventId: email?.id ?? null,
            svixEventId: event.svixEventId,
            eventType: event.eventType,
            payloadHash,
            occurredAt: event.occurredAt,
            processedAt: now,
          },
        });
        if (!email) return { eventId: null, status: "IGNORED", replayed: false };
        const targetStatus = {
          "email.sent": "SENT",
          "email.delivered": "DELIVERED",
          "email.delivery_delayed": "DELIVERY_DELAYED",
          "email.bounced": "BOUNCED",
          "email.complained": "COMPLAINED",
        }[event.eventType] as EmailEventStatus | undefined;
        if (!targetStatus) return { eventId: email.id, status: email.status, replayed: false };
        if (["BOUNCED", "COMPLAINED"].includes(targetStatus)) {
          await tx.$executeRaw`
            INSERT INTO "EmailSuppression" ("recipientHash", "topic", "reason", "sourceEventId")
            VALUES (${email.recipientHash}, ${email.topic}, ${targetStatus === "BOUNCED" ? "BOUNCE" : "COMPLAINT"}::"EmailSuppressionReason", ${email.id}::uuid)
            ON CONFLICT ("recipientHash", "topic") DO NOTHING
          `;
        }
        const rank = statusRank(targetStatus);
        if (
          email.statusRank > rank ||
          email.status === targetStatus ||
          finalStatuses.has(email.status)
        )
          return { eventId: email.id, status: email.status, replayed: false };
        await tx.emailEvent.update({
          where: { id: email.id },
          data: {
            status: targetStatus,
            statusRank: rank,
            sentAt: ["SENT", "DELIVERY_DELAYED", "DELIVERED", "BOUNCED", "COMPLAINED"].includes(
              targetStatus,
            )
              ? (email.sentAt ?? event.occurredAt)
              : email.sentAt,
            deliveredAt: targetStatus === "DELIVERED" ? event.occurredAt : email.deliveredAt,
            finalAt: ["BOUNCED", "COMPLAINED"].includes(targetStatus)
              ? event.occurredAt
              : email.finalAt,
            nextAttemptAt: null,
          },
        });
        if (email.lifecycleMessageId) {
          const lifecycle = new LifecycleService(tx);
          if (["SENT", "DELIVERY_DELAYED", "DELIVERED"].includes(targetStatus)) {
            await lifecycle.markEmailSent(email.lifecycleMessageId, email.id);
          } else {
            await lifecycle.markEmailSuppressed(email.lifecycleMessageId, "SUPPRESSED");
          }
        } else if (
          email.topic === "lifecycle" &&
          email.customerId &&
          ["BOUNCED", "COMPLAINED"].includes(targetStatus)
        ) {
          await new LifecycleService(tx).suppressCustomerTopic(email.customerId, "SUPPRESSED");
        }
        return { eventId: email.id, status: targetStatus, replayed: false };
      });
    } catch (error) {
      if (!isSvixEventUniqueConflict(error)) throw error;
      const replay = await this.webhookReplay(credentialId, event, payloadHash);
      if (replay) return replay;
      throw new EmailConflictError(
        "The Svix event insertion conflict could not be reconciled.",
        "PROVIDER_UNCERTAIN",
      );
    }
  }
}
