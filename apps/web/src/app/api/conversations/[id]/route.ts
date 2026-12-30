import { NextRequest, NextResponse } from "next/server";
import { db, conversations } from "@support/db";
import { eq } from "drizzle-orm";
import { realtimeHub } from "@/lib/realtime";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      status?: "open" | "pending" | "resolved" | "closed";
      priority?: "low" | "normal" | "high" | "urgent";
    };

    const now = new Date();
    const updates: Record<string, unknown> = { updatedAt: now };
    if (body.status) {
      updates.status = body.status;
      if (body.status === "resolved") updates.resolvedAt = now;
    }
    if (body.priority) {
      updates.priority = body.priority;
    }

    const [updated] = await db
      .update(conversations)
      .set(updates)
      .where(eq(conversations.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    realtimeHub.broadcastToConversation(id, {
      type: "conversation:updated",
      conversationId: id,
      status: updated.status,
    });

    return NextResponse.json({ conversation: updated });
  } catch (error) {
    console.error("PATCH /api/conversations/[id] error:", error);
    return NextResponse.json({ error: "Failed to update conversation" }, { status: 500 });
  }
}
