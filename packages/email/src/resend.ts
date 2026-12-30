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
      replyTo: input.replyTo,
      subject: input.subject,
      text: input.text,
      html: input.html,
      headers,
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
    const fromRaw = String(raw.from ?? "");
    const match = fromRaw.match(/^(?:"?([^"]*)"?\s)?<?([^<>]+@[^<>]+)>?$/);
    const fromName = match?.[1]?.trim() || undefined;
    const fromEmail = (match?.[2] ?? fromRaw).trim().toLowerCase();

    const toRawList = Array.isArray(raw.to) ? raw.to.map(String) : [String(raw.to ?? "")];
    const toEmails = toRawList
      .map((entry) => {
        const m = entry.match(/<([^<>]+@[^<>]+)>/);
        return (m?.[1] ?? entry).trim().toLowerCase();
      })
      .filter(Boolean);

    const headersObj = (raw.headers as Record<string, string> | undefined) ?? {};
    const referencesRaw = headersObj["references"] ?? headersObj["References"] ?? "";

    return {
      provider: "resend",
      fromEmail,
      fromName,
      toEmails,
      subject: String(raw.subject ?? "(No subject)"),
      textBody,
      strippedReplyText: stripQuotedReply(textBody),
      htmlBody: raw.html ? String(raw.html) : undefined,
      messageId: headersObj["message-id"] ?? headersObj["Message-ID"] ?? (raw.message_id ? String(raw.message_id) : undefined),
      inReplyTo: headersObj["in-reply-to"] ?? headersObj["In-Reply-To"],
      references: referencesRaw ? referencesRaw.split(/\s+/).filter(Boolean) : [],
      attachments: [],
    };
  }
}
