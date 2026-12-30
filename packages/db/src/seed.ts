import { db, websites, users, contacts, conversations, messages, tags, conversationTags, cannedResponses } from "./index";

async function seed() {
  console.log("Seeding database...");

  // 1. Websites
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

  // 2. Agents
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
    console.log("Seed data already exists, skipping sample conversations.");
    process.exit(0);
  }

  // 3. Contacts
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

  // 4. Tags
  const [billingTag, bugTag] = await db
    .insert(tags)
    .values([
      { name: "billing", color: "#0284c7" },
      { name: "delivery", color: "#d97706" },
    ])
    .returning();

  // 5. Conversations (1 Live Chat handed off from AI, 1 Inbound Email)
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
    { conversationId: chatConv.id, tagId: bugTag.id },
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
      bodyText: "AI Handoff Summary: Customer Oliver Smith reports order #ORD-9482 marked delivered but missing. Needs courier investigation.",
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
      content: "I've processed your refund. It will appear back on your original payment method within 3–5 business days.",
    },
  ]);

  console.log("Seed complete.");
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
