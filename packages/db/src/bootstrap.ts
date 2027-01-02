import crypto from "node:crypto";
import { count, eq } from "drizzle-orm";
import {
  pool,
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

function hashStarterPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

let bootstrapPromise: Promise<void> | null = null;

const INIT_SCHEMA_SQL = `
DO $$ BEGIN CREATE TYPE "public"."agent_status" AS ENUM('online', 'away', 'offline'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "public"."conversation_channel" AS ENUM('web_chat', 'email'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "public"."conversation_status" AS ENUM('open', 'pending', 'resolved', 'closed'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "public"."ai_handoff_reason" AS ENUM('explicit_request', 'low_confidence', 'negative_sentiment', 'max_turns', 'manual'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "public"."conversation_priority" AS ENUM('low', 'normal', 'high', 'urgent'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "public"."message_sender_type" AS ENUM('contact', 'agent', 'ai', 'system'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "public"."user_role" AS ENUM('admin', 'agent'); EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "websites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "domain" text NOT NULL,
  "site_key" text NOT NULL UNIQUE,
  "support_email" text NOT NULL,
  "inbound_email" text,
  "label_name" text,
  "label_color" text DEFAULT '#475569' NOT NULL,
  "icon_url" text,
  "email_provider_override" text,
  "auto_responder_enabled" boolean DEFAULT false NOT NULL,
  "auto_responder_message" text,
  "order_config" jsonb DEFAULT '{"enabled":false}'::jsonb NOT NULL,
  "widget_theme" jsonb DEFAULT '{"primaryColor":"#2563eb","accentColor":"#1d4ed8","position":"bottom-right","greeting":"Hi there! How can we help you today?","offlineMessage":"We''re currently offline. Leave your email and we''ll reply shortly."}'::jsonb NOT NULL,
  "ai_config" jsonb DEFAULT '{"enabled":true,"personaName":"Support Assistant","systemInstructions":"Be helpful, concise, and escalate to a human agent if unsure.","maxTurnsBeforeHandoff":5,"autoReplyEmail":false}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "inbound_email" text;
ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "label_name" text;
ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "label_color" text DEFAULT '#475569' NOT NULL;
ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "icon_url" text;
ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "auto_responder_enabled" boolean DEFAULT false NOT NULL;
ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "auto_responder_message" text;
ALTER TABLE "websites" ADD COLUMN IF NOT EXISTS "order_config" jsonb DEFAULT '{"enabled":false}'::jsonb NOT NULL;

CREATE TABLE IF NOT EXISTS "users" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "email" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "chat_name" text,
  "signature" text,
  "password_hash" text NOT NULL,
  "role" "user_role" DEFAULT 'agent' NOT NULL,
  "status" "agent_status" DEFAULT 'offline' NOT NULL,
  "avatar_url" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "chat_name" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "signature" text;

CREATE TABLE IF NOT EXISTS "contacts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "email" text UNIQUE,
  "name" text,
  "phone" text,
  "country_code" text,
  "is_starred" boolean DEFAULT false NOT NULL,
  "has_warning" boolean DEFAULT false NOT NULL,
  "is_blocked" boolean DEFAULT false NOT NULL,
  "notes" text,
  "custom_attributes" jsonb DEFAULT '{}'::jsonb,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "country_code" text;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "is_starred" boolean DEFAULT false NOT NULL;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "has_warning" boolean DEFAULT false NOT NULL;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "is_blocked" boolean DEFAULT false NOT NULL;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "notes" text;

CREATE TABLE IF NOT EXISTS "conversations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "ticket_number" serial NOT NULL,
  "website_id" uuid NOT NULL REFERENCES "public"."websites"("id") ON DELETE cascade,
  "contact_id" uuid NOT NULL REFERENCES "public"."contacts"("id") ON DELETE cascade,
  "assigned_agent_id" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "channel" "conversation_channel" NOT NULL,
  "status" "conversation_status" DEFAULT 'open' NOT NULL,
  "priority" "conversation_priority" DEFAULT 'normal' NOT NULL,
  "rag_status" text,
  "ai_active" boolean DEFAULT false NOT NULL,
  "subject" text,
  "csat_score" integer,
  "csat_comment" text,
  "first_response_at" timestamp with time zone,
  "resolved_at" timestamp with time zone,
  "sla_due_at" timestamp with time zone,
  "last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "rag_status" text;

CREATE TABLE IF NOT EXISTS "messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "conversation_id" uuid NOT NULL REFERENCES "public"."conversations"("id") ON DELETE cascade,
  "sender_type" "message_sender_type" NOT NULL,
  "sender_id" uuid,
  "body_text" text NOT NULL,
  "body_html" text,
  "is_internal_note" boolean DEFAULT false NOT NULL,
  "email_message_id" text,
  "in_reply_to" text,
  "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "tags" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "website_id" uuid REFERENCES "public"."websites"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "color" text DEFAULT '#64748b' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "conversation_tags" (
  "conversation_id" uuid NOT NULL REFERENCES "public"."conversations"("id") ON DELETE cascade,
  "tag_id" uuid NOT NULL REFERENCES "public"."tags"("id") ON DELETE cascade,
  PRIMARY KEY("conversation_id", "tag_id")
);

CREATE TABLE IF NOT EXISTS "canned_responses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "website_id" uuid REFERENCES "public"."websites"("id") ON DELETE cascade,
  "shortcut" text NOT NULL,
  "title" text NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "ai_handoff_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "conversation_id" uuid NOT NULL REFERENCES "public"."conversations"("id") ON DELETE cascade,
  "reason" "ai_handoff_reason" NOT NULL,
  "summary" text NOT NULL,
  "ai_turns_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "knowledge_articles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "website_id" uuid REFERENCES "public"."websites"("id") ON DELETE cascade,
  "title" text NOT NULL,
  "content" text NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "tags" ADD COLUMN IF NOT EXISTS "website_id" uuid REFERENCES "public"."websites"("id") ON DELETE cascade;
ALTER TABLE "tags" DROP CONSTRAINT IF EXISTS "tags_name_key";

CREATE INDEX IF NOT EXISTS "contacts_email_idx" ON "contacts" USING btree ("email");
CREATE INDEX IF NOT EXISTS "conversations_website_status_idx" ON "conversations" USING btree ("website_id","status");
CREATE INDEX IF NOT EXISTS "conversations_assigned_idx" ON "conversations" USING btree ("assigned_agent_id");
CREATE INDEX IF NOT EXISTS "conversations_last_msg_idx" ON "conversations" USING btree ("last_message_at");
CREATE INDEX IF NOT EXISTS "messages_conversation_created_idx" ON "messages" USING btree ("conversation_id","created_at");
CREATE INDEX IF NOT EXISTS "messages_email_msg_id_idx" ON "messages" USING btree ("email_message_id");
`;

/**
 * Ensures PostgreSQL schema exists and seeds initial sample data if the database is empty.
 * Safe to call multiple times (idempotent) and has zero external file dependencies.
 */
export function bootstrapDatabase(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = runBootstrap().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}

async function runBootstrap(): Promise<void> {
  await pool.query(INIT_SCHEMA_SQL);

  // Upgrade any legacy placeholder hashes from earlier seed runs
  const placeholderUsers = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.passwordHash, "demo_hash_replace_in_auth"));
  if (placeholderUsers.length > 0) {
    const starterHash = hashStarterPassword("admin1234");
    await db
      .update(users)
      .set({ passwordHash: starterHash })
      .where(eq(users.passwordHash, "demo_hash_replace_in_auth"));
  }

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

  const starterHash = hashStarterPassword("admin1234");
  const [admin] = await db
    .insert(users)
    .values([
      {
        email: "alex@company.com",
        name: "Alex Morgan",
        passwordHash: starterHash,
        role: "admin",
        status: "online",
      },
      {
        email: "sam@company.com",
        name: "Sam Taylor",
        passwordHash: starterHash,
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
