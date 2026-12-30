import path from "node:path";
import fs from "node:fs";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) {
    return;
  }

  const candidates = [
    path.resolve(process.cwd(), "packages/db/drizzle"),
    path.resolve(process.cwd(), "../../packages/db/drizzle"),
  ];
  const migrationsFolder = candidates.find((p) => fs.existsSync(p));

  if (!migrationsFolder) {
    console.warn("[db] Migrations folder not found, skipping auto-bootstrap.");
    return;
  }

  try {
    const { bootstrapDatabase } = await import("@support/db");
    await bootstrapDatabase(migrationsFolder);
    console.log("[db] Auto-migration check complete.");
  } catch (err) {
    console.error("[db] Auto-bootstrap failed:", err);
  }
}
