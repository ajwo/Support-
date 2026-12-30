export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) {
    return;
  }

  try {
    const { bootstrapDatabase } = await import("@support/db");
    await bootstrapDatabase();
    console.log("[db] Auto-bootstrap complete.");
  } catch (err) {
    console.error("[db] Auto-bootstrap failed:", err);
  }
}
