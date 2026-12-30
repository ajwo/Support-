import { PostmarkTransport } from "./postmark";
import { ResendTransport } from "./resend";
import type { EmailProviderName, EmailTransport } from "./types";

export * from "./types";
export { ResendTransport, stripQuotedReply } from "./resend";
export { PostmarkTransport } from "./postmark";

export function getEmailTransport(override?: string | null): EmailTransport {
  const selected = (override ?? process.env.EMAIL_PROVIDER ?? "resend") as EmailProviderName;
  if (selected === "postmark") {
    return new PostmarkTransport();
  }
  return new ResendTransport();
}
