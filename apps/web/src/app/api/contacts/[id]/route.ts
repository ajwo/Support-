import { NextRequest, NextResponse } from "next/server";
import { db, contacts } from "@support/db";
import { eq } from "drizzle-orm";
import { realtimeHub } from "@/lib/realtime";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      isStarred?: boolean;
      hasWarning?: boolean;
      isBlocked?: boolean;
      countryCode?: string | null;
      notes?: string | null;
      name?: string;
    };

    const updates: Record<string, unknown> = {};
    if (typeof body.isStarred === "boolean") updates.isStarred = body.isStarred;
    if (typeof body.hasWarning === "boolean") updates.hasWarning = body.hasWarning;
    if (typeof body.isBlocked === "boolean") updates.isBlocked = body.isBlocked;
    if (body.countryCode !== undefined) {
      const cleanCode = body.countryCode?.trim().toUpperCase() || null;
      updates.countryCode = cleanCode && /^[A-Z]{2}$/.test(cleanCode) ? cleanCode : null;
    }
    if (body.notes !== undefined) {
      updates.notes = body.notes ?? null;
    }
    if (body.name !== undefined) updates.name = body.name?.trim() || null;

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: "No valid fields provided" }, { status: 400 });
    }

    const [updated] = await db
      .update(contacts)
      .set(updates)
      .where(eq(contacts.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Contact not found" }, { status: 404 });
    }

    realtimeHub.broadcastToAgents({
      type: "contact:updated",
      contactId: updated.id,
      name: updated.name,
      isStarred: updated.isStarred,
      hasWarning: updated.hasWarning,
      isBlocked: updated.isBlocked,
      countryCode: updated.countryCode,
      notes: updated.notes,
    });

    return NextResponse.json({ contact: updated });
  } catch (error) {
    console.error("PATCH /api/contacts/[id] error:", error);
    return NextResponse.json({ error: "Failed to update contact" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { conversations } = await import("@support/db");

    await db.delete(conversations).where(eq(conversations.contactId, id));
    const [deleted] = await db
      .delete(contacts)
      .where(eq(contacts.id, id))
      .returning({ id: contacts.id });

    if (!deleted) {
      return NextResponse.json({ error: "Contact not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: deleted.id });
  } catch (error) {
    console.error("DELETE /api/contacts/[id] error:", error);
    return NextResponse.json({ error: "Failed to delete contact" }, { status: 500 });
  }
}
