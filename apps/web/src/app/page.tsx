import { redirect } from "next/navigation";
import { db, bootstrapDatabase, cannedResponses, conversations, tags, users, websites } from "@support/db";
import { asc, desc } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import {
  UnifiedInbox,
  type InboxConversation,
  type InboxWebsite,
} from "@/components/UnifiedInbox";

export const dynamic = "force-dynamic";

const DEMO_WEBSITES: InboxWebsite[] = [
  {
    id: "demo-site-1",
    name: "Acme Store",
    domain: "acmestore.co.uk",
    supportEmail: "support@acmestore.co.uk",
  },
  {
    id: "demo-site-2",
    name: "CloudDocs App",
    domain: "clouddocs.io",
    supportEmail: "help@clouddocs.io",
  },
];

const DEMO_CONVERSATIONS: InboxConversation[] = [
  {
    id: "demo-conv-1",
    ticketNumber: 101,
    channel: "web_chat",
    status: "open",
    priority: "high",
    aiActive: false,
    subject: "Missing parcel from order #ORD-9482",
    lastMessageAt: new Date().toISOString(),
    website: DEMO_WEBSITES[0],
    contact: {
      id: "demo-contact-1",
      name: "Oliver Smith",
      email: "oliver.smith@example.com",
    },
    assignedAgent: null,
    tags: [{ id: "t1", name: "delivery", color: "#d97706" }],
    messages: [
      {
        id: "m1",
        senderType: "contact",
        bodyText: "Hi, my order #ORD-9482 says delivered but nothing arrived.",
        isInternalNote: false,
        createdAt: new Date(Date.now() - 120000).toISOString(),
      },
      {
        id: "m2",
        senderType: "ai",
        bodyText:
          "I'm sorry to hear that! Let me connect you with a human support agent who can check the courier tracking and arrange a replacement.",
        isInternalNote: false,
        createdAt: new Date(Date.now() - 90000).toISOString(),
      },
      {
        id: "m3",
        senderType: "agent",
        bodyText:
          "AI Handoff Summary: Customer Oliver Smith reports order #ORD-9482 marked delivered but missing.",
        isInternalNote: true,
        createdAt: new Date(Date.now() - 60000).toISOString(),
      },
    ],
  },
  {
    id: "demo-conv-2",
    ticketNumber: 102,
    channel: "email",
    status: "open",
    priority: "normal",
    aiActive: false,
    subject: "Invoice VAT number update",
    lastMessageAt: new Date(Date.now() - 300000).toISOString(),
    website: DEMO_WEBSITES[1],
    contact: {
      id: "demo-contact-2",
      name: "Jane Doe",
      email: "jane.doe@example.com",
    },
    assignedAgent: { id: "a1", name: "Alex Morgan" },
    tags: [{ id: "t2", name: "billing", color: "#0284c7" }],
    messages: [
      {
        id: "m4",
        senderType: "contact",
        bodyText:
          "Hello, could you add our UK VAT number GB123456789 to last month's invoice?",
        isInternalNote: false,
        createdAt: new Date(Date.now() - 300000).toISOString(),
      },
    ],
  },
];

