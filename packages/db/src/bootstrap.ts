import { migrate } from "drizzle-orm/node-postgres/migrator";
import { count } from "drizzle-orm";
import {
  db,
  websites,
  users,
  contacts,
  conversations,
  messages,
  tags,
  conversationTags,
  cannedResponses,
} from "./index";

let bootstrapPromise: Promise<void> | null = null;

/**
 * Runs Drizzle SQL migrations and seeds initial sample data if the database is empty.
 * Safe to call multiple times (idempotent).
 */
export function bootstrapDatabase(migrationsFolder: string): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = runBootstrap(migrationsFolder).catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}

async function runBootstrap(migrationsFolder: string): Promise<void> {
  await migrate(db, { migrationsFolder });

  const [{ value: websiteCount }] = await db
    .select({ value: count() })
    .from(websites);

  if (Number(websiteCount) > 0) {
    return;
  }

  console.log("[db] Empty database detected — inserting initial sample data...");

  const [siteA, siteB] = await db
    .insert(websites)
    .values([
      {
        name: "Acme Store",
        slug: "acme-store",
        domain: "acmestore.co.uk",
        siteKey: "pk_live_acme_001",
        supportEmail: "support@acmestore.co.uk",
      },
      {
        name: "CloudDocs App",
        slug: "clouddocs",
        domain: "clouddocs.io",
        siteKey: "pk_live_clouddocs_002",
        supportEmail: "help@clouddocs.io",
      },
    ])
    .onConflictDoNothing()
    .returning();

  const [admin] = await db
    .insert(users)
    .values([
      {
        email: "alex@company.com",
        name: "Alex Morgan",
        passwordHash: "demo_hash_replace_in_auth",
        role: "admin",
        status: "online",
      },
      {
        email: "sam@company.com",
        name: "Sam Taylor",
        passwordHash: "demo_hash_replace_in_auth",
        role: "agent",
        status: "online",
      },
    ])
    .onConflictDoNothing()
    .returning();

  if (!siteA || !siteB || !admin) {
    return;
  }

  const [contact1, contact2] = await db
    .insert(contacts)
    .values([
      {
        email: "jane.doe@example.com",
        name: "Jane Doe",
        customAttributes: { plan: "Pro", country: "UK" },
      },
      {
        email: "oliver.smith@example.com",
        name: "Oliver Smith",
        customAttributes: { orderId: "ORD-9482" },
      },
    ])
    .returning();

  const [billingTag, deliveryTag] = await db
    .insert(tags)
    .values([
      { name: "billing", color: "#0284c7" },
      { name: "delivery", color: "#d97706" },
    ])
    .returning();

  const [chatConv, emailConv] = await db
    .insert(conversations)
    .values([
      {
        websiteId: siteA.id,
        contactId: contact2.id,
        assignedAgentId: null,
        channel: "web_chat",
        status: "open",
        priority: "high",
        aiActive: false,
        subject: "Missing parcel from order #ORD-9482",
      },
      {
        websiteId: siteB.id,
        contactId: contact1.id,
        assignedAgentId: admin.id,
        channel: "email",
        status: "open",
        priority: "normal",
        aiActive: false,
        subject: "Invoice VAT number update",
      },
    ])
    .returning();

  await db.insert(conversationTags).values([
    { conversationId: chatConv.id, tagId: deliveryTag.id },
    { conversationId: emailConv.id, tagId: billingTag.id },
  ]);

  await db.insert(messages).values([
    {
      conversationId: chatConv.id,
      senderType: "contact",
      senderId: contact2.id,
      bodyText: "Hi, my order #ORD-9482 says delivered but nothing arrived.",
    },
    {
      conversationId: chatConv.id,
      senderType: "ai",
      bodyText:
        "I'm sorry to hear that! Let me connect you with a human support agent who can check the courier tracking and arrange a replacement.",
    },
    {
      conversationId: chatConv.id,
      senderType: "agent",
      senderId: admin.id,
      bodyText:
        "AI Handoff Summary: Customer Oliver Smith reports order #ORD-9482 marked delivered but missing. Needs courier investigation.",
      isInternalNote: true,
    },
    {
      conversationId: emailConv.id,
      senderType: "contact",
      senderId: contact1.id,
      bodyText: "Hello, could you add our UK VAT number GB123456789 to last month's invoice?",
      emailMessageId: "<msg-001@example.com>",
    },
  ]);

  await db.insert(cannedResponses).values([
    {
      shortcut: "/greeting",
      title: "Friendly Greeting",
      content: "Hi {{contact.name}}, thanks for reaching out to {{website.name}}! How can I help today?",
    },
    {
      shortcut: "/refund",
      title: "Refund Confirmation",
      content:
        "I've processed your refund. It will appear back on your original payment method within 3–5 business days.",
    },
  ]);

  console.log("[db] Initial sample data inserted.");
}
