import { asc, eq, isNull, or } from "drizzle-orm";
import { db, cannedResponses, knowledgeArticles, type AiWebsiteConfig } from "@support/db";

const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const FALLBACK_GEMINI_MODELS = ["gemini-3.8-flash", "gemini-4-hydrogen"];

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: { code?: number; message?: string; status?: string };
}

async function requestGeminiModel({
  model,
  apiKey,
  systemPrompt,
  userPrompt,
  temperature,
  jsonMode,
}: {
  model: string;
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  jsonMode: boolean;
}): Promise<{ ok: boolean; status: number; data: GeminiResponse }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature,
        maxOutputTokens: 1024,
        ...(jsonMode ? { responseMimeType: "application/json" } : {}),
      },
    }),
    signal: AbortSignal.timeout(20000),
  });

  const data = (await res.json()) as GeminiResponse;
  return { ok: res.ok, status: res.status, data };
}

export async function callGemini({
  systemPrompt,
  userPrompt,
  temperature = 0.35,
  jsonMode = false,
}: {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  jsonMode?: boolean;
}): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const candidates = process.env.GEMINI_MODEL
    ? [process.env.GEMINI_MODEL]
    : [DEFAULT_GEMINI_MODEL, ...FALLBACK_GEMINI_MODELS];

  let lastError = "Gemini request failed.";
  for (const model of candidates) {
    const { ok, status, data } = await requestGeminiModel({
      model,
      apiKey,
      systemPrompt,
      userPrompt,
      temperature,
      jsonMode,
    });

    if (ok) {
      const text =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? "")
          .join("")
          .trim() ?? "";

      if (!text) {
        throw new Error("Gemini returned an empty response.");
      }
      return text;
    }

    lastError = data.error?.message || `Gemini API error (${status})`;
    // Retry next fallback model only if this model is unavailable/not found
    if (status !== 404) {
      throw new Error(lastError);
    }
  }

  throw new Error(lastError);
}

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "you", "your", "are", "was",
  "have", "has", "had", "not", "but", "can", "from", "they", "will", "what",
  "when", "where", "which", "how", "who", "why", "all", "any", "our", "out",
  "about", "into", "please", "help", "thanks", "thank", "hello",
]);

function selectRelevantArticles<T extends { title: string; content: string }>(
  articles: T[],
  queryText?: string,
  limit = 10
): T[] {
  if (articles.length <= limit || !queryText?.trim()) {
    return articles.slice(0, limit);
  }
  const terms = Array.from(
    new Set(
      queryText
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
    )
  );
  if (terms.length === 0) return articles.slice(0, limit);

  const scored = articles.map((a, idx) => {
    const titleLower = a.title.toLowerCase();
    const contentLower = a.content.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (titleLower.includes(t)) score += 3;
      if (contentLower.includes(t)) score += 1;
    }
    return { a, score, idx };
  });

  scored.sort((x, y) => y.score - x.score || x.idx - y.idx);
  return scored.slice(0, limit).map((s) => s.a);
}

export async function buildKnowledgeContext(
  websiteId: string,
  queryText?: string
): Promise<string> {
  const [articles, macros] = await Promise.all([
    db
      .select({
        title: knowledgeArticles.title,
        content: knowledgeArticles.content,
        isActive: knowledgeArticles.isActive,
      })
      .from(knowledgeArticles)
      .where(
        or(
          eq(knowledgeArticles.websiteId, websiteId),
          isNull(knowledgeArticles.websiteId)
        )
      )
      .orderBy(asc(knowledgeArticles.title)),
    db
      .select({
        title: cannedResponses.title,
        content: cannedResponses.content,
      })
      .from(cannedResponses)
      .where(
        or(
          eq(cannedResponses.websiteId, websiteId),
          isNull(cannedResponses.websiteId)
        )
      )
      .orderBy(asc(cannedResponses.title)),
  ]);

  const activeArticles = selectRelevantArticles(
    articles.filter((a) => a.isActive),
    queryText,
    10
  );
  const sections: string[] = [];

  if (activeArticles.length > 0) {
    sections.push(
      "### Company Knowledge Base\n" +
        activeArticles
          .map((a) => `- **${a.title}**:\n${a.content.slice(0, 4000)}`)
          .join("\n\n")
    );
  }

  if (macros.length > 0) {
    sections.push(
      "### Standard Support Macros\n" +
        macros.map((m) => `- **${m.title}**: ${m.content}`).join("\n")
    );
  }

  return sections.join("\n\n");
}