export default async function HomePage() {
  if (process.env.DATABASE_URL) {
    await bootstrapDatabase();
  }

  const currentUser = await getCurrentUser();
  if (!currentUser) {
    redirect("/login");
  }

  let siteRows: InboxWebsite[] = DEMO_WEBSITES;
  let convRows: InboxConversation[] = DEMO_CONVERSATIONS;
  let availableTags: Array<{ id: string; name: string; color: string; websiteId?: string | null }> = [
    { id: "t1", name: "delivery", color: "#d97706", websiteId: null },
    { id: "t2", name: "billing", color: "#0284c7", websiteId: null },
    { id: "t3", name: "Premium", color: "#7c3aed", websiteId: null },
    { id: "t4", name: "Bespoke", color: "#059669", websiteId: null },
  ];
  let agentsList: Array<{ id: string; name: string }> = [];
  let cannedRows: Array<{
    id: string;
    shortcut: string;
    title: string;
    content: string;
    websiteId: string | null;
  }> = [];
  let usingDemoData = true;

  try {
    const dbUsers = await db
      .select({ id: users.id, name: users.name, chatName: users.chatName })
      .from(users)
      .orderBy(asc(users.name));
    agentsList = dbUsers.map((u) => ({ id: u.id, name: u.chatName || u.name }));
    const agentNameMap = new Map(
      dbUsers.map((u) => [u.id, u.chatName || u.name])
    );

    const dbCanned = await db
      .select({
        id: cannedResponses.id,
        shortcut: cannedResponses.shortcut,
        title: cannedResponses.title,
        content: cannedResponses.content,
        websiteId: cannedResponses.websiteId,
      })
      .from(cannedResponses)
      .orderBy(asc(cannedResponses.shortcut));
    cannedRows = dbCanned;

    const dbTags = await db.select().from(tags).orderBy(asc(tags.name));
    if (dbTags.length > 0) {
      availableTags = dbTags.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        websiteId: t.websiteId,
      }));
    }

    const dbSites = await db.select().from(websites).orderBy(asc(websites.name));
    if (dbSites.length > 0) {
      siteRows = dbSites.map((s) => ({
        id: s.id,
        name: s.name,
        domain: s.domain,
        supportEmail: s.supportEmail,
        labelName: s.labelName,
        labelColor: s.labelColor,
        iconUrl: s.iconUrl,
        orderConfig: s.orderConfig,
      }));

      const dbConvs = await db.query.conversations.findMany({
        orderBy: [desc(conversations.lastMessageAt)],
        limit: 50,
        with: {
          website: true,
          contact: true,
          assignedAgent: true,
          messages: true,
          conversationTags: { with: { tag: true } },
        },
      });

      convRows = dbConvs.map((c) => ({
        id: c.id,
        ticketNumber: c.ticketNumber,
        channel: c.channel,
        status: c.status,
        priority: c.priority,
        ragStatus:
          (c.ragStatus as "green" | "amber" | "red" | null) ?? null,
        aiActive: c.aiActive,
        subject: c.subject,
        lastMessageAt: c.lastMessageAt.toISOString(),
        website: {
          id: c.website.id,
          name: c.website.name,
          domain: c.website.domain,
          supportEmail: c.website.supportEmail,
          labelName: c.website.labelName,
          labelColor: c.website.labelColor,
          iconUrl: c.website.iconUrl,
          orderConfig: c.website.orderConfig,
        },
        contact: {
          id: c.contact.id,
          name: c.contact.name,
          email: c.contact.email,
          countryCode: c.contact.countryCode,
          isStarred: c.contact.isStarred,
          hasWarning: c.contact.hasWarning,
          isBlocked: c.contact.isBlocked,
          notes: c.contact.notes,
          customAttributes: c.contact.customAttributes ?? undefined,
        },
        assignedAgent: c.assignedAgent
          ? { id: c.assignedAgent.id, name: c.assignedAgent.name }
          : null,
        tags: c.conversationTags.map((ct) => ({
          id: ct.tag.id,
          name: ct.tag.name,
          color: ct.tag.color,
        })),
        messages: c.messages
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((m) => ({
            id: m.id,
            senderType: m.senderType,
            senderName:
              m.senderType === "agent" && m.senderId
                ? agentNameMap.get(m.senderId) ?? "Agent"
                : null,
            bodyText: m.bodyText,
            bodyHtml: m.bodyHtml,
            attachments: m.attachments ?? [],
            isInternalNote: m.isInternalNote,
            createdAt: m.createdAt.toISOString(),
          })),
      }));
      usingDemoData = false;
    }
  } catch (err) {
    console.error("[page] Failed to load live data from Postgres:", err);
    // Database not yet running or migrated; fall back to preview data
    usingDemoData = true;
  }

  return (
    <UnifiedInbox
      initialConversations={convRows}
      websites={siteRows}
      initialAvailableTags={availableTags}
      agents={agentsList}
      initialCannedResponses={cannedRows}
      currentUser={currentUser}
      usingDemoData={usingDemoData}
    />
  );
}
