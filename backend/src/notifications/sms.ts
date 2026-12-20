import type { PrismaClient } from "@prisma/client";

export type SmsEventKind = "cex" | "dex" | "test";

function readSettings(settings: unknown) {
  const root = settings && typeof settings === "object" ? settings as Record<string, any> : {};
  const sms = root.sms && typeof root.sms === "object" ? root.sms : {};
  const events = sms.events && typeof sms.events === "object" ? sms.events : {};
  return {
    enabled: sms.enabled === true,
    phone: typeof sms.phone === "string" ? sms.phone : "",
    events: { cex: events.cex !== false, dex: events.dex !== false }
  };
}

export async function smsConfiguration(prisma: PrismaClient, userId: string) {
  const pref = await prisma.userPreference.findUnique({ where: { userId }, select: { settings: true } });
  return readSettings(pref?.settings);
}

export function smsProviderConfigured() {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN &&
    (process.env.TWILIO_FROM_NUMBER || process.env.TWILIO_MESSAGING_SERVICE_SID));
}

/** Sends transactional SMS from Render. Provider credentials are never returned to the app. */
export async function sendUserSms(prisma: PrismaClient, userId: string, body: string, kind: SmsEventKind) {
  const settings = await smsConfiguration(prisma, userId);
  if (kind !== "test" && (!settings.enabled || !settings.events[kind])) return { sent: false, reason: "disabled" as const };
  if (!settings.phone) return { sent: false, reason: "phone_not_configured" as const };
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
  if (!accountSid || !authToken || (!from && !messagingServiceSid)) {
    return { sent: false, reason: "provider_not_configured" as const };
  }
  const form = new URLSearchParams({ To: settings.phone, Body: body.slice(0, 1400) });
  if (messagingServiceSid) form.set("MessagingServiceSid", messagingServiceSid);
  else form.set("From", from!);
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(accountSid + ":" + authToken).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: form
  });
  if (!response.ok) {
    // Do not include Twilio's response body: it can contain phone numbers or account details.
    throw new Error(`El proveedor SMS rechazó el envío (HTTP ${response.status}).`);
  }
  const result = await response.json() as { sid?: string; status?: string };
  return { sent: true, sid: result.sid ?? null, status: result.status ?? "accepted" };
}
