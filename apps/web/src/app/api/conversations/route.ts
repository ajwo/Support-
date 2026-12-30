import { NextRequest, NextResponse } from "next/server";
import { db, conversations } from "@support/db";
import { and, desc, eq, isNull } from "drizzle-orm";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const websiteId = searchParams.get("websiteId");
    const status = searchParams.get("status");
    const channel = searchParams.get("channel");
    const unassigned = searchParams.get("unassigned") === "true";

    const conditions = [];
    if (websiteId) conditions.push(eq(conversations.websiteId, websiteId));
    if (status) conditions.push(eq(conversations.status, status as "open" | "pending" | "resolved" | "closed"));
    if (channel) conditions.push(eq(conversations.channel, channel as "web_chat" | "email"));
    if (unassigned) conditions.push(isNull(conversations.assignedAgentId));

    const rows = await db.query.conversations.findMany({
      where: conditions.length ? and(...conditions) : undefined,
      orderBy: [desc(conversations.lastMessageAt)],
      limit: 50,
      with: {
        website: true,
        contact: true,
        assignedAgent: true,
        conversationTags: {
          with: { tag: true },
        },
      },
    });

    return NextResponse.json({ conversations: rows });
  } catch (error) {
    console.error("GET /api/conversations error:", error);
    return NextResponse.json({ error: "Failed to load conversations" }, { status: 500 });
  }
}
