import { NextRequest, NextResponse } from "next/server";
import { desc, ilike, or } from "drizzle-orm";
import { db, contacts } from "@support/db";
import { getCurrentUser } from "@/lib/auth";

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
