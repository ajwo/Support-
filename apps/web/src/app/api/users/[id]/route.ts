import { NextRequest, NextResponse } from "next/server";
import { db, users } from "@support/db";
import { eq } from "drizzle-orm";
import { getCurrentUser, hashPassword } from "@/lib/auth";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { signatureToPlainText } from "@/lib/signature";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const isSelf = id === currentUser.id;
    if (currentUser.role !== "admin" && !isSelf) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = (await req.json()) as {
      name?: string;
      chatName?: string | null;
      signature?: string | null;
      role?: "admin" | "agent";
      password?: string;
    };

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (body.chatName !== undefined) updates.chatName = body.chatName?.trim() || null;
    if (body.signature !== undefined) {
      const rawSig = body.signature?.trim() || "";
      const cleanedSig = rawSig ? sanitizeRichHtml(rawSig) : "";
      updates.signature = signatureToPlainText(cleanedSig) ? cleanedSig : null;
    }
    if (currentUser.role === "admin") {
      if (body.name?.trim()) updates.name = body.name.trim();
      if (body.role === "admin" || body.role === "agent") updates.role = body.role;
      if (body.password && body.password.length >= 6) {
        updates.passwordHash = hashPassword(body.password);
      } else if (body.password && body.password.length > 0 && body.password.length < 6) {
        return NextResponse.json(
          { error: "Password must be at least 6 characters" },
          { status: 400 }
        );
      }
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        name: users.name,
        chatName: users.chatName,
        signature: users.signature,
        email: users.email,
        role: users.role,
        status: users.status,
      });

    if (!updated) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    return NextResponse.json({ user: updated });
  } catch (error) {
    console.error("PATCH /api/users/[id] error:", error);
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (currentUser.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    if (id === currentUser.id) {
      return NextResponse.json(
        { error: "You cannot delete your own account" },
        { status: 400 }
      );
    }

    const [deleted] = await db
      .delete(users)
      .where(eq(users.id, id))
      .returning({ id: users.id });

    if (!deleted) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: deleted.id });
  } catch (error) {
    console.error("DELETE /api/users/[id] error:", error);
    return NextResponse.json({ error: "Failed to delete user" }, { status: 500 });
  }
}
