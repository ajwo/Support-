import { db, websites } from "@support/db";
import { asc } from "drizzle-orm";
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

  return <WebsitesManager initialWebsites={rows} />;
}
