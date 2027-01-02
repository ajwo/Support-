import { NextRequest, NextResponse } from "next/server";
import { db, contacts, conversations, messages, users, websites } from "@support/db";
import { asc, eq } from "drizzle-orm";
import { realtimeHub } from "@/lib/realtime";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

function detectCountryCode(req: NextRequest): string | null {
  const headerCandidates = [
    req.headers.get("cf-ipcountry"),
    req.headers.get("x-vercel-ip-country"),
    req.headers.get("x-country-code"),
    req.headers.get("x-appengine-country"),
  ];
  for (const h of headerCandidates) {
    const code = h?.trim().toUpperCase();
    if (code && /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1") {
      return code;
    }
  }
  const acceptLang = req.headers.get("accept-language");
  if (acceptLang) {
    const match = acceptLang.match(/[a-z]{2}-([A-Z]{2})\b/);
    if (match?.[1]) return match[1];
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const detectedCountry = detectCountryCode(req);
    const body = (await req.json()) as {
      siteKey?: string;
      conversationId?: string;
      visitorName?: string;
      visitorEmail?: string;
      pageUrl?: string;
    };

    if (!body.siteKey) {
      return NextResponse.json(
        { error: "siteKey is required" },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const [site] = await db
      .select()
      .from(websites)
      .where(eq(websites.siteKey, body.siteKey));

    if (!site) {
      return NextResponse.json(
        { error: "Invalid siteKey" },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    // Resume existing conversation if provided and valid
    if (body.conversationId) {
      const [existing] = await db
        .select()
        .from(conversations)
        .where(eq(conversations.id, body.conversationId));

      if (existing && existing.websiteId === site.id) {
        const msgRows = await db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, existing.id))
          .orderBy(asc(messages.createdAt));

        const dbUsers = await db
          .select({ id: users.id, name: users.name, chatName: users.chatName })
          .from(users);
        const agentMap = new Map(dbUsers.map((u) => [u.id, u.chatName || u.name]));

        return NextResponse.json(
          {
            conversationId: existing.id,
            messages: msgRows
              .filter((m) => !m.isInternalNote)
              .map((m) => ({
                id: m.id,
                senderType: m.senderType,
                senderName:
                  m.senderType === "agent" && m.senderId
                    ? agentMap.get(m.senderId) ?? "Support"
                    : m.senderType === "ai"
                    ? site.aiConfig?.personaName || "Support Assistant"
                    : null,
                bodyText: m.bodyText,
                attachments: m.attachments ?? [],
                createdAt: m.createdAt.toISOString(),
              })),
          },
          { headers: CORS_HEADERS }
        );
      }
    }

    // Create contact & new web_chat conversation
    const cleanEmail = body.visitorEmail?.trim().toLowerCase() || null;
    let contactId: string;

    if (cleanEmail) {
      const [foundContact] = await db
        .select()
        .from(contacts)
        .where(eq(contacts.email, cleanEmail));
      if (foundContact) {
        contactId = foundContact.id;
        const contactUpdates: Record<string, unknown> = { lastSeenAt: new Date() };
        if (body.visitorName?.trim() && foundContact.name !== body.visitorName.trim()) {
          contactUpdates.name = body.visitorName.trim();
        }
        if (detectedCountry && !foundContact.countryCode) {
          contactUpdates.countryCode = detectedCountry;
        }
        await db
          .update(contacts)
          .set(contactUpdates)
          .where(eq(contacts.id, foundContact.id));
      } else {
        const [createdContact] = await db
          .insert(contacts)
          .values({
            email: cleanEmail,
            name: body.visitorName?.trim() || null,
            countryCode: detectedCountry,
            customAttributes: body.pageUrl ? { lastPageUrl: body.pageUrl } : {},
          })
          .returning();
        contactId = createdContact.id;
      }
    } else {
      const [createdContact] = await db
        .insert(contacts)
        .values({
          name: body.visitorName?.trim() || "Website Visitor",
          countryCode: detectedCountry,
          customAttributes: body.pageUrl ? { lastPageUrl: body.pageUrl } : {},
        })
        .returning();
      contactId = createdContact.id;
    }

    const { isGeminiConfigured } = await import("@/lib/ai");
    const [createdConv] = await db
      .insert(conversations)
      .values({
        websiteId: site.id,
        contactId,
        channel: "web_chat",
        status: "open",
        priority: "normal",
        aiActive: Boolean(site.aiConfig?.enabled && isGeminiConfigured()),
        subject: body.pageUrl ? `Chat from ${body.pageUrl}` : `Live Chat on ${site.name}`,
      })
      .returning();

    const [contact] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, contactId));

    realtimeHub.broadcastToAgents({
      type: "conversation:new",
      conversation: {
        id: createdConv.id,
        ticketNumber: createdConv.ticketNumber,
        channel: createdConv.channel,
        status: createdConv.status,
        priority: createdConv.priority,
        aiActive: createdConv.aiActive,
        subject: createdConv.subject,
        lastMessageAt: createdConv.lastMessageAt.toISOString(),
        website: {
          id: site.id,
          name: site.name,
          domain: site.domain,
          supportEmail: site.supportEmail,
          labelName: site.labelName,
          labelColor: site.labelColor,
          iconUrl: site.iconUrl,
        },
        contact: {
          id: contact.id,
          name: contact.name,
          email: contact.email,
          countryCode: contact.countryCode,
          isStarred: contact.isStarred,
          hasWarning: contact.hasWarning,
          notes: contact.notes,
        },
        assignedAgent: null,
        tags: [],
        messages: [],
      },
    });

    return NextResponse.json(
      { conversationId: createdConv.id, messages: [] },
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error) {
    console.error("POST /api/widget/session error:", error);
    return NextResponse.json(
      { error: "Failed to initialize chat session" },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
