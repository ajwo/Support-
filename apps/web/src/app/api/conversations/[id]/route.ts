import { NextRequest, NextResponse } from "next/server";
import { db, conversations, users } from "@support/db";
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
      ragStatus?: "green" | "amber" | "red" | null;
      assignedAgentId?: string | null;
      aiActive?: boolean;
    };

    const now = new Date();
    const updates: Record<string, unknown> = { updatedAt: now };
    if (body.status) {
      updates.status = body.status;
      if (body.status === "resolved" || body.status === "closed") {
        updates.resolvedAt = now;
      }
    }
    if (body.priority) {
      updates.priority = body.priority;
    }
    if (body.ragStatus !== undefined) {
      updates.ragStatus =
        body.ragStatus === "green" ||
        body.ragStatus === "amber" ||
        body.ragStatus === "red"
          ? body.ragStatus
          : null;
    }
    if (body.assignedAgentId !== undefined) {
      updates.assignedAgentId = body.assignedAgentId || null;
    }
    if (body.aiActive !== undefined) {
      updates.aiActive = Boolean(body.aiActive);
    }

    const [updated] = await db
      .update(conversations)
      .set(updates)
      .where(eq(conversations.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    let assignedAgent: { id: string; name: string } | null | undefined = undefined;
    if (body.assignedAgentId !== undefined) {
      if (updated.assignedAgentId) {
        const [u] = await db
          .select({ id: users.id, name: users.chatName, rawName: users.name })
          .from(users)
          .where(eq(users.id, updated.assignedAgentId))
          .limit(1);
        assignedAgent = u ? { id: u.id, name: u.name || u.rawName } : null;
      } else {
        assignedAgent = null;
      }
    }

    realtimeHub.broadcastToConversation(id, {
      type: "conversation:updated",
      conversationId: id,
      status: updated.status,
      ...(body.ragStatus !== undefined
        ? {
            ragStatus:
              (updated.ragStatus as "green" | "amber" | "red" | null) ?? null,
          }
        : {}),
      ...(assignedAgent !== undefined ? { assignedAgent } : {}),
      ...(body.aiActive !== undefined ? { aiActive: updated.aiActive } : {}),
    });

    return NextResponse.json({ conversation: updated, assignedAgent });
  } catch (error) {
    console.error("PATCH /api/conversations/[id] error:", error);
    return NextResponse.json({ error: "Failed to update conversation" }, { status: 500 });
  }
}
