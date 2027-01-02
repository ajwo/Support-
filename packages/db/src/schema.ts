import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
  serial,
  primaryKey,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

// Enums
export const userRoleEnum = pgEnum("user_role", ["admin", "agent"]);
export const agentStatusEnum = pgEnum("agent_status", ["online", "away", "offline"]);
export const channelEnum = pgEnum("conversation_channel", ["web_chat", "email"]);
export const conversationStatusEnum = pgEnum("conversation_status", [
  "open",
  "pending",
  "resolved",
  "closed",
]);
export const priorityEnum = pgEnum("conversation_priority", [
  "low",
  "normal",
  "high",
  "urgent",
]);
export const senderTypeEnum = pgEnum("message_sender_type", [
  "contact",
  "agent",
  "ai",
  "system",
]);
export const handoffReasonEnum = pgEnum("ai_handoff_reason", [
  "explicit_request",
  "low_confidence",
  "negative_sentiment",
  "max_turns",
  "manual",
]);

// Types for JSONB columns
export interface WidgetTheme {
  enabled?: boolean;
  primaryColor: string;
  accentColor: string;
  headerColor?: string;
  customerMessageColor?: string;
  sendButtonColor?: string;
  position: "bottom-right" | "bottom-left";
  greeting: string;
  offlineMessage: string;
}

export interface AiWebsiteConfig {
  enabled: boolean;
  personaName: string;
  systemInstructions: string;
  maxTurnsBeforeHandoff: number;
  autoReplyEmail: boolean;
}

export interface BigQueryOrderConfig {
  enabled: boolean;
  dataset?: string;
  customerAdminUrlTemplate?: string;
  ecardAdminUrlTemplate?: string;
}

export interface MessageAttachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  url: string;
}

// Tables
export const websites = pgTable("websites", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  domain: text("domain").notNull(),
  siteKey: text("site_key").notNull().unique(),
  supportEmail: text("support_email").notNull(),
  inboundEmail: text("inbound_email"),
  labelName: text("label_name"),
  labelColor: text("label_color").notNull().default("#475569"),
  iconUrl: text("icon_url"),
  emailProviderOverride: text("email_provider_override"), // null | 'resend' | 'postmark'
  autoResponderEnabled: boolean("auto_responder_enabled").notNull().default(false),
  autoResponderMessage: text("auto_responder_message"),
  orderConfig: jsonb("order_config")
    .$type<BigQueryOrderConfig>()
    .notNull()
    .default({ enabled: false }),
  widgetTheme: jsonb("widget_theme")
    .$type<WidgetTheme>()
    .notNull()
    .default({
      primaryColor: "#2563eb",
      accentColor: "#1d4ed8",
      position: "bottom-right",
      greeting: "Hi there! How can we help you today?",
      offlineMessage: "We're currently offline. Leave your email and we'll reply shortly.",
    }),
  aiConfig: jsonb("ai_config")
    .$type<AiWebsiteConfig>()
    .notNull()
    .default({
      enabled: true,
      personaName: "Support Assistant",
      systemInstructions: "Be helpful, concise, and escalate to a human agent if unsure.",
      maxTurnsBeforeHandoff: 5,
      autoReplyEmail: false,
    }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  chatName: text("chat_name"),
  signature: text("signature"),
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull().default("agent"),
  status: agentStatusEnum("status").notNull().default("offline"),
  avatarUrl: text("avatar_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").unique(),
    name: text("name"),
    phone: text("phone"),
    countryCode: text("country_code"),
    isStarred: boolean("is_starred").notNull().default(false),
    hasWarning: boolean("has_warning").notNull().default(false),
    isBlocked: boolean("is_blocked").notNull().default(false),
    notes: text("notes"),
    customAttributes: jsonb("custom_attributes").$type<Record<string, unknown>>().default({}),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("contacts_email_idx").on(table.email)]
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ticketNumber: serial("ticket_number").notNull(),
    websiteId: uuid("website_id")
      .notNull()
      .references(() => websites.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    assignedAgentId: uuid("assigned_agent_id").references(() => users.id, {
      onDelete: "set null",
    }),
    channel: channelEnum("channel").notNull(),
    status: conversationStatusEnum("status").notNull().default("open"),
    priority: priorityEnum("priority").notNull().default("normal"),
    ragStatus: text("rag_status"), // null | 'green' | 'amber' | 'red'
    aiActive: boolean("ai_active").notNull().default(false),
    subject: text("subject"),
    csatScore: integer("csat_score"),
    csatComment: text("csat_comment"),
    firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    slaDueAt: timestamp("sla_due_at", { withTimezone: true }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("conversations_website_status_idx").on(table.websiteId, table.status),
    index("conversations_assigned_idx").on(table.assignedAgentId),
    index("conversations_last_msg_idx").on(table.lastMessageAt),
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    senderType: senderTypeEnum("sender_type").notNull(),
    senderId: uuid("sender_id"), // references users.id or contacts.id depending on senderType
    bodyText: text("body_text").notNull(),
    bodyHtml: text("body_html"),
    isInternalNote: boolean("is_internal_note").notNull().default(false),
    emailMessageId: text("email_message_id"),
    inReplyTo: text("in_reply_to"),
    attachments: jsonb("attachments").$type<MessageAttachment[]>().notNull().default([]),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("messages_conversation_created_idx").on(table.conversationId, table.createdAt),
    index("messages_email_msg_id_idx").on(table.emailMessageId),
  ]
);

export const tags = pgTable("tags", {
  id: uuid("id").defaultRandom().primaryKey(),
  websiteId: uuid("website_id").references(() => websites.id, { onDelete: "cascade" }), // null = all websites
  name: text("name").notNull(),
  color: text("color").notNull().default("#64748b"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const conversationTags = pgTable(
  "conversation_tags",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.tagId] })]
);