export interface AiChatResult {
  reply: string;
  shouldHandoff: boolean;
  needsMoreDetails?: boolean;
  handoffReason?:
    | "explicit_request"
    | "low_confidence"
    | "negative_sentiment"
    | "max_turns";
  handoffSummary?: string;
}

export async function generateChatAiResponse({
  websiteName,
  websiteDomain,
  supportEmail,
  aiConfig,
  websiteId,
  contactName,
  contactEmail,
  history,
  aiTurnsSoFar,
}: {
  websiteName: string;
  websiteDomain: string;
  supportEmail: string;
  aiConfig: AiWebsiteConfig;
  websiteId: string;
  contactName: string | null;
  contactEmail: string | null;
  history: Array<{ senderType: string; bodyText: string }>;
  aiTurnsSoFar: number;
}): Promise<AiChatResult> {
  const maxTurns = aiConfig.maxTurnsBeforeHandoff || 5;
  if (aiTurnsSoFar >= maxTurns) {
    return {
      reply:
        "I'm going to pass you over to a member of our support team now so they can help you directly.",
      shouldHandoff: true,
      needsMoreDetails: false,
      handoffReason: "max_turns",
      handoffSummary: `Reached max AI turns (${maxTurns}).`,
    };
  }

  const customerQuery = history
    .filter((m) => m.senderType === "contact")
    .map((m) => m.bodyText)
    .join(" ");
  const kb = await buildKnowledgeContext(websiteId, customerQuery);

  const systemPrompt = [
    `You are "${aiConfig.personaName || "Support Assistant"}", the live chat AI assistant for ${websiteName} (${websiteDomain}, support email: ${supportEmail}).`,
    aiConfig.systemInstructions
      ? `Brand & Support Instructions:\n${aiConfig.systemInstructions}`
      : "",
    kb || "No additional knowledge base articles have been configured yet.",
    `Rules:
1. Only answer using the brand instructions, knowledge base, and conversation context. Never invent order numbers, prices, delivery dates, or policies you don't know.
2. Keep live chat replies warm, clear, and concise (1-3 short paragraphs).
3. If the customer explicitly asks to speak to a human/agent, is upset/angry, or asks a question you cannot confidently answer from the knowledge base (e.g. account-specific order lookup, bespoke refund, technical issue), set "shouldHandoff": true and provide a short "handoffSummary".
4. When "shouldHandoff" is true, check whether the customer has already explained what they specifically need help with:
   - If they HAVE NOT explained their specific question/issue yet (e.g., they only said "speak to a human", "agent please", "need help"), set "needsMoreDetails": true and ask them to briefly share what they need help with while you try to reach an agent.
   - If they HAVE already explained their issue, set "needsMoreDetails": false and let them know you're connecting them to a team member.
5. Always respond in valid JSON matching:
{
  "reply": "string",
  "shouldHandoff": boolean,
  "needsMoreDetails": boolean,
  "handoffReason": "explicit_request" | "low_confidence" | "negative_sentiment" | null,
  "handoffSummary": "string or null"
}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const transcript = history
    .slice(-14)
    .map((m) => {
      const who =
        m.senderType === "contact"
          ? contactName || contactEmail || "Customer"
          : m.senderType === "ai"
          ? aiConfig.personaName || "AI"
          : "Agent";
      return `${who}: ${m.bodyText}`;
    })
    .join("\n");

  const userPrompt = `Customer: ${contactName || "Visitor"}${
    contactEmail ? ` (${contactEmail})` : ""
  }\n\nConversation:\n${transcript}\n\nRespond to the latest customer message in JSON.`;

  const raw = await callGemini({
    systemPrompt,
    userPrompt,
    temperature: 0.3,
    jsonMode: true,
  });

  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: {
    reply?: string;
    shouldHandoff?: boolean;
    needsMoreDetails?: boolean;
    handoffReason?: "explicit_request" | "low_confidence" | "negative_sentiment" | null;
    handoffSummary?: string | null;
  } = {};

  try {
    parsed = JSON.parse(cleaned) as typeof parsed;
  } catch {
    parsed = { reply: cleaned, shouldHandoff: false };
  }

  return {
    reply:
      parsed.reply?.trim() ||
      "Thanks for reaching out! Let me connect you with one of our team members.",
    shouldHandoff: Boolean(parsed.shouldHandoff),
    needsMoreDetails: Boolean(parsed.needsMoreDetails),
    handoffReason: parsed.handoffReason ?? undefined,
    handoffSummary: parsed.handoffSummary ?? undefined,
  };
}

export async function generateHandoffTicketSummary({
  websiteName,
  contactName,
  contactEmail,
  history,
}: {
  websiteName: string;
  contactName: string | null;
  contactEmail: string | null;
  history: Array<{ senderType: string; bodyText: string }>;
}): Promise<{ subject: string; summary: string }> {
  const transcript = history
    .slice(-20)
    .map((m) => {
      const who =
        m.senderType === "contact"
          ? contactName || contactEmail || "Customer"
          : m.senderType === "ai"
          ? "AI Assistant"
          : "System";
      return `${who}: ${m.bodyText}`;
    })
    .join("\n");

  try {
    const raw = await callGemini({
      systemPrompt: `You summarize customer support live chats for ${websiteName} into an email support ticket.
Return valid JSON:
{
  "subject": "Short 4-8 word email subject describing the customer's request",
  "summary": "2-4 sentence clear summary of what the customer needs, any order/account details provided, and what action the support team should take."
}`,
      userPrompt: `Customer: ${contactName || "Visitor"}${
        contactEmail ? ` <${contactEmail}>` : ""
      }\n\nChat Transcript:\n${transcript}`,
      temperature: 0.2,
      jsonMode: true,
    });

    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned) as { subject?: string; summary?: string };
    return {
      subject: parsed.subject?.trim() || "Live Chat Follow-up",
      summary:
        parsed.summary?.trim() ||
        "Customer requested a human agent during live chat. See transcript below.",
    };
  } catch {
    const customerLines = history
      .filter((m) => m.senderType === "contact")
      .map((m) => m.bodyText)
      .join(" | ");
    return {
      subject: "Live Chat Follow-up",
      summary: customerLines
        ? `Customer inquiry: ${customerLines.slice(0, 300)}`
        : "Customer requested a human agent during live chat.",
    };
  }
}

export async function generateEmailDraft({
  websiteName,
  websiteDomain,
  supportEmail,
  aiConfig,
  websiteId,
  contactName,
  contactEmail,
  contactNotes,
  subject,
  history,
  instruction,
  agentName,
}: {
  websiteName: string;
  websiteDomain: string;
  supportEmail: string;
  aiConfig: AiWebsiteConfig;
  websiteId: string;
  contactName: string | null;
  contactEmail: string | null;
  contactNotes: string | null;
  subject: string | null;
  history: Array<{ senderType: string; bodyText: string; isInternalNote?: boolean }>;
  instruction?: string;
  agentName?: string;
}): Promise<{ draftText: string; draftHtml: string }> {
  const customerQuery = `${subject ?? ""} ${history
    .filter((m) => m.senderType === "contact")
    .map((m) => m.bodyText)
    .join(" ")}`;
  const kb = await buildKnowledgeContext(websiteId, customerQuery);

  const systemPrompt = [
    `You are an expert customer support email drafting assistant for ${websiteName} (${websiteDomain}, support email: ${supportEmail}).`,
    aiConfig.systemInstructions
      ? `Brand & Support Instructions:\n${aiConfig.systemInstructions}`
      : "",
    kb || "",
    `Rules:
1. Draft a clear, polite, helpful email reply on behalf of ${agentName || "the support team"}.
2. Use the Knowledge Base and conversation history. Never invent facts, tracking numbers, or policies you don't know; if something needs checking, use a clear placeholder like [insert order status].
3. Do NOT include a Subject line and do NOT include an email signature block at the end (the agent's signature is appended automatically).
4. Return plain email body text with clean paragraphs.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const transcript = history
    .filter((m) => !m.isInternalNote)
    .slice(-10)
    .map((m) => {
      const who = m.senderType === "contact" ? contactName || contactEmail || "Customer" : "Support";
      return `--- ${who} ---\n${m.bodyText.slice(0, 1500)}`;
    })
    .join("\n\n");

  const userPrompt = [
    `Customer: ${contactName || "Customer"}${contactEmail ? ` <${contactEmail}>` : ""}`,
    contactNotes ? `Internal Customer Notes: ${contactNotes}` : "",
    subject ? `Email Subject: ${subject}` : "",
    instruction?.trim() ? `Agent's Guidance for this Draft: ${instruction.trim()}` : "",
    `Thread:\n${transcript}`,
    `Write the email reply body now:`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const draftText = await callGemini({
    systemPrompt,
    userPrompt,
    temperature: 0.4,
    jsonMode: false,
  });

  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const draftHtml = draftText
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br>")}</p>`)
    .join("");

  return { draftText, draftHtml };
}
