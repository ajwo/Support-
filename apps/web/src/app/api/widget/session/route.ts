import { NextRequest, NextResponse } from "next/server";
import { db, contacts, conversations, messages, websites } from "@support/db";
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

export async function POST(req: NextRequest) {
  try {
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

        return NextResponse.json(
          {
            conversationId: existing.id,
            messages: msgRows
              .filter((m) => !m.isInternalNote)
              .map((m) => ({
                id: m.id,
                senderType: m.senderType,
                bodyText: m.bodyText,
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
        if (body.visitorName?.trim() && foundContact.name !== body.visitorName.trim()) {
          await db
            .update(contacts)
            .set({ name: body.visitorName.trim(), lastSeenAt: new Date() })
            .where(eq(contacts.id, foundContact.id));
        }
      } else {
        const [createdContact] = await db
          .insert(contacts)
          .values({
            email: cleanEmail,
            name: body.visitorName?.trim() || null,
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
          customAttributes: body.pageUrl ? { lastPageUrl: body.pageUrl } : {},
        })
        .returning();
      contactId = createdContact.id;
    }

    const [createdConv] = await db
      .insert(conversations)
      .values({
        websiteId: site.id,
        contactId,
        channel: "web_chat",
        status: "open",
        priority: "normal",
        aiActive: false,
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
        },
        contact: {
          id: contact.id,
          name: contact.name,
          email: contact.email,
          isStarred: contact.isStarred,
          hasWarning: contact.hasWarning,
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