export const cannedResponses = pgTable("canned_responses", {
  id: uuid("id").defaultRandom().primaryKey(),
  websiteId: uuid("website_id").references(() => websites.id, { onDelete: "cascade" }), // null = global
  shortcut: text("shortcut").notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const aiHandoffEvents = pgTable("ai_handoff_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  reason: handoffReasonEnum("reason").notNull(),
  summary: text("summary").notNull(),
  aiTurnsCount: integer("ai_turns_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const knowledgeArticles = pgTable("knowledge_articles", {
  id: uuid("id").defaultRandom().primaryKey(),
  websiteId: uuid("website_id").references(() => websites.id, { onDelete: "cascade" }), // null = all websites
  title: text("title").notNull(),
  content: text("content").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// Relations
export const websitesRelations = relations(websites, ({ many }) => ({
  conversations: many(conversations),
  cannedResponses: many(cannedResponses),
  knowledgeArticles: many(knowledgeArticles),
}));

export const contactsRelations = relations(contacts, ({ many }) => ({
  conversations: many(conversations),
}));

export const usersRelations = relations(users, ({ many }) => ({
  assignedConversations: many(conversations),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  website: one(websites, {
    fields: [conversations.websiteId],
    references: [websites.id],
  }),
  contact: one(contacts, {
    fields: [conversations.contactId],
    references: [contacts.id],
  }),
  assignedAgent: one(users, {
    fields: [conversations.assignedAgentId],
    references: [users.id],
  }),
  messages: many(messages),
  conversationTags: many(conversationTags),
  handoffEvents: many(aiHandoffEvents),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
}));

export const tagsRelations = relations(tags, ({ many }) => ({
  conversationTags: many(conversationTags),
}));

export const conversationTagsRelations = relations(conversationTags, ({ one }) => ({
  conversation: one(conversations, {
    fields: [conversationTags.conversationId],
    references: [conversations.id],
  }),
  tag: one(tags, {
    fields: [conversationTags.tagId],
    references: [tags.id],
  }),
}));
