import { NextRequest, NextResponse } from "next/server";
import { count, desc, eq, ilike, or } from "drizzle-orm";
import { db, contacts, conversations } from "@support/db";
import { getCurrentUser } from "@/lib/auth";
import { realtimeHub } from "@/lib/realtime";

export async function GET(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";

    const rows = await db
      .select({
        id: contacts.id,
        name: contacts.name,
        email: contacts.email,
        countryCode: contacts.countryCode,
      })
      .from(contacts)
      .where(
        q
          ? or(ilike(contacts.email, `%${q}%`), ilike(contacts.name, `%${q}%`))
          : undefined
      )
      .orderBy(desc(contacts.lastSeenAt))
      .limit(15);

    return NextResponse.json({
      contacts: rows.filter((c) => Boolean(c.email)),
    });
  } catch (err) {
    console.error("GET /api/contacts error:", err);
    return NextResponse.json({ error: "Failed to search contacts" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as { email?: string; isBlocked?: boolean };
    const cleanEmail = body.email?.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return NextResponse.json({ error: "A valid email address is required" }, { status: 400 });
    }

    const [existing] = await db
      .select()
      .from(contacts)
      .where(ilike(contacts.email, cleanEmail))
      .limit(1);

    let contactRow;
    if (existing) {
      [contactRow] = await db
        .update(contacts)
        .set({ isBlocked: body.isBlocked !== false })
        .where(eq(contacts.id, existing.id))
        .returning();
    } else {
      [contactRow] = await db
        .insert(contacts)
        .values({
          email: cleanEmail,
          isBlocked: body.isBlocked !== false,
        })
        .returning();
    }

    const [{ value: convCount }] = await db
      .select({ value: count(conversations.id) })
      .from(conversations)
      .where(eq(conversations.contactId, contactRow.id));

    realtimeHub.broadcastToAgents({
      type: "contact:updated",
      contactId: contactRow.id,
      isBlocked: contactRow.isBlocked,
    });

    return NextResponse.json(
      {
        contact: {
          id: contactRow.id,
          name: contactRow.name,
          email: contactRow.email,
          isBlocked: contactRow.isBlocked,
          lastSeenAt: contactRow.lastSeenAt.toISOString(),
          conversationCount: Number(convCount),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/contacts error:", err);
    return NextResponse.json({ error: "Failed to block email" }, { status: 500 });
  }
}
