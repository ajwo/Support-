import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db, contacts, conversations, messages, websites } from "@support/db";
import { getCurrentUser } from "@/lib/auth";
import { generateEmailDraft, isGeminiConfigured } from "@/lib/ai";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isGeminiConfigured()) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is not set in environment variables." },
        { status: 400 }
      );
    }

    const { id } = await context.params;
    const body = (await req.json().catch(() => ({}))) as {
      instruction?: string;
    };

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, id))
      .limit(1);

    if (!conv) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    const [[site], [contact], history] = await Promise.all([
      db.select().from(websites).where(eq(websites.id, conv.websiteId)).limit(1),
      db.select().from(contacts).where(eq(contacts.id, conv.contactId)).limit(1),
      db
        .select({
          senderType: messages.senderType,
          bodyText: messages.bodyText,
          isInternalNote: messages.isInternalNote,
        })
        .from(messages)
        .where(eq(messages.conversationId, conv.id))
        .orderBy(asc(messages.createdAt)),
    ]);

    if (!site || !contact) {
      return NextResponse.json({ error: "Missing website or contact" }, { status: 404 });
    }

    const result = await generateEmailDraft({
      websiteName: site.name,
      websiteDomain: site.domain,
      supportEmail: site.supportEmail,
      aiConfig: site.aiConfig,
      websiteId: site.id,
      contactName: contact.name,
      contactEmail: contact.email,
      contactNotes: contact.notes,
      subject: conv.subject,
      history,
      instruction: body.instruction,
      agentName: currentUser.chatName || currentUser.name,
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error("POST /api/conversations/[id]/ai-draft error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to generate AI draft",
      },
      { status: 500 }
    );
  }
}
