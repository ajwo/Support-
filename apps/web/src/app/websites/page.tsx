import { redirect } from "next/navigation";
import { db, cannedResponses, contacts, conversations, conversationTags, knowledgeArticles, tags, users, websites } from "@support/db";
import { asc, count, desc, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { isGeminiConfigured } from "@/lib/ai";
import { WebsitesManager } from "@/components/WebsitesManager";

export const dynamic = "force-dynamic";

export default async function WebsitesPage() {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    redirect("/login");
  }

  const rows = await db
    .select({
      id: websites.id,
      name: websites.name,
      domain: websites.domain,
      siteKey: websites.siteKey,
      supportEmail: websites.supportEmail,
      inboundEmail: websites.inboundEmail,
      labelName: websites.labelName,
      labelColor: websites.labelColor,
      iconUrl: websites.iconUrl,
      autoResponderEnabled: websites.autoResponderEnabled,
      autoResponderMessage: websites.autoResponderMessage,
      orderConfig: websites.orderConfig,
      widgetTheme: websites.widgetTheme,
      aiConfig: websites.aiConfig,
    })
    .from(websites)
    .orderBy(asc(websites.name));

  const tagRows = await db
    .select({
      id: tags.id,
      websiteId: tags.websiteId,
      name: tags.name,
      color: tags.color,
      usageCount: count(conversationTags.conversationId),
    })
    .from(tags)
    .leftJoin(conversationTags, eq(tags.id, conversationTags.tagId))
    .groupBy(tags.id)
    .orderBy(asc(tags.name));

  const macroRows = await db
    .select({
      id: cannedResponses.id,
      shortcut: cannedResponses.shortcut,
      title: cannedResponses.title,
      content: cannedResponses.content,
    })
    .from(cannedResponses)
    .orderBy(asc(cannedResponses.title));

  const knowledgeRows = await db
    .select({
      id: knowledgeArticles.id,
      websiteId: knowledgeArticles.websiteId,
      title: knowledgeArticles.title,
      content: knowledgeArticles.content,
      isActive: knowledgeArticles.isActive,
    })
    .from(knowledgeArticles)
    .orderBy(asc(knowledgeArticles.title));

  const blockedRows = await db
    .select({
      id: contacts.id,
      name: contacts.name,
      email: contacts.email,
      lastSeenAt: contacts.lastSeenAt,
      conversationCount: count(conversations.id),
    })
    .from(contacts)
    .leftJoin(conversations, eq(contacts.id, conversations.contactId))
    .where(eq(contacts.isBlocked, true))
    .groupBy(contacts.id)
    .orderBy(desc(contacts.lastSeenAt));

  const userRows =
    currentUser.role === "admin"
      ? await db
          .select({
            id: users.id,
            name: users.name,
            chatName: users.chatName,
            signature: users.signature,
            email: users.email,
            role: users.role,
          })
          .from(users)
          .orderBy(asc(users.name))
      : [];

  return (
    <WebsitesManager
      initialWebsites={rows}
      initialTags={tagRows.map((t) => ({
        id: t.id,
        websiteId: t.websiteId,
        name: t.name,
        color: t.color,
        usageCount: Number(t.usageCount),
      }))}
      initialMacros={macroRows}
      initialKnowledge={knowledgeRows}
      initialBlockedContacts={blockedRows.map((c) => ({
        id: c.id,
        name: c.name,
        email: c.email,
        lastSeenAt: c.lastSeenAt.toISOString(),
        conversationCount: Number(c.conversationCount),
      }))}
      initialUsers={userRows}
      currentUser={currentUser}
      geminiConfigured={isGeminiConfigured()}
    />
  );
}
