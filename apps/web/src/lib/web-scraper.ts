const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
  "metadata.google.internal",
  "169.254.169.254",
]);

export function validatePublicUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (BLOCKED_HOSTNAMES.has(host)) return null;
    if (
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&rsquo;|&lsquo;|&#39;|&apos;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&ndash;/gi, "-")
    .replace(/&mdash;/gi, "—")
    .replace(/&pound;/gi, "£")
    .replace(/&euro;/gi, "€")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
}

export function extractPageContent(
  html: string,
  pageUrl: string
): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const rawTitle =
    decodeHtmlEntities((titleMatch?.[1] ?? h1Match?.[1] ?? "").replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim() || new URL(pageUrl).pathname || pageUrl;

  const cleanedHtml = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<aside[\s\S]*?<\/aside>/gi, " ");

  const withNewlines = cleanedHtml
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|h[1-6]|li|tr|blockquote)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ");

  const text = decodeHtmlEntities(withNewlines)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 12000);

  return {
    title: rawTitle.slice(0, 160),
    text,
  };
}

function extractLocUrls(xml: string): string[] {
  const urls: string[] = [];
  const regex = /<loc[^>]*>([\s\S]*?)<\/loc>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const loc = decodeHtmlEntities(match[1]).trim();
    if (loc) urls.push(loc);
  }
  return urls;
}

export async function fetchAndExpandUrls(
  inputUrls: string[],
  maxPages = 20
): Promise<{
  pages: Array<{ url: string; title: string; text: string }>;
  skipped: Array<{ url: string; reason: string }>;
}> {
  const queue: string[] = [];
  const visited = new Set<string>();
  const pages: Array<{ url: string; title: string; text: string }> = [];
  const skipped: Array<{ url: string; reason: string }> = [];

  for (const raw of inputUrls) {
    const valid = validatePublicUrl(raw);
    if (!valid) {
      if (raw.trim()) skipped.push({ url: raw.trim(), reason: "Invalid or private URL" });
      continue;
    }
    queue.push(valid.toString());
  }

  while (queue.length > 0 && pages.length < maxPages) {
    const currentUrl = queue.shift()!;
    if (visited.has(currentUrl)) continue;
    visited.add(currentUrl);

    try {
      const res = await fetch(currentUrl, {
        headers: {
          "User-Agent": "EmfinLoop-KnowledgeBot/1.0 (+https://emfin.co.uk)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        skipped.push({ url: currentUrl, reason: `HTTP ${res.status}` });
        continue;
      }

      const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
      const body = await res.text();

      const looksLikeSitemap =
        currentUrl.toLowerCase().endsWith(".xml") ||
        contentType.includes("xml") ||
        /<(urlset|sitemapindex)\b/i.test(body.slice(0, 1000));

      if (looksLikeSitemap) {
        const locs = extractLocUrls(body);
        if (locs.length === 0) {
          skipped.push({ url: currentUrl, reason: "Empty sitemap" });
          continue;
        }
        for (const loc of locs) {
          if (queue.length >= maxPages * 3) break;
          const validLoc = validatePublicUrl(loc);
          if (validLoc && !visited.has(validLoc.toString())) {
            queue.push(validLoc.toString());
          }
        }
        continue;
      }

      if (!contentType.includes("html") && !contentType.includes("text/plain")) {
        skipped.push({ url: currentUrl, reason: `Unsupported type (${contentType || "unknown"})` });
        continue;
      }

      const { title, text } = extractPageContent(body, currentUrl);
      if (text.length < 80) {
        skipped.push({ url: currentUrl, reason: "Too little readable text" });
        continue;
      }

      pages.push({ url: currentUrl, title, text });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Fetch failed";
      skipped.push({ url: currentUrl, reason: msg });
    }
  }

  return { pages, skipped };
}
