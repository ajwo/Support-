import { NextRequest, NextResponse } from "next/server";
import { db, conversationTags, tags } from "@support/db";
import { and, eq, ilike } from "drizzle-orm";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: conversationId } = await context.params;
    const body = (await req.json()) as { name?: string; color?: string };
    const cleanName = body.name?.trim();

    if (!cleanName) {
      return NextResponse.json({ error: "Tag name is required" }, { status: 400 });
    }

    let [tag] = await db
      .select()
      .from(tags)
      .where(ilike(tags.name, cleanName));

    if (!tag) {
      [tag] = await db
        .insert(tags)
        .values({
          name: cleanName,
          color: body.color?.trim() || "#64748b",
        })
        .returning();
    }

    await db
      .insert(conversationTags)
      .values({ conversationId, tagId: tag.id })
      .onConflictDoNothing();

    return NextResponse.json({ tag }, { status: 201 });
  } catch (error) {
    console.error("POST /api/conversations/[id]/tags error:", error);
    return NextResponse.json({ error: "Failed to add tag" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: conversationId } = await context.params;
    const tagId = req.nextUrl.searchParams.get("tagId");
    if (!tagId) {
      return NextResponse.json({ error: "tagId is required" }, { status: 400 });
    }

    await db
      .delete(conversationTags)
      .where(
        and(
          eq(conversationTags.conversationId, conversationId),
          eq(conversationTags.tagId, tagId)
        )
      );

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/conversations/[id]/tags error:", error);
    return NextResponse.json({ error: "Failed to remove tag" }, { status: 500 });
  }
}
