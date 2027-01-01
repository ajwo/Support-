import { sanitizeRichHtml } from "@/lib/sanitize";

export const DEFAULT_AUTO_RESPONDER_HTML =
  '<p>Hi {{customer_name}},</p><p>Thanks for contacting <strong>{{website_name}}</strong>! We&rsquo;ve received your email and created support ticket <strong>#{{ticket_number}}</strong>.</p><p>A member of our team will review your message and get back to you as soon as possible. If you have any extra details to add, simply reply to this email.</p><p>Best regards,<br />{{website_name}} Support</p>';

export const AUTO_RESPONDER_VARIABLES = [
  { token: "{{ticket_number}}", label: "Ticket #" },
  { token: "{{customer_name}}", label: "Customer Name" },
  { token: "{{website_name}}", label: "Site Name" },
  { token: "{{support_email}}", label: "Support Email" },
  { token: "{{subject}}", label: "Original Subject" },
] as const;

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&rsquo;|&lsquo;|&#39;|&apos;/gi, "'")
    .replace(/&rdquo;|&ldquo;|&quot;/gi, '"')
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function renderAutoResponderMessage(
  templateHtml: string | null | undefined,
  vars: {
    ticketNumber: number;
    customerName?: string | null;
    websiteName: string;
    supportEmail: string;
    subject?: string | null;
  }
): { html: string; text: string } {
  const baseHtml = templateHtml?.trim() || DEFAULT_AUTO_RESPONDER_HTML;
  const replacements: Record<string, string> = {
    "{{ticket_number}}": String(vars.ticketNumber),
    "{{customer_name}}": vars.customerName?.trim() || "there",
    "{{website_name}}": vars.websiteName,
    "{{support_email}}": vars.supportEmail,
    "{{subject}}": vars.subject?.trim() || "your inquiry",
  };

  let rendered = baseHtml;
  for (const [token, value] of Object.entries(replacements)) {
    const safeVal = escapeHtml(value);
    rendered = rendered.split(token).join(safeVal);
  }

  const cleanHtml = sanitizeRichHtml(rendered);
  const text = htmlToPlainText(cleanHtml);
  return { html: cleanHtml, text };
}
