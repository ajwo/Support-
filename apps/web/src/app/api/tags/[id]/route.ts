import { NextRequest, NextResponse } from "next/server";
import { db, tags } from "@support/db";
import { and, eq, ilike, isNull, ne } from "drizzle-orm";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      name?: string;
      color?: string;
      websiteId?: string | null;
    };

    const [existing] = await db
      .select()
      .from(tags)
      .where(eq(tags.id, id))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Tag not found" }, { status: 404 });
    }

    const cleanName = body.name?.trim();
    const targetWebsiteId =
      body.websiteId !== undefined
        ? body.websiteId?.trim() || null
        : existing.websiteId;

    const targetName = cleanName || existing.name;
    const [conflict] = await db
      .select()
      .from(tags)
      .where(
        and(
          ilike(tags.name, targetName),
          targetWebsiteId ? eq(tags.websiteId, targetWebsiteId) : isNull(tags.websiteId),
          ne(tags.id, id)
        )
      );

    if (conflict) {
      return NextResponse.json(
        { error: `Another tag named "${conflict.name}" already exists for this scope` },
        { status: 409 }
      );
    }

    const updates: Record<string, unknown> = {};
    if (cleanName) updates.name = cleanName;
    if (body.color?.trim()) updates.color = body.color.trim();
    if (body.websiteId !== undefined) updates.websiteId = targetWebsiteId;

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: "No valid fields provided" }, { status: 400 });
    }

    const [updated] = await db
      .update(tags)
      .set(updates)
      .where(eq(tags.id, id))
      .returning();

    return NextResponse.json({ tag: updated });
  } catch (error) {
    console.error("PATCH /api/tags/[id] error:", error);
    return NextResponse.json({ error: "Failed to update tag" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const [deleted] = await db
      .delete(tags)
      .where(eq(tags.id, id))
      .returning({ id: tags.id });

    if (!deleted) {
      return NextResponse.json({ error: "Tag not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: deleted.id });
  } catch (error) {
    console.error("DELETE /api/tags/[id] error:", error);
    return NextResponse.json({ error: "Failed to delete tag" }, { status: 500 });
  }
}
