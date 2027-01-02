"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Ban,
  Bold,
  Bot,
  Check,
  ChevronDown,
  Code2,
  Copy,
  ExternalLink,
  GitMerge,
  Globe,
  Italic,
  Link2,
  List,
  ListOrdered,
  Mail,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  Sparkles,
  Tag,
  Trash2,
  Underline,
  Users,
  X,
  Zap,
} from "lucide-react";
import { AppPageHeader } from "@/components/AppPageHeader";
import {
  AUTO_RESPONDER_VARIABLES,
  DEFAULT_AUTO_RESPONDER_HTML,
} from "@/lib/auto-responder";
import { formatSignatureForEmail, signatureToPlainText } from "@/lib/signature";

export interface WidgetThemeConfig {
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

export interface AiConfig {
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

export interface WebsiteRow {
  id: string;
  name: string;
  domain: string;
  siteKey: string;
  supportEmail: string;
  inboundEmail?: string | null;
  labelName: string | null;
  labelColor: string;
  iconUrl?: string | null;
  autoResponderEnabled?: boolean;
  autoResponderMessage?: string | null;
  orderConfig?: BigQueryOrderConfig;
  widgetTheme: WidgetThemeConfig;
  aiConfig?: AiConfig;
}

export interface TagRow {
  id: string;
  websiteId?: string | null;
  name: string;
  color: string;
  usageCount: number;
}

export interface MacroRow {
  id: string;
  shortcut: string;
  title: string;
  content: string;
}

export interface KnowledgeRow {
  id: string;
  websiteId: string | null;
  title: string;
  content: string;
  isActive: boolean;
}

export interface UserRow {
  id: string;
  name: string;
  chatName?: string | null;
  signature?: string | null;
  email: string;
  role: "admin" | "agent";
}

export interface BlockedContactRow {
  id: string;
  name: string | null;
  email: string | null;
  lastSeenAt: string;
  conversationCount: number;
}

export function WebsitesManager({
  initialWebsites,
  initialTags = [],
  initialMacros = [],
  initialKnowledge = [],
  initialBlockedContacts = [],
  initialUsers = [],
  currentUser,
  geminiConfigured = false,
}: {
  initialWebsites: WebsiteRow[];
  initialTags?: TagRow[];
  initialMacros?: MacroRow[];
  initialKnowledge?: KnowledgeRow[];
  initialBlockedContacts?: BlockedContactRow[];
  initialUsers?: UserRow[];
  currentUser?: UserRow;
  geminiConfigured?: boolean;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<
    "websites" | "tags" | "macros" | "ai" | "spam" | "users"
  >("websites");
  const [showAddForm, setShowAddForm] = useState<{
    websites: boolean;
    macros: boolean;
    ai: boolean;
    spam: boolean;
    users: boolean;
  }>({
    websites: initialWebsites.length === 0,
    macros: false,
    ai: false,
    spam: false,
    users: false,
  });
  const [expandedAiWebsiteId, setExpandedAiWebsiteId] = useState<string | null>(
    initialWebsites[0]?.id ?? null
  );

  // Spam / Blocked contacts state
  const [blockedContacts, setBlockedContacts] =
    useState<BlockedContactRow[]>(initialBlockedContacts);
  const [blockEmailInput, setBlockEmailInput] = useState("");
  const [blockingEmail, setBlockingEmail] = useState(false);
  const [spamError, setSpamError] = useState<string | null>(null);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [confirmDeleteContactId, setConfirmDeleteContactId] = useState<string | null>(null);
  const [deletingContactId, setDeletingContactId] = useState<string | null>(null);

  async function handleBlockEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!blockEmailInput.trim() || blockingEmail) return;
    setSpamError(null);
    setBlockingEmail(true);
    try {
      const res = await fetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: blockEmailInput.trim(), isBlocked: true }),
      });
      const data = (await res.json()) as { contact?: BlockedContactRow; error?: string };
      if (!res.ok) {
        setSpamError(data.error ?? "Failed to block email");
      } else if (data.contact) {
        setBlockedContacts((prev) => [
          data.contact!,
          ...prev.filter((c) => c.id !== data.contact!.id),
        ]);
        setBlockEmailInput("");
        setShowAddForm((prev) => ({ ...prev, spam: false }));
      }
    } finally {
      setBlockingEmail(false);
    }
  }

  async function handleUnblockContact(contactId: string) {
    if (unblockingId) return;
    setSpamError(null);
    setUnblockingId(contactId);
    try {
      const res = await fetch(`/api/contacts/${contactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isBlocked: false }),
      });
      if (!res.ok) {
        setSpamError("Failed to unblock sender");
      } else {
        setBlockedContacts((prev) => prev.filter((c) => c.id !== contactId));
      }
    } finally {
      setUnblockingId(null);
    }
  }

  async function handleDeleteBlockedContact(contactId: string) {
    if (deletingContactId) return;
    setSpamError(null);
    setDeletingContactId(contactId);
    try {
      const res = await fetch(`/api/contacts/${contactId}`, { method: "DELETE" });
      if (!res.ok) {
        setSpamError("Failed to delete spam contact");
      } else {
        setBlockedContacts((prev) => prev.filter((c) => c.id !== contactId));
        setConfirmDeleteContactId(null);
      }
    } finally {
      setDeletingContactId(null);
    }
  }

  // Websites state
  const [websites, setWebsites] = useState<WebsiteRow[]>(initialWebsites);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [visibleEmbedIds, setVisibleEmbedIds] = useState<Record<string, boolean>>({});

  // Website edit & customization state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftSiteName, setDraftSiteName] = useState("");
  const [draftSiteDomain, setDraftSiteDomain] = useState("");
  const [draftSupportEmail, setDraftSupportEmail] = useState("");
  const [draftTheme, setDraftTheme] = useState<WidgetThemeConfig | null>(null);
  const [draftLabelName, setDraftLabelName] = useState("");
  const [draftLabelColor, setDraftLabelColor] = useState("#475569");
  const [draftIconUrl, setDraftIconUrl] = useState("");
  const [draftInboundEmail, setDraftInboundEmail] = useState("");
  const [draftAutoResponderEnabled, setDraftAutoResponderEnabled] = useState(false);
  const [draftAutoResponderMessage, setDraftAutoResponderMessage] = useState(
    DEFAULT_AUTO_RESPONDER_HTML
  );
  const autoResponderEditorRef = useRef<HTMLDivElement | null>(null);
  const [draftOrderConfig, setDraftOrderConfig] = useState<BigQueryOrderConfig>({
    enabled: false,
    dataset: "",
    customerAdminUrlTemplate: "",
    ecardAdminUrlTemplate: "",
  });
  const [savingTheme, setSavingTheme] = useState(false);
  const [savedThemeId, setSavedThemeId] = useState<string | null>(null);

  // Website delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Tags state
  const [tags, setTags] = useState<TagRow[]>(initialTags);
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState("#2563eb");
  const [newTagWebsiteId, setNewTagWebsiteId] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const [creatingTag, setCreatingTag] = useState(false);

  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editTagName, setEditTagName] = useState("");
  const [editTagColor, setEditTagColor] = useState("#64748b");
  const [editTagWebsiteId, setEditTagWebsiteId] = useState("");
  const [savingTag, setSavingTag] = useState(false);

  const [confirmDeleteTagId, setConfirmDeleteTagId] = useState<string | null>(null);
  const [deletingTagId, setDeletingTagId] = useState<string | null>(null);

  const [mergeSourceId, setMergeSourceId] = useState<string>("");
  const [mergeTargetId, setMergeTargetId] = useState<string>("");
  const [merging, setMerging] = useState(false);

  // Macros (Canned Responses) state
  const [macros, setMacros] = useState<MacroRow[]>(initialMacros);
  const [newMacroTitle, setNewMacroTitle] = useState("");
  const [newMacroShortcut, setNewMacroShortcut] = useState("");
  const [newMacroContent, setNewMacroContent] = useState("");
  const [creatingMacro, setCreatingMacro] = useState(false);
  const [macroError, setMacroError] = useState<string | null>(null);
  const [editingMacroId, setEditingMacroId] = useState<string | null>(null);
  const [editMacroTitle, setEditMacroTitle] = useState("");
  const [editMacroShortcut, setEditMacroShortcut] = useState("");
  const [editMacroContent, setEditMacroContent] = useState("");
  const [savingMacro, setSavingMacro] = useState(false);
  const [confirmDeleteMacroId, setConfirmDeleteMacroId] = useState<string | null>(null);
  const [deletingMacroId, setDeletingMacroId] = useState<string | null>(null);

  async function handleCreateMacro(e: React.FormEvent) {
    e.preventDefault();
    if (!newMacroTitle.trim() || !newMacroShortcut.trim() || !newMacroContent.trim() || creatingMacro) return;
    setMacroError(null);
    setCreatingMacro(true);
    try {
      const res = await fetch("/api/canned-responses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newMacroTitle.trim(),
          shortcut: newMacroShortcut.trim(),
          content: newMacroContent.trim(),
        }),
      });
      const data = (await res.json()) as { cannedResponse?: MacroRow; error?: string };
      if (!res.ok) {
        setMacroError(data.error ?? "Failed to create macro");
      } else if (data.cannedResponse) {
        setMacros((prev) =>
          [...prev, data.cannedResponse!].sort((a, b) => a.title.localeCompare(b.title))
        );
        setNewMacroTitle("");
        setNewMacroShortcut("");
        setNewMacroContent("");
      }
    } finally {
      setCreatingMacro(false);
    }
  }

  function startEditMacro(m: MacroRow) {
    setEditingMacroId(m.id);
    setEditMacroTitle(m.title);
    setEditMacroShortcut(m.shortcut);
    setEditMacroContent(m.content);
    setMacroError(null);
  }

  async function handleSaveMacro(macroId: string) {
    if (!editMacroTitle.trim() || !editMacroShortcut.trim() || !editMacroContent.trim() || savingMacro) return;
    setMacroError(null);
    setSavingMacro(true);
    try {
      const res = await fetch(`/api/canned-responses/${macroId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editMacroTitle.trim(),
          shortcut: editMacroShortcut.trim(),
          content: editMacroContent.trim(),
        }),
      });
      const data = (await res.json()) as { cannedResponse?: MacroRow; error?: string };
      if (!res.ok) {
        setMacroError(data.error ?? "Failed to update macro");
      } else if (data.cannedResponse) {
        setMacros((prev) =>
          prev
            .map((m) => (m.id === macroId ? data.cannedResponse! : m))
            .sort((a, b) => a.title.localeCompare(b.title))
        );
        setEditingMacroId(null);
      }
    } finally {
      setSavingMacro(false);
    }
  }

  async function handleDeleteMacro(macroId: string) {
    if (deletingMacroId) return;
    setMacroError(null);
    setDeletingMacroId(macroId);
    try {
      const res = await fetch(`/api/canned-responses/${macroId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setMacroError(data.error ?? "Failed to delete macro");
      } else {
        setMacros((prev) => prev.filter((m) => m.id !== macroId));
        setConfirmDeleteMacroId(null);
      }
    } finally {
      setDeletingMacroId(null);
    }
  }

  // AI & Knowledge Base state
  const [knowledge, setKnowledge] = useState<KnowledgeRow[]>(initialKnowledge);
  const [aiDrafts, setAiDrafts] = useState<Record<string, AiConfig>>(() =>
    Object.fromEntries(
      initialWebsites.map((w) => [
        w.id,
        w.aiConfig ?? {
          enabled: true,
          personaName: "Support Assistant",
          systemInstructions: "Be helpful, concise, and escalate to a human agent if unsure.",
          maxTurnsBeforeHandoff: 5,
          autoReplyEmail: false,
        },
      ])
    )
  );
  const [savingAiId, setSavingAiId] = useState<string | null>(null);
  const [savedAiId, setSavedAiId] = useState<string | null>(null);
  const [kbWebsiteId, setKbWebsiteId] = useState<string>("");
  const [kbTitle, setKbTitle] = useState("");
  const [kbContent, setKbContent] = useState("");
  const [creatingKb, setCreatingKb] = useState(false);
  const [kbError, setKbError] = useState<string | null>(null);
  const [showImportKb, setShowImportKb] = useState(false);
  const [importKbWebsiteId, setImportKbWebsiteId] = useState<string>("");
  const [importKbUrls, setImportKbUrls] = useState("");
  const [importKbMaxPages, setImportKbMaxPages] = useState(20);
  const [importingKb, setImportingKb] = useState(false);
  const [importKbResult, setImportKbResult] = useState<string | null>(null);
  const [editingKbId, setEditingKbId] = useState<string | null>(null);
  const [editKbWebsiteId, setEditKbWebsiteId] = useState<string>("");
  const [editKbTitle, setEditKbTitle] = useState("");
  const [editKbContent, setEditKbContent] = useState("");
  const [savingKb, setSavingKb] = useState(false);
  const [confirmDeleteKbId, setConfirmDeleteKbId] = useState<string | null>(null);
  const [deletingKbId, setDeletingKbId] = useState<string | null>(null);

  async function handleSaveAiConfig(websiteId: string) {
    const draft = aiDrafts[websiteId];
    if (!draft || savingAiId) return;
    setSavingAiId(websiteId);
    setKbError(null);
    try {
      const res = await fetch(`/api/websites/${websiteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aiConfig: draft }),
      });
      const data = (await res.json()) as { website?: WebsiteRow; error?: string };
      if (!res.ok) {
        setKbError(data.error ?? "Failed to save AI settings");
      } else if (data.website) {
        setWebsites((prev) =>
          prev.map((w) => (w.id === websiteId ? data.website! : w))
        );
        setSavedAiId(websiteId);
        setTimeout(() => setSavedAiId((id) => (id === websiteId ? null : id)), 2000);
      }
    } finally {
      setSavingAiId(null);
    }
  }

  async function handleCreateKb(e: React.FormEvent) {
    e.preventDefault();
    if (!kbTitle.trim() || !kbContent.trim() || creatingKb) return;
    setKbError(null);
    setCreatingKb(true);
    try {
      const res = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          websiteId: kbWebsiteId || null,
          title: kbTitle.trim(),
          content: kbContent.trim(),
        }),
      });
      const data = (await res.json()) as { article?: KnowledgeRow; error?: string };
      if (!res.ok) {
        setKbError(data.error ?? "Failed to create article");
      } else if (data.article) {
        setKnowledge((prev) =>
          [...prev, data.article!].sort((a, b) => a.title.localeCompare(b.title))
        );
        setKbTitle("");
        setKbContent("");
      }
    } finally {
      setCreatingKb(false);
    }
  }

  async function handleImportKb(e: React.FormEvent) {
    e.preventDefault();
    const urls = importKbUrls
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length === 0 || importingKb) return;
    setKbError(null);
    setImportKbResult(null);
    setImportingKb(true);
    try {
      const res = await fetch("/api/knowledge/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          websiteId: importKbWebsiteId || null,
          urls,
          maxPages: importKbMaxPages,
        }),
      });
      const data = (await res.json()) as {
        imported?: KnowledgeRow[];
        updated?: KnowledgeRow[];
        skipped?: Array<{ url: string; reason: string }>;
        error?: string;
      };
      if (!res.ok) {
        setKbError(data.error ?? "Failed to import website pages");
      } else {
        const importedList = data.imported ?? [];
        const updatedList = data.updated ?? [];
        const skippedCount = data.skipped?.length ?? 0;
        setKnowledge((prev) => {
          const updatedMap = new Map(updatedList.map((a) => [a.id, a]));
          const next = prev.map((a) => updatedMap.get(a.id) ?? a);
          return [...next, ...importedList].sort((a, b) =>
            a.title.localeCompare(b.title)
          );
        });
        setImportKbResult(
          `Imported ${importedList.length}, updated ${updatedList.length}${
            skippedCount > 0 ? `, skipped ${skippedCount}` : ""
          }.`
        );
      }
    } finally {
      setImportingKb(false);
    }
  }

  function startEditKb(a: KnowledgeRow) {
    setEditingKbId(a.id);
    setEditKbWebsiteId(a.websiteId ?? "");
    setEditKbTitle(a.title);
    setEditKbContent(a.content);
    setKbError(null);
  }

  async function handleSaveKb(articleId: string) {
    if (!editKbTitle.trim() || !editKbContent.trim() || savingKb) return;
    setKbError(null);
    setSavingKb(true);
    try {
      const res = await fetch(`/api/knowledge/${articleId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          websiteId: editKbWebsiteId || null,
          title: editKbTitle.trim(),
          content: editKbContent.trim(),
        }),
      });
      const data = (await res.json()) as { article?: KnowledgeRow; error?: string };
      if (!res.ok) {
        setKbError(data.error ?? "Failed to update article");
      } else if (data.article) {
        setKnowledge((prev) =>
          prev
            .map((a) => (a.id === articleId ? data.article! : a))
            .sort((a, b) => a.title.localeCompare(b.title))
        );
        setEditingKbId(null);
      }
    } finally {
      setSavingKb(false);
    }
  }

  async function handleToggleKbActive(a: KnowledgeRow) {
    const res = await fetch(`/api/knowledge/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !a.isActive }),
    });
    if (res.ok) {
      const data = (await res.json()) as { article?: KnowledgeRow };
      if (data.article) {
        setKnowledge((prev) =>
          prev.map((item) => (item.id === a.id ? data.article! : item))
        );
      }
    }
  }

  async function handleDeleteKb(articleId: string) {
    if (deletingKbId) return;
    setKbError(null);
    setDeletingKbId(articleId);
    try {
      const res = await fetch(`/api/knowledge/${articleId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setKbError(data.error ?? "Failed to delete article");
      } else {
        setKnowledge((prev) => prev.filter((a) => a.id !== articleId));
        setConfirmDeleteKbId(null);
      }
    } finally {
      setDeletingKbId(null);
    }
  }

  // Users state (admin-only)
  const [usersList, setUsersList] = useState<UserRow[]>(initialUsers);
  const [newUserName, setNewUserName] = useState("");
  const [newUserChatName, setNewUserChatName] = useState("");
  const [newUserSignature, setNewUserSignature] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<"admin" | "agent">("agent");
  const [userError, setUserError] = useState<string | null>(null);
  const [creatingUser, setCreatingUser] = useState(false);

  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserName, setEditUserName] = useState("");
  const [editUserChatName, setEditUserChatName] = useState("");
  const [editUserSignature, setEditUserSignature] = useState("");
  const [editUserRole, setEditUserRole] = useState<"admin" | "agent">("agent");
  const [editUserPassword, setEditUserPassword] = useState("");
  const [savingUser, setSavingUser] = useState(false);

  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !domain.trim() || !supportEmail.trim() || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/websites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          domain: domain.trim(),
          supportEmail: supportEmail.trim(),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { website: WebsiteRow };
        setWebsites((prev) => [...prev, data.website]);
        setName("");
        setDomain("");
        setSupportEmail("");
      }
    } finally {
      setSaving(false);
    }
  }

  function startCustomize(site: WebsiteRow) {
    if (editingId === site.id) {
      setEditingId(null);
      setDraftTheme(null);
      return;
    }
    setEditingId(site.id);
    setDraftSiteName(site.name);
    setDraftSiteDomain(site.domain);
    setDraftSupportEmail(site.supportEmail);
    setDraftTheme({
      ...site.widgetTheme,
      enabled: site.widgetTheme.enabled !== false,
      headerColor: site.widgetTheme.headerColor || site.widgetTheme.primaryColor || "#2563eb",
      customerMessageColor:
        site.widgetTheme.customerMessageColor || site.widgetTheme.primaryColor || "#2563eb",
      sendButtonColor:
        site.widgetTheme.sendButtonColor ||
        site.widgetTheme.accentColor ||
        site.widgetTheme.primaryColor ||
        "#2563eb",
    });
    setDraftLabelName(site.labelName ?? "");
    setDraftLabelColor(site.labelColor || "#475569");
    setDraftIconUrl(site.iconUrl ?? "");
    setDraftInboundEmail(site.inboundEmail ?? "");
    setDraftAutoResponderEnabled(Boolean(site.autoResponderEnabled));
    const initialAutoMsg =
      site.autoResponderMessage?.trim() || DEFAULT_AUTO_RESPONDER_HTML;
    setDraftAutoResponderMessage(initialAutoMsg);
    setDraftOrderConfig({
      enabled: Boolean(site.orderConfig?.enabled),
      dataset: site.orderConfig?.dataset ?? "",
      customerAdminUrlTemplate: site.orderConfig?.customerAdminUrlTemplate ?? "",
      ecardAdminUrlTemplate: site.orderConfig?.ecardAdminUrlTemplate ?? "",
    });
    requestAnimationFrame(() => {
      if (autoResponderEditorRef.current) {
        autoResponderEditorRef.current.innerHTML = initialAutoMsg;
      }
    });
  }

  function handleIconFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        const maxDim = 128;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          setDraftIconUrl(canvas.toDataURL("image/png"));
        } else {
          setDraftIconUrl(dataUrl);
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  function syncAutoResponderEditor() {
    if (autoResponderEditorRef.current) {
      setDraftAutoResponderMessage(autoResponderEditorRef.current.innerHTML);
    }
  }

  function applyAutoResponderFormat(command: string, value?: string) {
    const editor = autoResponderEditorRef.current;
    if (!editor) return;
    editor.focus();
    if (command === "createLink") {
      const url = window.prompt("Enter link URL (https://... or mailto:...)");
      if (!url) return;
      const trimmed = url.trim();
      if (!/^(https?:\/\/|mailto:)/i.test(trimmed)) return;
      document.execCommand("createLink", false, trimmed);
    } else {
      document.execCommand(command, false, value);
    }
    syncAutoResponderEditor();
  }

  function insertAutoResponderVariable(token: string) {
    const editor = autoResponderEditorRef.current;
    if (!editor) return;
    editor.focus();
    document.execCommand("insertText", false, token);
    syncAutoResponderEditor();
  }

  function resetAutoResponderDefault() {
    setDraftAutoResponderMessage(DEFAULT_AUTO_RESPONDER_HTML);
    if (autoResponderEditorRef.current) {
      autoResponderEditorRef.current.innerHTML = DEFAULT_AUTO_RESPONDER_HTML;
    }
  }

  async function handleSaveTheme(siteId: string) {
    if (!draftTheme || savingTheme) return;
    setSavingTheme(true);
    try {
      const latestHtml =
        autoResponderEditorRef.current?.innerHTML ?? draftAutoResponderMessage;
      const res = await fetch(`/api/websites/${siteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draftSiteName.trim() || undefined,
          domain: draftSiteDomain.trim() || undefined,
          supportEmail: draftSupportEmail.trim() || undefined,
          inboundEmail: draftInboundEmail.trim() || null,
          labelName: draftLabelName.trim() || null,
          labelColor: draftLabelColor,
          iconUrl: draftIconUrl.trim() || null,
          autoResponderEnabled: draftAutoResponderEnabled,
          autoResponderMessage: latestHtml.trim() || null,
          orderConfig: {
            enabled: draftOrderConfig.enabled,
            dataset: draftOrderConfig.dataset?.trim() || undefined,
            customerAdminUrlTemplate:
              draftOrderConfig.customerAdminUrlTemplate?.trim() || undefined,
            ecardAdminUrlTemplate:
              draftOrderConfig.ecardAdminUrlTemplate?.trim() || undefined,
          },
          widgetTheme: draftTheme,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { website: WebsiteRow };
        setWebsites((prev) => prev.map((w) => (w.id === siteId ? data.website : w)));
        setSavedThemeId(siteId);
        setTimeout(() => setSavedThemeId(null), 2000);
      }
    } finally {
      setSavingTheme(false);
    }
  }

  async function handleDelete(siteId: string) {
    if (deletingId) return;
    setDeletingId(siteId);
    try {
      const res = await fetch(`/api/websites/${siteId}`, { method: "DELETE" });
      if (res.ok) {
        setWebsites((prev) => prev.filter((w) => w.id !== siteId));
        setConfirmDeleteId(null);
        if (editingId === siteId) {
          setEditingId(null);
          setDraftTheme(null);
        }
      }
    } finally {
      setDeletingId(null);
    }
  }

  function toggleEmbedVisible(siteId: string) {
    setVisibleEmbedIds((prev) => ({ ...prev, [siteId]: !prev[siteId] }));
  }

  function getEmbedCode(siteKey: string) {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://your-app.up.railway.app";
    return `<script src="${origin}/widget.js" data-site-key="${siteKey}" async></script>`;
  }

  function getContactFormEmbedCode(siteKey: string) {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://your-app.up.railway.app";
    return `<script src="${origin}/contact-form.js" data-site-key="${siteKey}" async></script>`;
  }

  function handleCopy(id: string, siteKey: string) {
    navigator.clipboard.writeText(getEmbedCode(siteKey));
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  function handleCopyForm(id: string, siteKey: string) {
    navigator.clipboard.writeText(getContactFormEmbedCode(siteKey));
    setCopiedId(`form:${id}`);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function refreshTags() {
    const res = await fetch("/api/tags");
    if (res.ok) {
      const data = (await res.json()) as { tags: TagRow[] };
      setTags(data.tags);
    }
  }

  async function handleCreateTag(e: React.FormEvent) {
    e.preventDefault();
    if (!newTagName.trim() || creatingTag) return;
    setTagError(null);
    setCreatingTag(true);
    try {
      const res = await fetch("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newTagName.trim(),
          color: newTagColor,
          websiteId: newTagWebsiteId || null,
        }),
      });
      const data = (await res.json()) as { tag?: TagRow; error?: string };
      if (!res.ok) {
        setTagError(data.error ?? "Failed to create tag");
      } else if (data.tag) {
        setTags((prev) =>
          [...prev, data.tag!].sort((a, b) => a.name.localeCompare(b.name))
        );
        setNewTagName("");
        setNewTagWebsiteId("");
      }
    } finally {
      setCreatingTag(false);
    }
  }

  function startEditTag(tag: TagRow) {
    setEditingTagId(tag.id);
    setEditTagName(tag.name);
    setEditTagColor(tag.color);
    setEditTagWebsiteId(tag.websiteId ?? "");
    setTagError(null);
  }

  async function handleSaveTag(tagId: string) {
    if (!editTagName.trim() || savingTag) return;
    setTagError(null);
    setSavingTag(true);
    try {
      const res = await fetch(`/api/tags/${tagId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editTagName.trim(),
          color: editTagColor,
          websiteId: editTagWebsiteId || null,
        }),
      });
      const data = (await res.json()) as {
        tag?: { id: string; websiteId?: string | null; name: string; color: string };
        error?: string;
      };
      if (!res.ok) {
        setTagError(data.error ?? "Failed to update tag");
      } else if (data.tag) {
        setTags((prev) =>
          prev
            .map((t) =>
              t.id === tagId
                ? {
                    ...t,
                    websiteId: data.tag!.websiteId ?? null,
                    name: data.tag!.name,
                    color: data.tag!.color,
                  }
                : t
            )
            .sort((a, b) => a.name.localeCompare(b.name))
        );
        setEditingTagId(null);
      }
    } finally {
      setSavingTag(false);
    }
  }

  async function handleDeleteTag(tagId: string) {
    if (deletingTagId) return;
    setDeletingTagId(tagId);
    try {
      const res = await fetch(`/api/tags/${tagId}`, { method: "DELETE" });
      if (res.ok) {
        setTags((prev) => prev.filter((t) => t.id !== tagId));
        setConfirmDeleteTagId(null);
        if (mergeSourceId === tagId) setMergeSourceId("");
        if (mergeTargetId === tagId) setMergeTargetId("");
      }
    } finally {
      setDeletingTagId(null);
    }
  }

  async function handleMergeTags(e: React.FormEvent) {
    e.preventDefault();
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId || merging) {
      return;
    }
    setTagError(null);
    setMerging(true);
    try {
      const res = await fetch("/api/tags/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceTagId: mergeSourceId, targetTagId: mergeTargetId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setTagError(data.error ?? "Failed to merge tags");
      } else {
        setMergeSourceId("");
        setMergeTargetId("");
        await refreshTags();
      }
    } finally {
      setMerging(false);
    }
  }

  const newUserSigEditorRef = useRef<HTMLDivElement | null>(null);
  const editUserSigEditorRef = useRef<HTMLDivElement | null>(null);

  function applySignatureFormat(
    editor: HTMLDivElement | null,
    onSync: (html: string) => void,
    command: string,
    value?: string
  ) {
    if (!editor) return;
    editor.focus();
    if (command === "createLink") {
      const url = window.prompt("Enter link URL (https://... or mailto:...)");
      if (!url) return;
      const trimmed = url.trim();
      if (!/^(https?:\/\/|mailto:)/i.test(trimmed)) return;
      document.execCommand("createLink", false, trimmed);
    } else {
      document.execCommand(command, false, value);
    }
    onSync(editor.innerHTML);
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!newUserName.trim() || !newUserEmail.trim() || newUserPassword.length < 6 || creatingUser) {
      return;
    }
    setUserError(null);
    setCreatingUser(true);
    try {
      const rawSig = newUserSigEditorRef.current?.innerHTML ?? newUserSignature;
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newUserName.trim(),
          chatName: newUserChatName.trim() || null,
          signature: rawSig.trim() || null,
          email: newUserEmail.trim(),
          password: newUserPassword,
          role: newUserRole,
        }),
      });
      const data = (await res.json()) as { user?: UserRow; error?: string };
      if (!res.ok) {
        setUserError(data.error ?? "Failed to create user");
      } else if (data.user) {
        setUsersList((prev) =>
          [...prev, data.user!].sort((a, b) => a.name.localeCompare(b.name))
        );
        setNewUserName("");
        setNewUserChatName("");
        setNewUserSignature("");
        if (newUserSigEditorRef.current) {
          newUserSigEditorRef.current.innerHTML = "";
        }
        setNewUserEmail("");
        setNewUserPassword("");
        setNewUserRole("agent");
      }
    } finally {
      setCreatingUser(false);
    }
  }

  function startEditUser(u: UserRow) {
    setEditingUserId(u.id);
    setEditUserName(u.name);
    setEditUserChatName(u.chatName ?? "");
    const initialHtml = u.signature?.trim()
      ? formatSignatureForEmail(u.signature, "").html
      : "";
    setEditUserSignature(initialHtml);
    setEditUserRole(u.role);
    setEditUserPassword("");
    setUserError(null);
    requestAnimationFrame(() => {
      if (editUserSigEditorRef.current) {
        editUserSigEditorRef.current.innerHTML = initialHtml;
      }
    });
  }

  async function handleSaveUser(userId: string) {
    if (!editUserName.trim() || savingUser) return;
    setUserError(null);
    setSavingUser(true);
    try {
      const rawSig = editUserSigEditorRef.current?.innerHTML ?? editUserSignature;
      const res = await fetch(`/api/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editUserName.trim(),
          chatName: editUserChatName.trim() || null,
          signature: rawSig.trim() || null,
          role: editUserRole,
          password: editUserPassword || undefined,
        }),
      });
      const data = (await res.json()) as { user?: UserRow; error?: string };
      if (!res.ok) {
        setUserError(data.error ?? "Failed to update user");
      } else if (data.user) {
        setUsersList((prev) =>
          prev
            .map((u) => (u.id === userId ? data.user! : u))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
        setEditingUserId(null);
      }
    } finally {
      setSavingUser(false);
    }
  }

  async function handleDeleteUser(userId: string) {
    if (deletingUserId) return;
    setUserError(null);
    setDeletingUserId(userId);
    try {
      const res = await fetch(`/api/users/${userId}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setUserError(data.error ?? "Failed to delete user");
      } else {
        setUsersList((prev) => prev.filter((u) => u.id !== userId));
        setConfirmDeleteUserId(null);
      }
    } finally {
      setDeletingUserId(null);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-[env(safe-area-inset-bottom)] dark:bg-slate-950">
      <AppPageHeader
        currentUser={currentUser}
        activePage="settings"
        subtitle="Settings & Configuration"
      />
      <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
        {/* Settings Navigation Tabs */}
        <div className="flex gap-1.5 overflow-x-auto whitespace-nowrap rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          {(
            [
              { id: "websites", label: "Websites", icon: Globe, count: websites.length },
              { id: "tags", label: "Tags", icon: Tag, count: tags.length },
              { id: "macros", label: "Macros", icon: Zap, count: macros.length },
              { id: "ai", label: "AI & Knowledge", icon: Sparkles, count: knowledge.length },
              { id: "spam", label: "Spam & Blocked", icon: Ban, count: blockedContacts.length },
              ...(currentUser?.role === "admin"
                ? [{ id: "users" as const, label: "Users", icon: Users, count: usersList.length }]
                : []),
            ] as Array<{
              id: "websites" | "tags" | "macros" | "ai" | "spam" | "users";
              label: string;
              icon: typeof Globe;
              count: number;
            }>
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  isActive
                    ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                    isActive
                      ? "bg-blue-100 text-blue-700 dark:bg-blue-900/70 dark:text-blue-200"
                      : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {activeTab === "websites" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Connected Websites
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage chat widgets, branding, and inbound support email addresses.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setShowAddForm((prev) => ({ ...prev, websites: !prev.websites }))
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
              >
                {showAddForm.websites ? (
                  <>
                    <X className="h-3.5 w-3.5" />
                    Close
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    Add Website
                  </>
                )}
              </button>
            </div>

            {/* Add Website Form */}
            {showAddForm.websites && (
              <form
                onSubmit={async (e) => {
                  await handleCreate(e);
                  setShowAddForm((prev) => ({ ...prev, websites: false }));
                }}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  New Website
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Brand Name (e.g. My Shop)"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    required
                  />
                  <input
                    type="text"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="Domain (e.g. myshop.co.uk)"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    required
                  />
                  <input
                    type="email"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder="Support Email (e.g. help@myshop.co.uk)"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    required
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {saving ? "Adding..." : "Add Website"}
                  </button>
                </div>
              </form>
            )}

            {/* Websites List */}
            <div className="space-y-3">
              {websites.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                  No websites configured yet. Add one above to get started.
                </div>
              ) : (
                websites.map((w) => {
                  const isEditing = editingId === w.id && draftTheme !== null;
                  const isConfirmingDelete = confirmDeleteId === w.id;
                  const showEmbed = Boolean(visibleEmbedIds[w.id]);

                  return (
                    <div
                      key={w.id}
                      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          {w.iconUrl ? (
                            <img
                              src={w.iconUrl}
                              alt={w.name}
                              className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                            />
                          ) : (
                            <div
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white"
                              style={{ backgroundColor: w.widgetTheme?.primaryColor || "#2563eb" }}
                            >
                              <Globe className="h-4 w-4" />
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {w.name}
                              </h3>
                              <span
                                className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                                style={{ backgroundColor: w.labelColor || "#475569" }}
                              >
                                {w.labelName || w.name}
                              </span>
                              {w.widgetTheme?.enabled === false && (
                                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                  Widget Off
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {w.domain} &middot; {w.supportEmail}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleEmbedVisible(w.id)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                              showEmbed
                                ? "border-slate-400 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            }`}
                          >
                            <Code2 className="h-3.5 w-3.5" />
                            {showEmbed ? "Hide Embed Code" : "Show Embed Code"}
                          </button>

                          <button
                            type="button"
                            onClick={() => startCustomize(w)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                              isEditing
                                ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            }`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>

                          <Link
                            href={`/widget-demo?siteKey=${encodeURIComponent(w.siteKey)}`}
                            target="_blank"
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            Test Widget
                          </Link>

                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(w.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      </div>

                      {/* Edit & Customization Panel */}
                      {isEditing && draftTheme && (
                        <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
                          <div className="grid grid-cols-1 gap-3 border-b border-slate-200 pb-3 dark:border-slate-700 sm:grid-cols-3">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Site Name
                              </label>
                              <input
                                type="text"
                                value={draftSiteName}
                                onChange={(e) => setDraftSiteName(e.target.value)}
                                placeholder="Brand Name"
                                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Domain
                              </label>
                              <input
                                type="text"
                                value={draftSiteDomain}
                                onChange={(e) => setDraftSiteDomain(e.target.value)}
                                placeholder="example.com"
                                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Support Email
                              </label>
                              <input
                                type="email"
                                value={draftSupportEmail}
                                onChange={(e) => setDraftSupportEmail(e.target.value)}
                                placeholder="support@example.com"
                                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900">
                            <div className="flex items-center gap-3">
                              {draftIconUrl ? (
                                <img
                                  src={draftIconUrl}
                                  alt={draftSiteName || w.name}
                                  className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                                />
                              ) : (
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-slate-800">
                                  <Globe className="h-4 w-4" />
                                </div>
                              )}
                              <div>
                                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                                  Website Icon
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Shown next to the subject when viewing email tickets.
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <label className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                                Upload Icon
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/gif"
                                  onChange={handleIconFileChange}
                                  className="hidden"
                                />
                              </label>
                              {draftIconUrl && (
                                <button
                                  type="button"
                                  onClick={() => setDraftIconUrl("")}
                                  className="rounded-md border border-red-200 px-2 py-1.5 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                            <div>
                              <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                                Show Chat Widget on Website
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Turn off to hide the chat launcher and widget on this site without removing the embed code.
                              </p>
                            </div>
                            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                              <input
                                type="checkbox"
                                checked={draftTheme.enabled !== false}
                                onChange={(e) =>
                                  setDraftTheme({ ...draftTheme, enabled: e.target.checked })
                                }
                                className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                              />
                              <span>{draftTheme.enabled !== false ? "On" : "Off"}</span>
                            </label>
                          </div>

                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Launcher Button Color
                              </label>
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  type="color"
                                  value={draftTheme.primaryColor}
                                  onChange={(e) =>
                                    setDraftTheme({ ...draftTheme, primaryColor: e.target.value })
                                  }
                                  className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={draftTheme.primaryColor}
                                  onChange={(e) =>
                                    setDraftTheme({ ...draftTheme, primaryColor: e.target.value })
                                  }
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Widget Position
                              </label>
                              <select
                                value={draftTheme.position}
                                onChange={(e) =>
                                  setDraftTheme({
                                    ...draftTheme,
                                    position: e.target.value as "bottom-right" | "bottom-left",
                                  })
                                }
                                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              >
                                <option value="bottom-right">Bottom Right</option>
                                <option value="bottom-left">Bottom Left</option>
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Header Bar Color
                              </label>
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  type="color"
                                  value={draftTheme.headerColor || draftTheme.primaryColor}
                                  onChange={(e) =>
                                    setDraftTheme({ ...draftTheme, headerColor: e.target.value })
                                  }
                                  className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={draftTheme.headerColor || draftTheme.primaryColor}
                                  onChange={(e) =>
                                    setDraftTheme({ ...draftTheme, headerColor: e.target.value })
                                  }
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Customer Message Color
                              </label>
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  type="color"
                                  value={draftTheme.customerMessageColor || draftTheme.primaryColor}
                                  onChange={(e) =>
                                    setDraftTheme({
                                      ...draftTheme,
                                      customerMessageColor: e.target.value,
                                    })
                                  }
                                  className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={draftTheme.customerMessageColor || draftTheme.primaryColor}
                                  onChange={(e) =>
                                    setDraftTheme({
                                      ...draftTheme,
                                      customerMessageColor: e.target.value,
                                    })
                                  }
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Send Button Color
                              </label>
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  type="color"
                                  value={
                                    draftTheme.sendButtonColor ||
                                    draftTheme.accentColor ||
                                    draftTheme.primaryColor
                                  }
                                  onChange={(e) =>
                                    setDraftTheme({
                                      ...draftTheme,
                                      sendButtonColor: e.target.value,
                                    })
                                  }
                                  className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={
                                    draftTheme.sendButtonColor ||
                                    draftTheme.accentColor ||
                                    draftTheme.primaryColor
                                  }
                                  onChange={(e) =>
                                    setDraftTheme({
                                      ...draftTheme,
                                      sendButtonColor: e.target.value,
                                    })
                                  }
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                              Initial Greeting Message
                            </label>
                            <input
                              type="text"
                              value={draftTheme.greeting}
                              onChange={(e) =>
                                setDraftTheme({ ...draftTheme, greeting: e.target.value })
                              }
                              placeholder="Hi there! How can we help you today?"
                              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </div>

                          <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-3 dark:border-slate-700 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Inbox List Label Name
                              </label>
                              <input
                                type="text"
                                value={draftLabelName}
                                onChange={(e) => setDraftLabelName(e.target.value)}
                                placeholder={w.name}
                                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Inbox List Label Color
                              </label>
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  type="color"
                                  value={draftLabelColor}
                                  onChange={(e) => setDraftLabelColor(e.target.value)}
                                  className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={draftLabelColor}
                                  onChange={(e) => setDraftLabelColor(e.target.value)}
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                                <span
                                  className="shrink-0 rounded px-2 py-1 text-[10px] font-semibold text-white"
                                  style={{ backgroundColor: draftLabelColor }}
                                >
                                  {draftLabelName.trim() || w.name}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Resend Inbound Email Alias (forward Office 365 emails here)
                        </label>
                        <input
                          type="email"
                          value={draftInboundEmail}
                          onChange={(e) => setDraftInboundEmail(e.target.value)}
                          placeholder="e.g. ecardshak@uatiomela.resend.app"
                          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>

                      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2">
                            <Mail className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                            <div>
                              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                Inbound Email Auto-Responder
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Automatically send a confirmation email with the ticket number when a new email arrives.
                              </p>
                            </div>
                          </div>
                          <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            <input
                              type="checkbox"
                              checked={draftAutoResponderEnabled}
                              onChange={(e) =>
                                setDraftAutoResponderEnabled(e.target.checked)
                              }
                              className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                            />
                            <span>{draftAutoResponderEnabled ? "On" : "Off"}</span>
                          </label>
                        </div>

                        <div
                          className={`space-y-2 transition-opacity ${
                            draftAutoResponderEnabled ? "opacity-100" : "opacity-60"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1">
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => applyAutoResponderFormat("bold")}
                                title="Bold"
                                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Bold className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => applyAutoResponderFormat("italic")}
                                title="Italic"
                                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Italic className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => applyAutoResponderFormat("underline")}
                                title="Underline"
                                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Underline className="h-3.5 w-3.5" />
                              </button>
                              <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() =>
                                  applyAutoResponderFormat("insertUnorderedList")
                                }
                                title="Bullet list"
                                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <List className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() =>
                                  applyAutoResponderFormat("insertOrderedList")
                                }
                                title="Numbered list"
                                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <ListOrdered className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => applyAutoResponderFormat("createLink")}
                                title="Insert link"
                                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Link2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={resetAutoResponderDefault}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Reset default
                            </button>
                          </div>

                          <div
                            ref={autoResponderEditorRef}
                            contentEditable
                            role="textbox"
                            aria-multiline="true"
                            onInput={syncAutoResponderEditor}
                            className="min-h-[140px] max-h-64 overflow-y-auto rounded-md border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs leading-relaxed text-slate-800 outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:bg-slate-950 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_a]:text-blue-600 [&_a]:underline"
                          />

                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              Insert variable:
                            </span>
                            {AUTO_RESPONDER_VARIABLES.map((v) => (
                              <button
                                key={v.token}
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => insertAutoResponderVariable(v.token)}
                                className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-700 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
                                title={`Insert ${v.token}`}
                              >
                                {v.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2">
                            <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                            <div>
                              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                Order History &amp; Admin Links (BigQuery)
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Enable BigQuery customer lookup and optional links to your external admin panel for this site.
                              </p>
                            </div>
                          </div>
                          <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            <input
                              type="checkbox"
                              checked={draftOrderConfig.enabled}
                              onChange={(e) =>
                                setDraftOrderConfig({
                                  ...draftOrderConfig,
                                  enabled: e.target.checked,
                                })
                              }
                              className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                            />
                            <span>{draftOrderConfig.enabled ? "On" : "Off"}</span>
                          </label>
                        </div>

                        {draftOrderConfig.enabled && (
                          <div className="space-y-2.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                BigQuery Dataset (optional)
                              </label>
                              <input
                                type="text"
                                value={draftOrderConfig.dataset ?? ""}
                                onChange={(e) =>
                                  setDraftOrderConfig({
                                    ...draftOrderConfig,
                                    dataset: e.target.value,
                                  })
                                }
                                placeholder="e.g. aws_ecardshack or aws_eco2greetings (auto-detected if blank)"
                                className="mt-1 w-full rounded-md border border-slate-200 bg-slate-50/50 px-3 py-1.5 text-xs font-mono outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Customer Admin URL Template
                              </label>
                              <input
                                type="url"
                                value={draftOrderConfig.customerAdminUrlTemplate ?? ""}
                                onChange={(e) =>
                                  setDraftOrderConfig({
                                    ...draftOrderConfig,
                                    customerAdminUrlTemplate: e.target.value,
                                  })
                                }
                                placeholder="https://admin.ecardshack.com/admin/users/edit/{{user_id}}"
                                className="mt-1 w-full rounded-md border border-slate-200 bg-slate-50/50 px-3 py-1.5 text-xs font-mono outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100"
                              />
                              <p className="mt-0.5 text-[10px] text-slate-400">
                                Use <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{"{{user_id}}"}</code> for the customer&apos;s BigQuery user ID.
                              </p>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                eCard Admin URL Template
                              </label>
                              <input
                                type="url"
                                value={draftOrderConfig.ecardAdminUrlTemplate ?? ""}
                                onChange={(e) =>
                                  setDraftOrderConfig({
                                    ...draftOrderConfig,
                                    ecardAdminUrlTemplate: e.target.value,
                                  })
                                }
                                placeholder="https://admin.ecardshack.com/admin/user_ecard/update/{{ecard_id}}/{{user_id}}"
                                className="mt-1 w-full rounded-md border border-slate-200 bg-slate-50/50 px-3 py-1.5 text-xs font-mono outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100"
                              />
                              <p className="mt-0.5 text-[10px] text-slate-400">
                                Use <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{"{{ecard_id}}"}</code> and <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{"{{user_id}}"}</code>.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={savingTheme}
                              onClick={() => handleSaveTheme(w.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                              {savedThemeId === w.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  Saved!
                                </>
                              ) : savingTheme ? (
                                "Saving..."
                              ) : (
                                "Save Website Settings"
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Embed Code (only shown when toggled) */}
                      {showEmbed && (
                        <div className="mt-3 space-y-2.5">
                          <div>
                            <p className="mb-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                              Live Chat Widget (paste before <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">&lt;/body&gt;</code>)
                            </p>
                            <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 p-3 text-xs text-slate-100 dark:bg-slate-950">
                              <code className="overflow-x-auto whitespace-nowrap font-mono">
                                {getEmbedCode(w.siteKey)}
                              </code>
                              <button
                                type="button"
                                onClick={() => handleCopy(w.id, w.siteKey)}
                                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-700"
                              >
                                {copiedId === w.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-400" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          <div>
                            <p className="mb-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                              Support Contact Form (paste where you want the form to appear)
                            </p>
                            <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 p-3 text-xs text-slate-100 dark:bg-slate-950">
                              <code className="overflow-x-auto whitespace-nowrap font-mono">
                                {getContactFormEmbedCode(w.siteKey)}
                              </code>
                              <button
                                type="button"
                                onClick={() => handleCopyForm(w.id, w.siteKey)}
                                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-700"
                              >
                                {copiedId === `form:${w.id}` ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-400" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : activeTab === "tags" ? (
          /* Tag Management Screen */
          <div className="space-y-5">
            {tagError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {tagError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Create Tag */}
              <form
                onSubmit={handleCreateTag}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Create New Tag
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Add labels to categorize customers and tickets.
                  </p>
                  <div className="mt-3 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="text"
                        value={newTagName}
                        onChange={(e) => setNewTagName(e.target.value)}
                        placeholder="Tag name (e.g. Premium, Billing)"
                        className="min-w-[160px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        required
                      />
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={newTagColor}
                          onChange={(e) => setNewTagColor(e.target.value)}
                          className="h-9 w-9 cursor-pointer rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800"
                        />
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {newTagColor}
                        </span>
                      </div>
                    </div>
                    <select
                      value={newTagWebsiteId}
                      onChange={(e) => setNewTagWebsiteId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="">All Websites (Global)</option>
                      {websites.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingTag || !newTagName.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {creatingTag ? "Creating..." : "Create Tag"}
                  </button>
                </div>
              </form>

              {/* Merge Tags */}
              <form
                onSubmit={handleMergeTags}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <GitMerge className="h-4 w-4 text-slate-500" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Merge Tags
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Move all tickets from one tag into another and remove the old tag.
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={mergeSourceId}
                      onChange={(e) => setMergeSourceId(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="">From tag...</option>
                      {tags.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.usageCount})
                        </option>
                      ))}
                    </select>
                    <select
                      value={mergeTargetId}
                      onChange={(e) => setMergeTargetId(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="">Into target tag...</option>
                      {tags
                        .filter((t) => t.id !== mergeSourceId)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.usageCount})
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={
                      merging ||
                      !mergeSourceId ||
                      !mergeTargetId ||
                      mergeSourceId === mergeTargetId
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    {merging ? "Merging..." : "Merge Tags"}
                  </button>
                </div>
              </form>
            </div>

            {/* Existing Tags List */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  All Tags ({tags.length})
                </h2>
              </div>
              {tags.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No tags created yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {tags.map((tag) => {
                    const isEditingTag = editingTagId === tag.id;
                    const isConfirmingTagDelete = confirmDeleteTagId === tag.id;

                      const tagSite = tag.websiteId
                        ? websites.find((w) => w.id === tag.websiteId)
                        : null;

                      return (
                        <div
                          key={tag.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                        >
                          {isEditingTag ? (
                            <div className="flex flex-1 flex-wrap items-center gap-2">
                              <input
                                type="color"
                                value={editTagColor}
                                onChange={(e) => setEditTagColor(e.target.value)}
                                className="h-8 w-9 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800"
                              />
                              <input
                                type="text"
                                value={editTagName}
                                onChange={(e) => setEditTagName(e.target.value)}
                                className="min-w-[160px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                              <select
                                value={editTagWebsiteId}
                                onChange={(e) => setEditTagWebsiteId(e.target.value)}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              >
                                <option value="">All Websites (Global)</option>
                                {websites.map((w) => (
                                  <option key={w.id} value={w.id}>
                                    {w.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={savingTag || !editTagName.trim()}
                                onClick={() => handleSaveTag(tag.id)}
                                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                {savingTag ? "Saving..." : "Save"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTagId(null)}
                                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className="h-3 w-3 rounded-full"
                                  style={{ backgroundColor: tag.color || "#64748b" }}
                                />
                                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {tag.name}
                                </span>
                                {tagSite ? (
                                  <span
                                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                                    style={{ backgroundColor: tagSite.labelColor || "#475569" }}
                                  >
                                    {tagSite.labelName || tagSite.name}
                                  </span>
                                ) : (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                    All Websites
                                  </span>
                                )}
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                  {tag.usageCount} {tag.usageCount === 1 ? "ticket" : "tickets"}
                                </span>
                              </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => startEditTag(tag)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>

                              {isConfirmingTagDelete ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={deletingTagId === tag.id}
                                    onClick={() => handleDeleteTag(tag.id)}
                                    className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                  >
                                    {deletingTagId === tag.id ? "Deleting..." : "Confirm"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTagId(null)}
                                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTagId(tag.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : activeTab === "macros" ? (
          /* Macros (Canned Responses) Management Screen */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Canned Responses &amp; Macros
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Trigger quick replies with <code className="rounded bg-slate-200/70 px-1 py-0.5 text-[11px] dark:bg-slate-800">/shortcut</code> in the reply box. Use <code className="rounded bg-slate-200/70 px-1 py-0.5 text-[11px] dark:bg-slate-800">{`{{name}}`}</code> for customer name.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setShowAddForm((prev) => ({ ...prev, macros: !prev.macros }))
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
              >
                {showAddForm.macros ? (
                  <>
                    <X className="h-3.5 w-3.5" />
                    Close
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    Add Macro
                  </>
                )}
              </button>
            </div>

            {macroError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {macroError}
              </div>
            )}

            {/* Create Macro */}
            {showAddForm.macros && (
              <form
                onSubmit={async (e) => {
                  await handleCreateMacro(e);
                  setShowAddForm((prev) => ({ ...prev, macros: false }));
                }}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  New Macro
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Title
                    </label>
                    <input
                      type="text"
                      value={newMacroTitle}
                      onChange={(e) => setNewMacroTitle(e.target.value)}
                      placeholder="e.g. Refund Policy"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Shortcut
                    </label>
                    <input
                      type="text"
                      value={newMacroShortcut}
                      onChange={(e) => setNewMacroShortcut(e.target.value)}
                      placeholder="e.g. refund"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      required
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Message Body
                  </label>
                  <textarea
                    rows={3}
                    value={newMacroContent}
                    onChange={(e) => setNewMacroContent(e.target.value)}
                    placeholder="Hi {{name}}, ..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    required
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingMacro}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {creatingMacro ? "Creating..." : "Create Macro"}
                  </button>
                </div>
              </form>
            )}

            {/* Macros List */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Saved Macros ({macros.length})
                </h2>
              </div>
              {macros.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No macros yet. Create your first canned response above.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {macros.map((m) => {
                    const isEditingMacro = editingMacroId === m.id;
                    const isConfirmingMacroDelete = confirmDeleteMacroId === m.id;

                    return (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5"
                      >
                        {isEditingMacro ? (
                          <div className="flex flex-1 flex-col gap-2.5">
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                  Title
                                </label>
                                <input
                                  type="text"
                                  value={editMacroTitle}
                                  onChange={(e) => setEditMacroTitle(e.target.value)}
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                  Shortcut
                                </label>
                                <input
                                  type="text"
                                  value={editMacroShortcut}
                                  onChange={(e) => setEditMacroShortcut(e.target.value)}
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Message Body
                              </label>
                              <textarea
                                rows={3}
                                value={editMacroContent}
                                onChange={(e) => setEditMacroContent(e.target.value)}
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={
                                  savingMacro ||
                                  !editMacroTitle.trim() ||
                                  !editMacroShortcut.trim() ||
                                  !editMacroContent.trim()
                                }
                                onClick={() => handleSaveMacro(m.id)}
                                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                {savingMacro ? "Saving..." : "Save"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMacroId(null)}
                                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {m.title}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  /{m.shortcut}
                                </span>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-400">
                                {m.content}
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={() => startEditMacro(m)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>

                              {isConfirmingMacroDelete ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={deletingMacroId === m.id}
                                    onClick={() => handleDeleteMacro(m.id)}
                                    className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                  >
                                    {deletingMacroId === m.id ? "Deleting..." : "Confirm"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteMacroId(null)}
                                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteMacroId(m.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : activeTab === "ai" ? (
          /* AI & Knowledge Base Screen */
          <div className="space-y-6">
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
                geminiConfigured
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
                  : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
              }`}
            >
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 shrink-0" />
                <span>
                  {geminiConfigured ? (
                    <>
                      <strong>Google Gemini Connected</strong> — AI First-Responder and AI Email Drafts are active.
                    </>
                  ) : (
                    <>
                      <strong>GEMINI_API_KEY not set</strong> — Add your free Google AI Studio key (<code className="rounded bg-black/10 px-1 py-0.5 font-mono">GEMINI_API_KEY</code>) in Railway Variables to enable AI replies &amp; drafts.
                    </>
                  )}
                </span>
              </div>
            </div>

            {kbError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {kbError}
              </div>
            )}

            {/* Per-Website AI Configuration */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Website AI Assistant Settings
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Configure live chat auto-replies and brand instructions for each website.
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {websites.map((w) => {
                  const draft = aiDrafts[w.id] ?? {
                    enabled: true,
                    personaName: "Support Assistant",
                    systemInstructions:
                      "Be helpful, concise, and escalate to a human agent if unsure.",
                    maxTurnsBeforeHandoff: 5,
                    autoReplyEmail: false,
                  };
                  const updateDraft = (patch: Partial<AiConfig>) =>
                    setAiDrafts((prev) => ({
                      ...prev,
                      [w.id]: { ...draft, ...patch },
                    }));

                  const isExpanded = expandedAiWebsiteId === w.id;

                  return (
                    <div key={w.id} className="p-4 sm:px-5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedAiWebsiteId(isExpanded ? null : w.id)
                        }
                        className="flex w-full items-center justify-between gap-3 text-left"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: w.labelColor || "#475569" }}
                          />
                          <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {w.name}
                          </span>
                          <span className="hidden truncate text-[11px] text-slate-400 sm:inline">
                            {w.domain}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              draft.enabled
                                ? "bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                                : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                            }`}
                          >
                            {draft.enabled ? "AI On" : "AI Off"}
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 text-slate-400 transition-transform ${
                              isExpanded ? "rotate-180" : ""
                            }`}
                          />
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={draft.enabled}
                              onChange={(e) => updateDraft({ enabled: e.target.checked })}
                              className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
                            />
                            <span>Enable AI Live Chat First-Responder</span>
                          </label>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                AI Assistant Name
                              </label>
                              <input
                                type="text"
                                value={draft.personaName}
                                onChange={(e) => updateDraft({ personaName: e.target.value })}
                                placeholder="Support Assistant"
                                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Max AI Replies Before Human Handoff
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={20}
                                value={draft.maxTurnsBeforeHandoff}
                                onChange={(e) =>
                                  updateDraft({
                                    maxTurnsBeforeHandoff: Math.max(
                                      1,
                                      Math.min(20, Number(e.target.value) || 5)
                                    ),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                              Brand Tone &amp; Instructions
                            </label>
                            <textarea
                              rows={2}
                              value={draft.systemInstructions}
                              onChange={(e) =>
                                updateDraft({ systemInstructions: e.target.value })
                              }
                              placeholder="e.g. Friendly UK English. Never promise refunds without human review."
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            />
                          </div>

                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              disabled={savingAiId === w.id}
                              onClick={() => handleSaveAiConfig(w.id)}
                              className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                              {savingAiId === w.id ? "Saving..." : "Save AI Settings"}
                            </button>
                            {savedAiId === w.id && (
                              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                Saved
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Company Knowledge Base
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  FAQs, turnaround times, and policies used by Gemini for live chat and email drafts.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowImportKb((v) => !v);
                    setImportKbResult(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  {showImportKb ? "Close Import" : "Import from Website"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setShowAddForm((prev) => ({ ...prev, ai: !prev.ai }))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
                >
                  {showAddForm.ai ? (
                    <>
                      <X className="h-3.5 w-3.5" />
                      Close
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      Add Article
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Import Website Pages / Sitemap */}
            {showImportKb && (
              <form
                onSubmit={handleImportKb}
                className="rounded-xl border border-blue-200 bg-blue-50/40 p-5 shadow-sm dark:border-blue-900/60 dark:bg-blue-950/20"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                      Import from Website URL or Sitemap
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                      Paste page URLs or a <code className="rounded bg-white/80 px-1 dark:bg-slate-800">sitemap.xml</code> (one per line). Re-importing updates existing articles instead of duplicating them.
                    </p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Website Scope
                    </label>
                    <select
                      value={importKbWebsiteId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setImportKbWebsiteId(val);
                        if (!importKbUrls.trim() && val) {
                          const site = websites.find((w) => w.id === val);
                          if (site?.domain) {
                            setImportKbUrls(`https://${site.domain}/sitemap.xml`);
                          }
                        }
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="">All Websites (Global)</option>
                      {websites.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Max Pages
                    </label>
                    <select
                      value={importKbMaxPages}
                      onChange={(e) => setImportKbMaxPages(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value={10}>Up to 10 pages</option>
                      <option value={20}>Up to 20 pages</option>
                      <option value={30}>Up to 30 pages</option>
                    </select>
                  </div>
                </div>
                <div className="mt-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Page URLs or Sitemap XML (one per line)
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={importKbUrls}
                    onChange={(e) => setImportKbUrls(e.target.value)}
                    placeholder={"https://ecardshack.com/sitemap.xml\nhttps://ecardshack.com/faq"}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                {kbError && (
                  <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                    {kbError}
                  </p>
                )}
                {importKbResult && (
                  <p className="mt-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {importKbResult}
                  </p>
                )}
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={importingKb || !importKbUrls.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    {importingKb ? "Importing pages..." : "Import Pages"}
                  </button>
                </div>
              </form>
            )}

            {/* Add Knowledge Article */}
            {showAddForm.ai && (
              <form
                onSubmit={async (e) => {
                  await handleCreateKb(e);
                  setShowAddForm((prev) => ({ ...prev, ai: false }));
                }}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  New Knowledge Article
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Website Scope
                    </label>
                    <select
                      value={kbWebsiteId}
                      onChange={(e) => setKbWebsiteId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="">All Websites (Global)</option>
                      {websites.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Topic / Title
                    </label>
                    <input
                      type="text"
                      value={kbTitle}
                      onChange={(e) => setKbTitle(e.target.value)}
                      placeholder="e.g. Delivery & Turnaround Times"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      required
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Details / Policy
                  </label>
                  <textarea
                    rows={4}
                    value={kbContent}
                    onChange={(e) => setKbContent(e.target.value)}
                    placeholder="Write the factual details the AI should know..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    required
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingKb}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {creatingKb ? "Adding..." : "Add Knowledge Article"}
                  </button>
                </div>
              </form>
            )}

            {/* Knowledge Base List */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Knowledge Base ({knowledge.length})
                </h2>
              </div>
              {knowledge.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No knowledge articles yet. Add your first company info article above.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {knowledge.map((a) => {
                    const isEditingKb = editingKbId === a.id;
                    const isConfirmingKbDelete = confirmDeleteKbId === a.id;
                    const siteLabel = a.websiteId
                      ? websites.find((w) => w.id === a.websiteId)?.name ?? "Site"
                      : "All Websites";

                    return (
                      <div
                        key={a.id}
                        className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5"
                      >
                        {isEditingKb ? (
                          <div className="flex flex-1 flex-col gap-2.5">
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                  Website Scope
                                </label>
                                <select
                                  value={editKbWebsiteId}
                                  onChange={(e) => setEditKbWebsiteId(e.target.value)}
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                >
                                  <option value="">All Websites (Global)</option>
                                  {websites.map((w) => (
                                    <option key={w.id} value={w.id}>
                                      {w.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                  Title
                                </label>
                                <input
                                  type="text"
                                  value={editKbTitle}
                                  onChange={(e) => setEditKbTitle(e.target.value)}
                                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Details / Policy
                              </label>
                              <textarea
                                rows={3}
                                value={editKbContent}
                                onChange={(e) => setEditKbContent(e.target.value)}
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={
                                  savingKb || !editKbTitle.trim() || !editKbContent.trim()
                                }
                                onClick={() => handleSaveKb(a.id)}
                                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                {savingKb ? "Saving..." : "Save"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingKbId(null)}
                                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {a.title}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  {siteLabel}
                                </span>
                                {!a.isActive && (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                    Paused
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-400">
                                {a.content}
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleKbActive(a)}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              >
                                {a.isActive ? "Pause" : "Activate"}
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditKb(a)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>

                              {isConfirmingKbDelete ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={deletingKbId === a.id}
                                    onClick={() => handleDeleteKb(a.id)}
                                    className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                  >
                                    {deletingKbId === a.id ? "Deleting..." : "Confirm"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteKbId(null)}
                                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKbId(a.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : activeTab === "spam" ? (
          /* Spam & Blocked Senders Management Screen */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Spam &amp; Blocked Senders
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Blocked senders&apos; future emails are automatically dropped and their existing tickets stay in the Spam folder.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setShowAddForm((prev) => ({ ...prev, spam: !prev.spam }))
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
              >
                {showAddForm.spam ? (
                  <>
                    <X className="h-3.5 w-3.5" />
                    Close
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    Block Email
                  </>
                )}
              </button>
            </div>

            {spamError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {spamError}
              </div>
            )}

            {showAddForm.spam && (
              <form
                onSubmit={handleBlockEmail}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Block Email Address
                </h3>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <input
                    type="email"
                    value={blockEmailInput}
                    onChange={(e) => setBlockEmailInput(e.target.value)}
                    placeholder="spammer@example.com"
                    className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    required
                  />
                  <button
                    type="submit"
                    disabled={blockingEmail || !blockEmailInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    {blockingEmail ? "Blocking..." : "Block Sender"}
                  </button>
                </div>
              </form>
            )}

            <div className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Blocked Senders ({blockedContacts.length})
                </h3>
              </div>
              {blockedContacts.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No blocked senders or spam contacts yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {blockedContacts.map((c) => {
                    const isConfirming = confirmDeleteContactId === c.id;
                    return (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {c.name || c.email || "Anonymous Visitor"}
                            </span>
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                              Blocked
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                              {c.conversationCount}{" "}
                              {c.conversationCount === 1 ? "ticket" : "tickets"}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {c.email || "No email"} &middot; Last seen{" "}
                            {new Date(c.lastSeenAt).toLocaleDateString()}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={unblockingId === c.id}
                            onClick={() => handleUnblockContact(c.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            <RotateCcw className="h-3 w-3" />
                            {unblockingId === c.id ? "Unblocking..." : "Unblock"}
                          </button>

                          {isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingContactId === c.id}
                                onClick={() => handleDeleteBlockedContact(c.id)}
                                className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                              >
                                {deletingContactId === c.id ? "Deleting..." : "Confirm"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteContactId(null)}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteContactId(c.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Admin User Management Screen */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Team &amp; Permissions
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage agent accounts, chat display names, roles, and email signatures.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setShowAddForm((prev) => ({ ...prev, users: !prev.users }))
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
              >
                {showAddForm.users ? (
                  <>
                    <X className="h-3.5 w-3.5" />
                    Close
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    Add User
                  </>
                )}
              </button>
            </div>

            {userError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {userError}
              </div>
            )}

            {/* Create User */}
            {showAddForm.users && (
              <form
                onSubmit={async (e) => {
                  await handleCreateUser(e);
                  setShowAddForm((prev) => ({ ...prev, users: false }));
                }}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  New Team User
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                      placeholder="e.g. Alex Johnson"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Display Name (chat widget)
                    </label>
                    <input
                      type="text"
                      value={newUserChatName}
                      onChange={(e) => setNewUserChatName(e.target.value)}
                      placeholder="e.g. Alex"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Email Address
                    </label>
                    <input
                      type="email"
                      value={newUserEmail}
                      onChange={(e) => setNewUserEmail(e.target.value)}
                      placeholder="alex@company.com"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Password
                    </label>
                    <input
                      type="password"
                      minLength={6}
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Role
                    </label>
                    <select
                      value={newUserRole}
                      onChange={(e) => setNewUserRole(e.target.value as "admin" | "agent")}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="agent">Agent</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                </div>
                <div className="mt-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Default Email Signature (optional)
                  </label>
                  <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                    <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-2 py-1 dark:border-slate-700">
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          applySignatureFormat(
                            newUserSigEditorRef.current,
                            setNewUserSignature,
                            "bold"
                          )
                        }
                        title="Bold"
                        className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <Bold className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          applySignatureFormat(
                            newUserSigEditorRef.current,
                            setNewUserSignature,
                            "italic"
                          )
                        }
                        title="Italic"
                        className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <Italic className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          applySignatureFormat(
                            newUserSigEditorRef.current,
                            setNewUserSignature,
                            "underline"
                          )
                        }
                        title="Underline"
                        className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <Underline className="h-3.5 w-3.5" />
                      </button>
                      <span className="mx-1 h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          applySignatureFormat(
                            newUserSigEditorRef.current,
                            setNewUserSignature,
                            "insertUnorderedList"
                          )
                        }
                        title="Bullet list"
                        className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <List className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          applySignatureFormat(
                            newUserSigEditorRef.current,
                            setNewUserSignature,
                            "insertOrderedList"
                          )
                        }
                        title="Numbered list"
                        className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <ListOrdered className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          applySignatureFormat(
                            newUserSigEditorRef.current,
                            setNewUserSignature,
                            "createLink"
                          )
                        }
                        title="Insert link"
                        className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div
                      ref={newUserSigEditorRef}
                      contentEditable
                      role="textbox"
                      aria-multiline="true"
                      onInput={() => {
                        if (newUserSigEditorRef.current) {
                          setNewUserSignature(newUserSigEditorRef.current.innerHTML);
                        }
                      }}
                      className="min-h-[72px] max-h-40 overflow-y-auto px-3 py-2 text-xs leading-relaxed text-slate-800 outline-none dark:text-slate-100 [&_a]:text-blue-600 [&_a]:underline dark:[&_a]:text-blue-400 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-1 [&_ul]:list-disc [&_ul]:pl-5"
                    />
                  </div>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingUser}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {creatingUser ? "Creating..." : "Create User"}
                  </button>
                </div>
              </form>
            )}

            {/* Users List */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Team Users ({usersList.length})
                </h2>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {usersList.map((u) => {
                  const isEditingUser = editingUserId === u.id;
                  const isConfirmingUserDelete = confirmDeleteUserId === u.id;
                  const isSelf = currentUser?.id === u.id;

                  return (
                    <div
                      key={u.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                    >
                      {isEditingUser ? (
                        <div className="flex flex-1 flex-col gap-3">
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Full Name
                              </label>
                              <input
                                type="text"
                                value={editUserName}
                                onChange={(e) => setEditUserName(e.target.value)}
                                placeholder="Full Name"
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Display Name (chat widget)
                              </label>
                              <input
                                type="text"
                                value={editUserChatName}
                                onChange={(e) => setEditUserChatName(e.target.value)}
                                placeholder="e.g. Alex"
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                Role
                              </label>
                              <select
                                value={editUserRole}
                                onChange={(e) => setEditUserRole(e.target.value as "admin" | "agent")}
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              >
                                <option value="agent">Agent</option>
                                <option value="admin">Admin</option>
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                New Password (optional)
                              </label>
                              <input
                                type="password"
                                value={editUserPassword}
                                onChange={(e) => setEditUserPassword(e.target.value)}
                                placeholder="Leave blank to keep"
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                              Default Email Signature (optional)
                            </label>
                            <div className="rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                              <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-2 py-1 dark:border-slate-700">
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    applySignatureFormat(
                                      editUserSigEditorRef.current,
                                      setEditUserSignature,
                                      "bold"
                                    )
                                  }
                                  title="Bold"
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                                >
                                  <Bold className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    applySignatureFormat(
                                      editUserSigEditorRef.current,
                                      setEditUserSignature,
                                      "italic"
                                    )
                                  }
                                  title="Italic"
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                                >
                                  <Italic className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    applySignatureFormat(
                                      editUserSigEditorRef.current,
                                      setEditUserSignature,
                                      "underline"
                                    )
                                  }
                                  title="Underline"
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                                >
                                  <Underline className="h-3.5 w-3.5" />
                                </button>
                                <span className="mx-1 h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    applySignatureFormat(
                                      editUserSigEditorRef.current,
                                      setEditUserSignature,
                                      "insertUnorderedList"
                                    )
                                  }
                                  title="Bullet list"
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                                >
                                  <List className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    applySignatureFormat(
                                      editUserSigEditorRef.current,
                                      setEditUserSignature,
                                      "insertOrderedList"
                                    )
                                  }
                                  title="Numbered list"
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                                >
                                  <ListOrdered className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    applySignatureFormat(
                                      editUserSigEditorRef.current,
                                      setEditUserSignature,
                                      "createLink"
                                    )
                                  }
                                  title="Insert link"
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                                >
                                  <Link2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <div
                                ref={editUserSigEditorRef}
                                contentEditable
                                role="textbox"
                                aria-multiline="true"
                                onInput={() => {
                                  if (editUserSigEditorRef.current) {
                                    setEditUserSignature(
                                      editUserSigEditorRef.current.innerHTML
                                    );
                                  }
                                }}
                                className="min-h-[72px] max-h-40 overflow-y-auto px-2.5 py-2 text-xs leading-relaxed text-slate-800 outline-none dark:text-slate-100 [&_a]:text-blue-600 [&_a]:underline dark:[&_a]:text-blue-400 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-1 [&_ul]:list-disc [&_ul]:pl-5"
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={savingUser || !editUserName.trim()}
                              onClick={() => handleSaveUser(u.id)}
                              className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                              {savingUser ? "Saving..." : "Save"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingUserId(null)}
                              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2.5">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {u.name}
                                </span>
                                {u.chatName ? (
                                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                                    Display: {u.chatName}
                                  </span>
                                ) : (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                                    No display name
                                  </span>
                                )}
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    u.role === "admin"
                                      ? "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                                      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                                  }`}
                                >
                                  {u.role === "admin" && <Shield className="h-2.5 w-2.5" />}
                                  {u.role}
                                </span>
                                {isSelf && (
                                  <span className="text-[10px] text-slate-400">(You)</span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {u.email}
                              </p>
                              {u.signature && (
                                <p className="mt-1 whitespace-pre-line text-[11px] italic text-slate-500 dark:text-slate-400">
                                  Sig: {signatureToPlainText(u.signature)}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => startEditUser(u)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>

                            {!isSelf &&
                              (isConfirmingUserDelete ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={deletingUserId === u.id}
                                    onClick={() => handleDeleteUser(u.id)}
                                    className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                  >
                                    {deletingUserId === u.id ? "Deleting..." : "Confirm"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteUserId(null)}
                                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUserId(u.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              ))}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Delete Website Confirmation Modal */}
      {confirmDeleteId && (() => {
        const targetSite = websites.find((site) => site.id === confirmDeleteId);
        if (!targetSite) return null;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
            onClick={() => {
              if (!deletingId) setConfirmDeleteId(null);
            }}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                  <Trash2 className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Delete website?
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Are you sure you want to delete{" "}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {targetSite.name}
                    </span>{" "}
                    ({targetSite.domain})? This will permanently remove the website and all of its conversations and messages.
                  </p>
                </div>
              </div>
              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={deletingId === targetSite.id}
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingId === targetSite.id}
                  onClick={() => handleDelete(targetSite.id)}
                  className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {deletingId === targetSite.id ? "Deleting..." : "Delete Website"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
