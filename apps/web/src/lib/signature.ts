import { sanitizeRichHtml } from "@/lib/sanitize";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function signatureToPlainText(raw: string): string {
  if (!raw) return "";
  if (!/<[a-z][\s\S]*>/i.test(raw)) {
    return raw.trim();
  }
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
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

export function formatSignatureForEmail(
  rawSignature: string | null | undefined,
  fallbackText: string
): { html: string; text: string } {
  const trimmed = rawSignature?.trim();
  if (!trimmed) {
    return {
      text: fallbackText,
      html: escapeHtml(fallbackText).replace(/\r?\n/g, "<br />"),
    };
  }

  if (/<[a-z][\s\S]*>/i.test(trimmed)) {
    const cleanHtml = sanitizeRichHtml(trimmed);
    const plain = signatureToPlainText(cleanHtml);
    if (!plain) {
      return {
        text: fallbackText,
        html: escapeHtml(fallbackText).replace(/\r?\n/g, "<br />"),
      };
    }
    return { html: cleanHtml, text: plain };
  }

  return {
    text: trimmed,
    html: escapeHtml(trimmed).replace(/\r?\n/g, "<br />"),
  };
}
