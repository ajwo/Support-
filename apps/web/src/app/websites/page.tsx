import { db, conversationTags, tags, websites } from "@support/db";
import { asc, count, eq } from "drizzle-orm";
import { WebsitesManager } from "@/components/WebsitesManager";

export const dynamic = "force-dynamic";

export default async function WebsitesPage() {
  const rows = await db
    .select({
      id: websites.id,
      name: websites.name,
      domain: websites.domain,
      siteKey: websites.siteKey,
      supportEmail: websites.supportEmail,
      labelName: websites.labelName,
      labelColor: websites.labelColor,
      widgetTheme: websites.widgetTheme,
    })
    .from(websites)
    .orderBy(asc(websites.name));

  const tagRows = await db
    .select({
      id: tags.id,
      name: tags.name,
      color: tags.color,
      usageCount: count(conversationTags.conversationId),
    })
    .from(tags)
    .leftJoin(conversationTags, eq(tags.id, conversationTags.tagId))
    .groupBy(tags.id)
    .orderBy(asc(tags.name));

  return (
    <WebsitesManager
      initialWebsites={rows}
      initialTags={tagRows.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        usageCount: Number(t.usageCount),
      }))}
    />
  );
}
