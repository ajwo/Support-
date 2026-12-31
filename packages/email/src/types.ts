export type EmailProviderName = "resend" | "postmark";

export interface OutboundAttachment {
  filename: string;
  contentBase64: string;
  contentType?: string;
}

export interface OutboundEmailInput {
  from: string;
  to: string[];
  cc?: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string;
  references?: string[];
  headers?: Record<string, string>;
  attachments?: OutboundAttachment[];
}

export interface OutboundEmailResult {
  provider: EmailProviderName;
  providerMessageId: string;
  rfcMessageId?: string;
}

export interface InboundAttachment {
  filename: string;
  contentType: string;
  contentBase64?: string;
  size: number;
}

export interface NormalizedInboundEmail {
  provider: EmailProviderName;
  fromEmail: string;
  fromName?: string;
  toEmails: string[];
  subject: string;
  textBody: string;
  strippedReplyText: string;
  htmlBody?: string;
  messageId?: string;
  inReplyTo?: string;
  references: string[];
  attachments: InboundAttachment[];
}

export interface EmailTransport {
  readonly provider: EmailProviderName;
  send(input: OutboundEmailInput): Promise<OutboundEmailResult>;
  parseInboundWebhook(
    payload: unknown,
    headers?: Record<string, string | undefined>
  ): Promise<NormalizedInboundEmail>;
}
