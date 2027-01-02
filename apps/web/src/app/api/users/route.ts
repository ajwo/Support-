import { NextRequest, NextResponse } from "next/server";
import { db, users } from "@support/db";
import { asc, eq } from "drizzle-orm";
import { getCurrentUser, hashPassword } from "@/lib/auth";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { signatureToPlainText } from "@/lib/signature";

export async function GET() {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (currentUser.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        chatName: users.chatName,
        signature: users.signature,
        email: users.email,
        role: users.role,
        status: users.status,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(asc(users.name));

    return NextResponse.json({ users: rows });
  } catch (error) {
    console.error("GET /api/users error:", error);
    return NextResponse.json({ error: "Failed to load users" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (currentUser.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      name?: string;
      chatName?: string | null;
      signature?: string | null;
      email?: string;
      password?: string;
      role?: "admin" | "agent";
    };

    const name = body.name?.trim();
    const chatName = body.chatName?.trim() || null;
    const rawSig = body.signature?.trim() || "";
    const cleanedSig = rawSig ? sanitizeRichHtml(rawSig) : "";
    const signature = signatureToPlainText(cleanedSig) ? cleanedSig : null;
    const email = body.email?.trim().toLowerCase();
    const password = body.password ?? "";
    const role = body.role === "admin" ? "admin" : "agent";

    if (!name || !email || password.length < 6) {
      return NextResponse.json(
        { error: "Name, valid email, and password (min 6 chars) are required" },
        { status: 400 }
      );
    }

    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email));

    if (existing) {
      return NextResponse.json(
        { error: `A user with email "${email}" already exists` },
        { status: 409 }
      );
    }

    const [created] = await db
      .insert(users)
      .values({
        name,
        chatName,
        signature,
        email,
        passwordHash: hashPassword(password),
        role,
        status: "offline",
      })
      .returning({
        id: users.id,
        name: users.name,
        chatName: users.chatName,
        signature: users.signature,
        email: users.email,
        role: users.role,
        status: users.status,
        createdAt: users.createdAt,
      });

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    console.error("POST /api/users error:", error);
    return NextResponse.json({ error: "Failed to create user" }, { status: 500 });
  }
}
