import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, knowledgeArticles } from "@support/db";
import { getCurrentUser } from "@/lib/auth";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    const body = (await req.json()) as {
      websiteId?: string | null;
      title?: string;
      content?: string;
      isActive?: boolean;
    };

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (body.websiteId !== undefined) updates.websiteId = body.websiteId || null;
    if (body.title !== undefined) {
      const title = body.title.trim();
      if (!title) {
        return NextResponse.json({ error: "Title cannot be empty" }, { status: 400 });
      }
      updates.title = title;
    }
    if (body.content !== undefined) {
      const content = body.content.trim();
      if (!content) {
        return NextResponse.json({ error: "Content cannot be empty" }, { status: 400 });
      }
      updates.content = content;
    }
    if (body.isActive !== undefined) updates.isActive = Boolean(body.isActive);

    const [updated] = await db
      .update(knowledgeArticles)
      .set(updates)
      .where(eq(knowledgeArticles.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({ article: updated });
  } catch (err) {
    console.error("PATCH /api/knowledge/[id] error:", err);
    return NextResponse.json({ error: "Failed to update knowledge article" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    const [deleted] = await db
      .delete(knowledgeArticles)
      .where(eq(knowledgeArticles.id, id))
      .returning({ id: knowledgeArticles.id });

    if (!deleted) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: deleted.id });
  } catch (err) {
    console.error("DELETE /api/knowledge/[id] error:", err);
    return NextResponse.json({ error: "Failed to delete knowledge article" }, { status: 500 });
  }
}
