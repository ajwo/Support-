import type {
  EmailTransport,
  NormalizedInboundEmail,
  OutboundEmailInput,
  OutboundEmailResult,
} from "./types";

/**
 * Postmark transport adapter (ready for peak failover or per-website routing).
 * Uses Postmark's REST API and native StrippedTextReply inbound webhook field.
 */
export class PostmarkTransport implements EmailTransport {
  readonly provider = "postmark" as const;
  private serverToken: string;

  constructor(serverToken = process.env.POSTMARK_SERVER_TOKEN ?? "") {
    this.serverToken = serverToken;
  }

  async send(input: OutboundEmailInput): Promise<OutboundEmailResult> {
    if (!this.serverToken) {
      throw new Error("POSTMARK_SERVER_TOKEN is not configured");
    }

    const headers: Array<{ Name: string; Value: string }> = [];
    if (input.inReplyTo) headers.push({ Name: "In-Reply-To", Value: input.inReplyTo });
    if (input.references?.length) {
      headers.push({ Name: "References", Value: input.references.join(" ") });
    }
    for (const [Name, Value] of Object.entries(input.headers ?? {})) {
      headers.push({ Name, Value });
    }

    const res = await fetch("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Postmark-Server-Token": this.serverToken,
      },
      body: JSON.stringify({
        From: input.from,
        To: input.to.join(", "),
        ...(input.cc && input.cc.length > 0 ? { Cc: input.cc.join(", ") } : {}),
        ReplyTo: input.replyTo,
        Subject: input.subject,
        TextBody: input.text,
        HtmlBody: input.html,
        Headers: headers,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Postmark send failed (${res.status}): ${body}`);
    }

    const data = (await res.json()) as { MessageID: string };
    return {
      provider: "postmark",
      providerMessageId: data.MessageID,
    };
  }

  async parseInboundWebhook(payload: unknown): Promise<NormalizedInboundEmail> {
    const raw = payload as Record<string, unknown>;
    const fromFull = (raw.FromFull as { Email?: string; Name?: string } | undefined) ?? {};
    const headerList = (raw.Headers as Array<{ Name: string; Value: string }> | undefined) ?? [];
    const findHeader = (name: string) =>
      headerList.find((h) => h.Name.toLowerCase() === name.toLowerCase())?.Value;

    const textBody = String(raw.TextBody ?? "");
    const strippedReplyText = String(raw.StrippedTextReply ?? textBody).trim();
    const refs = findHeader("References") ?? "";

    return {
      provider: "postmark",
      fromEmail: (fromFull.Email ?? String(raw.From ?? "")).trim().toLowerCase(),
      fromName: fromFull.Name || undefined,
      toEmails: [String(raw.To ?? "")].filter(Boolean),
      subject: String(raw.Subject ?? "(No subject)"),
      textBody,
      strippedReplyText,
      htmlBody: raw.HtmlBody ? String(raw.HtmlBody) : undefined,
      messageId: findHeader("Message-ID") ?? (raw.MessageID ? String(raw.MessageID) : undefined),
      inReplyTo: findHeader("In-Reply-To"),
      references: refs ? refs.split(/\s+/).filter(Boolean) : [],
      attachments: [],
    };
  }
}
