import { assertSafeTestProcess } from "../../scripts/lib/test-environment.mjs";

process.env.SECURITY_ALERT_WEBHOOK_URL = "";
process.env.SECURITY_ALERT_WEBHOOK_SECRET = "";
assertSafeTestProcess(process.env);
