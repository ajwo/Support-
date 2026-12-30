import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, cannedResponses } from "@support/db";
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
      shortcut?: string;
      title?: string;
      content?: string;
    };

    const updates: Record<string, unknown> = {};
    if (body.shortcut !== undefined) {
      const clean = body.shortcut.trim().replace(/^\/+/, "").toLowerCase();
      if (!clean) {
        return NextResponse.json({ error: "Shortcut cannot be empty" }, { status: 400 });
      }
      updates.shortcut = clean;
    }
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

    const [updated] = await db
      .update(cannedResponses)
      .set(updates)
      .where(eq(cannedResponses.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({ cannedResponse: updated });
  } catch (err) {
    console.error("PATCH /api/canned-responses/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to update canned response" },
      { status: 500 }
    );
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
      .delete(cannedResponses)
      .where(eq(cannedResponses.id, id))
      .returning({ id: cannedResponses.id });

    if (!deleted) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: deleted.id });
  } catch (err) {
    console.error("DELETE /api/canned-responses/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to delete canned response" },
      { status: 500 }
    );
  }
}
