import "server-only";

import { NewsletterService } from "@mundonettech/db";

import { getDatabase } from "@/lib/db";
import { getSessionHmacSecret } from "@/lib/env";

export function newsletterService(): NewsletterService {
  return new NewsletterService(getDatabase(), {
    hmacSecret: Buffer.from(getSessionHmacSecret()).toString("base64"),
  });
}
