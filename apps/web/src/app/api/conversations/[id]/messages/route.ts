import { NextRequest, NextResponse } from "next/server";
import { db, conversations, messages } from "@support/db";
import { asc, eq } from "drizzle-orm";
import { realtimeHub } from "@/lib/realtime";
import { getCurrentUser } from "@/lib/auth";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(asc(messages.createdAt));

    return NextResponse.json({ messages: rows });
  } catch (error) {
    console.error("GET /api/conversations/[id]/messages error:", error);
    return NextResponse.json({ error: "Failed to load messages" }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    const { id } = await context.params;
    const body = (await req.json()) as {
      bodyText?: string;
      isInternalNote?: boolean;
      senderId?: string;
    };

    if (!body.bodyText?.trim()) {
      return NextResponse.json({ error: "bodyText is required" }, { status: 400 });
    }

    const senderId = currentUser?.id ?? body.senderId ?? null;
    const senderName = currentUser ? currentUser.chatName || currentUser.name : "Agent";

    const [created] = await db
      .insert(messages)
      .values({
        conversationId: id,
        senderType: "agent",
        senderId,
        bodyText: body.bodyText.trim(),
        isInternalNote: Boolean(body.isInternalNote),
      })
      .returning();

    const now = new Date();
    await db
      .update(conversations)
      .set({
        lastMessageAt: now,
        updatedAt: now,
      })
      .where(eq(conversations.id, id));

    const event = {
      type: "message:new" as const,
      conversationId: id,
      message: {
        id: created.id,
        senderType: created.senderType,
        senderName,
        bodyText: created.bodyText,
        isInternalNote: created.isInternalNote,
        createdAt: created.createdAt.toISOString(),
      },
    };

    if (created.isInternalNote) {
      realtimeHub.broadcastToAgents(event);
    } else {
      realtimeHub.broadcastToConversation(id, event);
    }

    return NextResponse.json({ message: { ...created, senderName } }, { status: 201 });
  } catch (error) {
    console.error("POST /api/conversations/[id]/messages error:", error);
    return NextResponse.json({ error: "Failed to send message" }, { status: 500 });
  }
}
