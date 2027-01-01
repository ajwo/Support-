import { Resend } from "resend";
import type {
  EmailTransport,
  NormalizedInboundEmail,
  OutboundEmailInput,
  OutboundEmailResult,
} from "./types";

/**
 * Strips common quoted reply blocks (e.g. "On Tue, ... wrote:", "> quoted lines")
 * so the agent inbox displays only the customer's new message cleanly.
 */
export function stripQuotedReply(text: string): string {
  const lines = text.split(/\r?\n/);
  const kept: string[] = [];

  for (const line of lines) {
    if (/^On .+ wrote:\s*$/i.test(line.trim())) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(line.trim())) break;
    if (/^From:\s+.+/i.test(line.trim()) && kept.length > 0) break;
    if (line.trim().startsWith(">")) continue;
    kept.push(line);
  }

  return kept.join("\n").trim() || text.trim();
}

export class ResendTransport implements EmailTransport {
  readonly provider = "resend" as const;
  private apiKey: string;
  private client: Resend | null = null;

  constructor(apiKey = process.env.RESEND_API_KEY ?? "") {
    this.apiKey = apiKey;
  }

  private getClient(): Resend {
    if (!this.apiKey) {
      throw new Error("RESEND_API_KEY is not configured");
    }
    if (!this.client) {
      this.client = new Resend(this.apiKey);
    }
    return this.client;
  }

  async send(input: OutboundEmailInput): Promise<OutboundEmailResult> {
    const headers: Record<string, string> = { ...(input.headers ?? {}) };
    if (input.inReplyTo) headers["In-Reply-To"] = input.inReplyTo;
    if (input.references?.length) headers["References"] = input.references.join(" ");

    const { data, error } = await this.getClient().emails.send({
      from: input.from,
      to: input.to,
      cc: input.cc && input.cc.length > 0 ? input.cc : undefined,
      replyTo: input.replyTo,
      subject: input.subject,
      text: input.text,
      html: input.html,
      headers,
      attachments: input.attachments?.map((att) => ({
        filename: att.filename,
        content: Buffer.from(att.contentBase64, "base64"),
        contentType: att.contentType,
      })),
    });

    if (error || !data) {
      throw new Error(`Resend send failed: ${error?.message ?? "Unknown error"}`);
    }

    return {
      provider: "resend",
      providerMessageId: data.id,
    };
  }

  async parseInboundWebhook(payload: unknown): Promise<NormalizedInboundEmail> {
    const raw = (payload as { data?: Record<string, unknown> })?.data ?? (payload as Record<string, unknown>);
    const textBody = String(raw.text ?? "");

    const rawHeaders = (raw.headers as Record<string, string> | undefined) ?? {};
    const headersObj: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawHeaders)) {
      if (typeof v === "string") {
        headersObj[k.toLowerCase()] = v;
      }
    }

    const fromRaw = String(headersObj["from"] || raw.from || "");
    const match = fromRaw.match(/^(?:"?([^"]*)"?\s*)?<([^<>]+@[^<>]+)>$/);
    const fromName = match?.[1]?.trim().replace(/^"|"$/g, "") || undefined;
    const fromEmail = (match?.[2] ?? String(raw.from ?? fromRaw)).trim().toLowerCase();

    const rawRecipients: string[] = [];
    const pushRaw = (val: unknown) => {
      if (Array.isArray(val)) {
        for (const item of val) pushRaw(item);
      } else if (typeof val === "string" && val.trim()) {
        for (const part of val.split(",")) {
          if (part.trim()) rawRecipients.push(part.trim());
        }
      }
    };
    pushRaw(raw.to);
    pushRaw(raw.cc);
    pushRaw(headersObj["to"]);
    pushRaw(headersObj["delivered-to"]);
    pushRaw(headersObj["x-original-to"]);
    pushRaw(headersObj["x-forwarded-to"]);

    const toEmails = Array.from(
      new Set(
        rawRecipients
          .map((entry) => {
            const m = entry.match(/<([^<>]+@[^<>]+)>/);
            return (m?.[1] ?? entry).trim().toLowerCase();
          })
          .filter((e) => e.includes("@"))
      )
    );

    const referencesRaw = headersObj["references"] ?? "";

    return {
      provider: "resend",
      fromEmail,
      fromName,
      toEmails,
      subject: String(raw.subject ?? "(No subject)"),
      textBody,
      strippedReplyText: stripQuotedReply(textBody),
      htmlBody: raw.html ? String(raw.html) : undefined,
      messageId: headersObj["message-id"] ?? (raw.message_id ? String(raw.message_id) : undefined),
      inReplyTo: headersObj["in-reply-to"],
      references: referencesRaw ? referencesRaw.split(/\s+/).filter(Boolean) : [],
      attachments: [],
    };
  }
}
