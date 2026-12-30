import { NextRequest, NextResponse } from "next/server";
import { inArray } from "drizzle-orm";
import { db, contacts, conversations } from "@support/db";
import { getCurrentUser } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as {
      ids?: string[];
      action?: "spam" | "delete";
    };

    const ids = Array.isArray(body.ids)
      ? body.ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : [];
    const action = body.action;

    if (ids.length === 0 || (action !== "spam" && action !== "delete")) {
      return NextResponse.json(
        { error: "Valid ids array and action ('spam' | 'delete') are required" },
        { status: 400 }
      );
    }

    if (action === "delete") {
      const deleted = await db
        .delete(conversations)
        .where(inArray(conversations.id, ids))
        .returning({ id: conversations.id });

      return NextResponse.json({
        ok: true,
        action: "delete",
        count: deleted.length,
        ids: deleted.map((d) => d.id),
      });
    }

    // action === "spam": block senders and close selected conversations
    const targetRows = await db
      .select({ id: conversations.id, contactId: conversations.contactId })
      .from(conversations)
      .where(inArray(conversations.id, ids));

    const contactIds = Array.from(new Set(targetRows.map((r) => r.contactId)));
    const now = new Date();

    if (contactIds.length > 0) {
      await db
        .update(contacts)
        .set({ isBlocked: true })
        .where(inArray(contacts.id, contactIds));
    }

    await db
      .update(conversations)
      .set({ status: "closed", updatedAt: now })
      .where(inArray(conversations.id, ids));

    return NextResponse.json({
      ok: true,
      action: "spam",
      count: targetRows.length,
      ids: targetRows.map((r) => r.id),
      contactIds,
    });
  } catch (err) {
    console.error("POST /api/conversations/bulk error:", err);
    return NextResponse.json({ error: "Bulk action failed" }, { status: 500 });
  }
}
