"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  Ban,
  BarChart3,
  Bold,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Command,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  History,
  Inbox,
  Italic,
  Link2,
  List,
  ListOrdered,
  LogOut,
  Mail,
  Maximize2,
  MessageSquare,
  Minimize2,
  Moon,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShoppingBag,
  Slash,
  Sparkles,
  Star,
  StickyNote,
  Sun,
  Tag,
  Trash2,
  Underline,
  User,
  UserCheck,
  Volume2,
  VolumeX,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import type { CustomerOrderSummary } from "@/lib/bigquery";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { formatSignatureForEmail, signatureToPlainText } from "@/lib/signature";
import {
  COUNTRIES,
  getAvatarColorClass,
  getDateDividerLabel,
  getInitials,
  getSlaWaitInfo,
  playNotificationChime,
} from "@/lib/inboxHelpers";

export interface InboxWebsite {
  id: string;
  name: string;
  domain: string;
  supportEmail: string;
  labelName?: string | null;
  labelColor?: string;
  iconUrl?: string | null;
  orderConfig?: {
    enabled: boolean;
    dataset?: string;
    customerAdminUrlTemplate?: string;
    ecardAdminUrlTemplate?: string;
  };
}

export interface InboxAttachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  url: string;
}

export interface InboxMessage {
  id: string;
  senderType: "contact" | "agent" | "ai" | "system";
  senderName?: string | null;
  bodyText: string;
  bodyHtml?: string | null;
  attachments?: InboxAttachment[];
  isInternalNote: boolean;
  createdAt: string;
}

export function CountryFlag({ code }: { code?: string | null }) {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return null;
  const lower = code.toLowerCase();
  const upper = code.toUpperCase();
  return (
    <img
      src={`https://flagcdn.com/w20/${lower}.png`}
      srcSet={`https://flagcdn.com/w40/${lower}.png 2x`}
      width={16}
      height={12}
      alt={upper}
      title={upper}
      className="inline-block h-3 w-4 shrink-0 rounded-[2px] object-cover ring-1 ring-black/10 dark:ring-white/15"
    />
  );
}

function formatListTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export interface InboxConversation {
  id: string;
  ticketNumber: number;
  channel: "web_chat" | "email";
  status: "open" | "pending" | "resolved" | "closed";
  priority: "low" | "normal" | "high" | "urgent";
  ragStatus?: "green" | "amber" | "red" | null;
  aiActive: boolean;
  subject: string | null;
  lastMessageAt: string;
  website: InboxWebsite;
  contact: {
    id: string;
    name: string | null;
    email: string | null;
    countryCode?: string | null;
    isStarred?: boolean;
    hasWarning?: boolean;
    isBlocked?: boolean;
    notes?: string | null;
    customAttributes?: Record<string, unknown>;
  };
  assignedAgent: { id: string; name: string } | null;
  tags: Array<{ id: string; name: string; color: string }>;
  messages: InboxMessage[];
}

export interface InboxCannedResponse {
  id: string;
  shortcut: string;
  title: string;
  content: string;
  websiteId: string | null;
}

interface UnifiedInboxProps {
  initialConversations: InboxConversation[];
  websites: InboxWebsite[];
  initialAvailableTags?: Array<{ id: string; name: string; color: string; websiteId?: string | null }>;
  agents?: Array<{ id: string; name: string }>;
  initialCannedResponses?: InboxCannedResponse[];
  currentUser?: {
    id: string;
    name: string;
    chatName?: string | null;
    signature?: string | null;
    email: string;
    role: "admin" | "agent";
  };
  usingDemoData: boolean;
}

export function UnifiedInbox({
  initialConversations,
  websites,
  initialAvailableTags = [],
  agents = [],
  initialCannedResponses = [],
  currentUser,
  usingDemoData,
}: UnifiedInboxProps) {
  const router = useRouter();
  const [conversations, setConversations] = useState<InboxConversation[]>(initialConversations);
  const [availableTags, setAvailableTags] =
    useState<Array<{ id: string; name: string; color: string; websiteId?: string | null }>>(
      initialAvailableTags
    );
  const [cannedResponses, setCannedResponses] =
    useState<InboxCannedResponse[]>(initialCannedResponses);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialConversations[0]?.id ?? null
  );
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "pending" | "closed" | "spam">("open");
  const [channelFilter, setChannelFilter] = useState<"all" | "email" | "web_chat">("all");
  const [selectedWebsiteIds, setSelectedWebsiteIds] = useState<string[]>([]);
  const [websiteMenuOpen, setWebsiteMenuOpen] = useState(false);
  const websiteMenuRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState("");
  const [draftsByConv, setDraftsByConv] = useState<
    Record<string, { text: string; html: string }>
  >({});
  const draftsByConvRef = useRef(draftsByConv);
  draftsByConvRef.current = draftsByConv;
  const [attachmentsByConv, setAttachmentsByConv] = useState<
    Record<string, InboxAttachment[]>
  >({});
  const [attachmentErrorByConv, setAttachmentErrorByConv] = useState<
    Record<string, string | null>
  >({});
  const replyEditorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
  });
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState("");
  const [newMacroOpen, setNewMacroOpen] = useState(false);
  const [newMacroShortcut, setNewMacroShortcut] = useState("");
  const [newMacroTitle, setNewMacroTitle] = useState("");
  const [newMacroContent, setNewMacroContent] = useState("");
  const [sigPreviewOpen, setSigPreviewOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    filename: string;
  } | null>(null);
  const [toasts, setToasts] = useState<
    Array<{ id: string; message: string; type: "info" | "error" }>
  >([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const [liveVisitorCounts, setLiveVisitorCounts] = useState<Record<string, number>>({});
  const [liveVisitorTotal, setLiveVisitorTotal] = useState(0);
  const [liveMenuOpen, setLiveMenuOpen] = useState(false);
  const liveMenuRef = useRef<HTMLDivElement | null>(null);
  const [isDarkTheme, setIsDarkTheme] = useState(false);
  const [signOutModalOpen, setSignOutModalOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [viewingByConv, setViewingByConv] = useState<
    Record<string, Array<{ agentId: string; agentName: string }>>
  >({});
  const [countryMenuOpen, setCountryMenuOpen] = useState(false);
  const [countrySearch, setCountrySearch] = useState("");
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [scrollAtBottom, setScrollAtBottom] = useState(true);
  const [hasNewBelow, setHasNewBelow] = useState(false);
  const [composeSuggestions, setComposeSuggestions] = useState<
    Array<{ id: string; name: string | null; email: string | null; countryCode?: string | null }>
  >([]);
  const [composeSuggestOpen, setComposeSuggestOpen] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const [editingContactName, setEditingContactName] = useState(false);
  const [contactNameDraft, setContactNameDraft] = useState("");
  const [savingContactName, setSavingContactName] = useState(false);
  const [orderSummaryLoading, setOrderSummaryLoading] = useState(false);
  const [orderSummaryConfigured, setOrderSummaryConfigured] = useState<boolean | null>(null);
  const [copiedEcardId, setCopiedEcardId] = useState<number | null>(null);
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [sending, setSending] = useState(false);
  const [aiDrafting, setAiDrafting] = useState(false);

  async function handleAiDraft() {
    if (!active || aiDrafting) return;
    if (usingDemoData) {
      addToast("Connect Postgres & set GEMINI_API_KEY to use AI Drafts.", "info");
      return;
    }
    setAiDrafting(true);
    try {
      const instruction = replyText.trim() || undefined;
      const res = await fetch(`/api/conversations/${active.id}/ai-draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction }),
      });
      const data = (await res.json()) as {
        draftText?: string;
        draftHtml?: string;
        error?: string;
      };
      if (!res.ok) {
        addToast(data.error || "Failed to generate AI draft.", "error");
        return;
      }
      if (replyEditorRef.current && data.draftHtml) {
        replyEditorRef.current.innerHTML = data.draftHtml;
        syncEditorState();
        replyEditorRef.current.focus();
      }
    } catch {
      addToast("Failed to contact AI drafting service.", "error");
    } finally {
      setAiDrafting(false);
    }
  }
  const [wsConnected, setWsConnected] = useState(false);
  const [typingByConv, setTypingByConv] = useState<Record<string, boolean>>({});
  const [agentTypingByConv, setAgentTypingByConv] = useState<
    Record<string, { agentId?: string; agentName: string; updatedAt: number }>
  >({});
  const [lastViewedAtByConv, setLastViewedAtByConv] = useState<Record<string, string>>({});
  const [leftWidth, setLeftWidth] = useState(320);
  const [rightWidth, setRightWidth] = useState(288);
  const [draggingPane, setDraggingPane] = useState<"left" | "right" | null>(null);
  const [mobileView, setMobileView] = useState<"list" | "thread">("list");
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);
  const mobileViewRef = useRef(mobileView);
  const mobileDetailsRef = useRef(mobileDetailsOpen);
  const pushedThreadHistoryRef = useRef(false);
  const pushedDetailsHistoryRef = useRef(false);

  useEffect(() => {
    mobileViewRef.current = mobileView;
  }, [mobileView]);

  useEffect(() => {
    mobileDetailsRef.current = mobileDetailsOpen;
  }, [mobileDetailsOpen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      mobileView === "thread" &&
      window.innerWidth < 768 &&
      !pushedThreadHistoryRef.current
    ) {
      window.history.pushState({ mobilePane: "thread" }, "");
      pushedThreadHistoryRef.current = true;
    } else if (mobileView === "list") {
      pushedThreadHistoryRef.current = false;
    }
  }, [mobileView]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      mobileDetailsOpen &&
      window.innerWidth < 1024 &&
      !pushedDetailsHistoryRef.current
    ) {
      window.history.pushState({ mobilePane: "details" }, "");
      pushedDetailsHistoryRef.current = true;
    } else if (!mobileDetailsOpen) {
      pushedDetailsHistoryRef.current = false;
    }
  }, [mobileDetailsOpen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      if (mobileDetailsRef.current) {
        pushedDetailsHistoryRef.current = false;
        setMobileDetailsOpen(false);
        return;
      }
      if (mobileViewRef.current === "thread") {
        pushedThreadHistoryRef.current = false;
        setMobileView("list");
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  function handleMobileBackToList() {
    if (typeof window !== "undefined" && pushedThreadHistoryRef.current) {
      window.history.back();
    } else {
      setMobileView("list");
    }
  }

  function handleCloseMobileDetails() {
    if (typeof window !== "undefined" && pushedDetailsHistoryRef.current) {
      window.history.back();
    } else {
      setMobileDetailsOpen(false);
    }
  }
  const [selectedConvIds, setSelectedConvIds] = useState<string[]>([]);
  const [bulkConfirmModal, setBulkConfirmModal] = useState<{
    action: "spam" | "delete";
    count: number;
    ids?: string[];
  } | null>(null);
  const [bulkProcessing, setBulkProcessing] = useState(false);

  function toggleSelectConv(convId: string) {
    setSelectedConvIds((prev) =>
      prev.includes(convId) ? prev.filter((id) => id !== convId) : [...prev, convId]
    );
  }

  async function handleBulkActionConfirm() {
    if (!bulkConfirmModal || bulkProcessing) return;
    const { action, ids } = bulkConfirmModal;
    const idsToProcess = ids ?? [...selectedConvIds];
    if (idsToProcess.length === 0) return;
    setBulkProcessing(true);

    try {
      let targetContactIds: string[] = [];
      if (!usingDemoData) {
        const res = await fetch("/api/conversations/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: idsToProcess, action }),
        });
        if (!res.ok) {
          setBulkProcessing(false);
          return;
        }
        const data = (await res.json()) as { contactIds?: string[] };
        targetContactIds = data.contactIds ?? [];
      } else {
        targetContactIds = Array.from(
          new Set(
            conversations
              .filter((c) => idsToProcess.includes(c.id))
              .map((c) => c.contact.id)
          )
        );
      }

      if (action === "delete") {
        setConversations((prev) => prev.filter((c) => !idsToProcess.includes(c.id)));
        if (active && idsToProcess.includes(active.id)) {
          setSelectedId(null);
          setMobileView("list");
        }
      } else {
        const contactSet = new Set(targetContactIds);
        const idSet = new Set(idsToProcess);
        setConversations((prev) =>
          prev.map((c) => {
            const isTargetConv = idSet.has(c.id);
            const isTargetContact = contactSet.has(c.contact.id);
            if (!isTargetConv && !isTargetContact) return c;
            return {
              ...c,
              status: isTargetConv ? "closed" : c.status,
              contact: isTargetContact
                ? { ...c.contact, isBlocked: true }
                : c.contact,
            };
          })
        );
      }

      setSelectedConvIds((prev) => prev.filter((id) => !idsToProcess.includes(id)));
      setBulkConfirmModal(null);
    } catch (err) {
      console.error("Bulk action failed:", err);
    } finally {
      setBulkProcessing(false);
    }
  }
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeWebsiteId, setComposeWebsiteId] = useState(websites[0]?.id ?? "");
  const [composeTo, setComposeTo] = useState("");
  const [composeCc, setComposeCc] = useState("");
  const [composeName, setComposeName] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [composeBodyHtml, setComposeBodyHtml] = useState("");
  const [composeAttachments, setComposeAttachments] = useState<InboxAttachment[]>([]);
  const [composeAttachError, setComposeAttachError] = useState<string | null>(null);
  const [composeSlashMenuOpen, setComposeSlashMenuOpen] = useState(false);
  const [composeSlashQuery, setComposeSlashQuery] = useState("");
  const [composeExpanded, setComposeExpanded] = useState(false);
  const [composeActiveFormats, setComposeActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
  });
  const composeEditorRef = useRef<HTMLDivElement | null>(null);
  const composeFileInputRef = useRef<HTMLInputElement | null>(null);
  const [composing, setComposing] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (Object.keys(agentTypingByConv).length === 0) return;
    const timer = setInterval(() => {
      const cutoff = Date.now() - 12000;
      setAgentTypingByConv((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [k, v] of Object.entries(prev)) {
          if (v.updatedAt >= cutoff) {
            next[k] = v;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 3000);
    return () => clearInterval(timer);
  }, [agentTypingByConv]);

  function handleFileSelect(files: FileList | null) {
    const targetConvId = active?.id;
    if (!targetConvId || !files || files.length === 0) return;
    setAttachmentErrorByConv((prev) => ({ ...prev, [targetConvId]: null }));
    const maxBytes = 5 * 1024 * 1024;
    const existingCount = (attachmentsByConv[targetConvId] ?? []).length;
    const remainingSlots = 5 - existingCount;
    if (remainingSlots <= 0) {
      setAttachmentErrorByConv((prev) => ({
        ...prev,
        [targetConvId]: "Maximum 5 attachments per reply.",
      }));
      return;
    }

    const picked = Array.from(files).slice(0, remainingSlots);
    for (const file of picked) {
      if (file.size > maxBytes) {
        setAttachmentErrorByConv((prev) => ({
          ...prev,
          [targetConvId]: `"${file.name}" exceeds the 5 MB limit.`,
        }));
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === "string" ? reader.result : "";
        if (!result) return;
        setAttachmentsByConv((prev) => ({
          ...prev,
          [targetConvId]: [
            ...(prev[targetConvId] ?? []),
            {
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              filename: file.name,
              contentType: file.type || "application/octet-stream",
              size: file.size,
              url: result,
            },
          ],
        }));
      };
      reader.readAsDataURL(file);
    }
  }

  function addToast(message: string, type: "info" | "error" = "info") {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }

  function updateActiveFormats() {
    try {
      setActiveFormats({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
      });
    } catch {
      // ignore selection outside editor
    }
  }

  function syncEditorState() {
    const el = replyEditorRef.current;
    if (!el) return;
    const text = el.innerText ?? "";
    const html = el.innerHTML ?? "";
    if (active) {
      setDraftsByConv((prev) => {
        if (!text.trim()) {
          if (!prev[active.id]) return prev;
          const next = { ...prev };
          delete next[active.id];
          return next;
        }
        return {
          ...prev,
          [active.id]: { text, html },
        };
      });
    }
    sendTypingSignal(text.trim().length > 0);
    updateActiveFormats();

    const slashMatch = text.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
    if (slashMatch) {
      setSlashQuery(slashMatch[1].toLowerCase());
      setSlashMenuOpen(true);
    } else {
      setSlashMenuOpen(false);
    }
  }

  function applyFormat(command: string, value?: string) {
    const el = replyEditorRef.current;
    if (!el) return;
    el.focus();
    if (command === "createLink") {
      const url = window.prompt("Enter link URL (https://...):");
      if (!url) return;
      const safeUrl = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
      document.execCommand("createLink", false, safeUrl);
    } else {
      document.execCommand(command, false, value);
    }
    syncEditorState();
  }

  function insertMacro(macro: InboxCannedResponse) {
    const el = replyEditorRef.current;
    if (!el) return;
    const firstName =
      active?.contact.name?.trim().split(/\s+/)[0] || "there";
    const resolved = macro.content.replace(/\{\{\s*name\s*\}\}/gi, firstName);
    const currentText = el.innerText ?? "";
    if (/(?:^|\s)\/[a-zA-Z0-9_-]*$/.test(currentText)) {
      el.innerText = currentText.replace(/\/[a-zA-Z0-9_-]*$/, resolved);
    } else {
      el.innerText = currentText ? `${currentText.trimEnd()} ${resolved}` : resolved;
    }
    setSlashMenuOpen(false);
    el.focus();
    syncEditorState();
  }

  function updateComposeActiveFormats() {
    try {
      setComposeActiveFormats({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
      });
    } catch {
      // ignore
    }
  }

  function syncComposeEditorState() {
    const el = composeEditorRef.current;
    if (!el) return;
    const text = el.innerText ?? "";
    const html = el.innerHTML ?? "";
    setComposeBody(text);
    setComposeBodyHtml(text.trim() ? html : "");
    updateComposeActiveFormats();

    const slashMatch = text.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
    if (slashMatch) {
      setComposeSlashQuery(slashMatch[1].toLowerCase());
      setComposeSlashMenuOpen(true);
    } else {
      setComposeSlashMenuOpen(false);
    }
  }

  function applyComposeFormat(command: string, value?: string) {
    const el = composeEditorRef.current;
    if (!el) return;
    el.focus();
    if (command === "createLink") {
      const url = window.prompt("Enter link URL (https://...):");
      if (!url) return;
      const safeUrl = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
      document.execCommand("createLink", false, safeUrl);
    } else {
      document.execCommand(command, false, value);
    }
    syncComposeEditorState();
  }

  function insertComposeMacro(macro: InboxCannedResponse) {
    const el = composeEditorRef.current;
    if (!el) return;
    const firstName = composeName.trim().split(/\s+/)[0] || "there";
    const resolved = macro.content.replace(/\{\{\s*name\s*\}\}/gi, firstName);
    const currentText = el.innerText ?? "";
    if (/(?:^|\s)\/[a-zA-Z0-9_-]*$/.test(currentText)) {
      el.innerText = currentText.replace(/\/[a-zA-Z0-9_-]*$/, resolved);
    } else {
      el.innerText = currentText ? `${currentText.trimEnd()} ${resolved}` : resolved;
    }
    setComposeSlashMenuOpen(false);
    el.focus();
    syncComposeEditorState();
  }

  async function handleComposeFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setComposeAttachError(null);
    const maxBytes = 5 * 1024 * 1024;
    const remaining = 5 - composeAttachments.length;
    if (remaining <= 0) {
      setComposeAttachError("Maximum 5 attachments per email.");
      return;
    }
    const files = Array.from(fileList).slice(0, remaining);
    const added: InboxAttachment[] = [];
    for (const file of files) {
      if (file.size > maxBytes) {
        setComposeAttachError(`"${file.name}" exceeds the 5 MB limit.`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      added.push({
        id: `catt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        filename: file.name,
        contentType: file.type || "application/octet-stream",
        size: file.size,
        url: dataUrl,
      });
    }
    if (added.length > 0) {
      setComposeAttachments((prev) => [...prev, ...added].slice(0, 5));
    }
  }

  async function handleCreateMacro(e: React.FormEvent) {
    e.preventDefault();
    if (!newMacroShortcut.trim() || !newMacroTitle.trim() || !newMacroContent.trim()) return;
    if (usingDemoData) {
      const demo: InboxCannedResponse = {
        id: `macro-${Date.now()}`,
        shortcut: newMacroShortcut.trim().replace(/^\/+/, ""),
        title: newMacroTitle.trim(),
        content: newMacroContent.trim(),
        websiteId: null,
      };
      setCannedResponses((prev) => [...prev, demo]);
      setNewMacroOpen(false);
      setNewMacroShortcut("");
      setNewMacroTitle("");
      setNewMacroContent("");
      return;
    }
    try {
      const res = await fetch("/api/canned-responses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shortcut: newMacroShortcut.trim(),
          title: newMacroTitle.trim(),
          content: newMacroContent.trim(),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { cannedResponse: InboxCannedResponse };
        setCannedResponses((prev) =>
          [...prev, data.cannedResponse].sort((a, b) =>
            a.shortcut.localeCompare(b.shortcut)
          )
        );
        setNewMacroOpen(false);
        setNewMacroShortcut("");
        setNewMacroTitle("");
        setNewMacroContent("");
        addToast(`Saved macro /${data.cannedResponse.shortcut}`);
      }
    } catch {
      addToast("Failed to save macro", "error");
    }
  }

  useEffect(() => {
    if (!composeOpen) return;
    const q = composeTo.trim().toLowerCase();
    const timer = setTimeout(async () => {
      if (usingDemoData) {
        const seen = new Map<string, { id: string; name: string | null; email: string | null }>();
        for (const c of conversations) {
          if (c.contact.email && !seen.has(c.contact.email)) {
            seen.set(c.contact.email, {
              id: c.contact.id,
              name: c.contact.name,
              email: c.contact.email,
            });
          }
        }
        const list = Array.from(seen.values()).filter(
          (c) =>
            !q ||
            c.email?.toLowerCase().includes(q) ||
            c.name?.toLowerCase().includes(q)
        );
        setComposeSuggestions(list);
        const exact = list.find((c) => c.email?.toLowerCase() === q);
        if (exact?.name && !composeName.trim()) {
          setComposeName(exact.name);
        }
        return;
      }

      try {
        const res = await fetch(`/api/contacts?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          contacts: Array<{
            id: string;
            name: string | null;
            email: string | null;
            countryCode?: string | null;
          }>;
        };
        setComposeSuggestions(data.contacts ?? []);
        const exact = (data.contacts ?? []).find(
          (c) => c.email?.toLowerCase() === q
        );
        if (exact?.name && !composeName.trim()) {
          setComposeName(exact.name);
        }
      } catch {
        // ignore search errors
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [composeOpen, composeTo, usingDemoData]);

  async function handleComposeEmail(e: React.FormEvent) {
    e.preventDefault();
    const hasMessage = composeBody.trim().length > 0 || composeAttachments.length > 0;
    if (!composeWebsiteId || !composeTo.trim() || !composeSubject.trim() || !hasMessage) {
      setComposeError("Please fill in website, recipient email, subject, and message.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(composeTo.trim())) {
      setComposeError("Please enter a valid recipient email address.");
      return;
    }
    const ccEmails = composeCc
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const invalidCc = ccEmails.find((addr) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr));
    if (invalidCc) {
      setComposeError(`Invalid CC email address: ${invalidCc}`);
      return;
    }
    setComposing(true);
    setComposeError(null);
    const cleanHtml = composeBodyHtml.trim() ? sanitizeRichHtml(composeBodyHtml) : null;
    try {
      const res = await fetch("/api/conversations/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          websiteId: composeWebsiteId,
          toEmail: composeTo.trim(),
          cc: ccEmails.length > 0 ? ccEmails : undefined,
          customerName: composeName.trim() || undefined,
          subject: composeSubject.trim(),
          bodyText:
            composeBody.trim() ||
            `Sent attachment: ${composeAttachments.map((a) => a.filename).join(", ")}`,
          bodyHtml: cleanHtml ?? undefined,
          attachments: composeAttachments.length > 0 ? composeAttachments : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setComposeError(data.error || "Failed to send email");
        return;
      }
      if (data.conversation) {
        setConversations((prev) =>
          prev.some((c) => c.id === data.conversation.id)
            ? prev
            : [data.conversation, ...prev]
        );
        setSelectedId(data.conversation.id);
      }
      setComposeOpen(false);
      setComposeTo("");
      setComposeCc("");
      setComposeName("");
      setComposeSubject("");
      setComposeBody("");
      setComposeBodyHtml("");
      setComposeAttachments([]);
      setComposeAttachError(null);
      setComposeSlashMenuOpen(false);
      if (composeEditorRef.current) {
        composeEditorRef.current.innerHTML = "";
      }
    } catch {
      setComposeError("Network error while sending email");
    } finally {
      setComposing(false);
    }
  }

  useEffect(() => {
    const savedLeft = localStorage.getItem("emfin_left_pane_width");
    const savedRight = localStorage.getItem("emfin_right_pane_width");
    const savedViewed = localStorage.getItem("emfin_viewed_convs");
    if (savedLeft) {
      const n = Number(savedLeft);
      if (n >= 240 && n <= 560) setLeftWidth(n);
    }
    if (savedRight) {
      const n = Number(savedRight);
      if (n >= 220 && n <= 480) setRightWidth(n);
    }
    if (savedViewed) {
      try {
        setLastViewedAtByConv(JSON.parse(savedViewed) as Record<string, string>);
      } catch {
        // ignore invalid stored JSON
      }
    }
  }, []);

  useEffect(() => {
    if (!draggingPane) return;

    function onPointerMove(e: PointerEvent) {
      if (draggingPane === "left") {
        const next = Math.min(560, Math.max(240, e.clientX));
        setLeftWidth(next);
        localStorage.setItem("emfin_left_pane_width", String(next));
      } else if (draggingPane === "right") {
        const next = Math.min(480, Math.max(220, window.innerWidth - e.clientX));
        setRightWidth(next);
        localStorage.setItem("emfin_right_pane_width", String(next));
      }
    }

    function onPointerUp() {
      setDraggingPane(null);
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [draggingPane]);

  useEffect(() => {
    if (usingDemoData) return;

    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: "agent:subscribe" }));
      };

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data) as {
            type: string;
            conversationId?: string;
            conversation?: InboxConversation;
            message?: InboxMessage;
            senderType?: "contact" | "agent";
            isTyping?: boolean;
            status?: InboxConversation["status"];
          };

          if (data.type === "conversation:new" && data.conversation) {
            const incoming: InboxConversation = {
              ...data.conversation,
              messages: Array.isArray(data.conversation.messages)
                ? data.conversation.messages
                : [],
              tags: Array.isArray(data.conversation.tags) ? data.conversation.tags : [],
            };
            setConversations((prev) => {
              if (prev.some((c) => c.id === incoming.id)) return prev;
              return [incoming, ...prev];
            });
            if (soundEnabled) playNotificationChime();
            addToast(
              `New ${incoming.channel === "email" ? "email" : "chat"} from ${
                incoming.contact.name || incoming.contact.email || "Visitor"
              }`
            );
          } else if (data.type === "message:new" && data.conversationId && data.message) {
            const convId = data.conversationId;
            const msg = data.message;
            setConversations((prev) => {
              const updated = prev.map((c) => {
                if (c.id !== convId) return c;
                const alreadyExists = c.messages.some(
                  (m) =>
                    m.id === msg.id ||
                    (m.id.startsWith("temp-") &&
                      m.bodyText === msg.bodyText &&
                      m.senderType === msg.senderType)
                );
                const nextMessages = alreadyExists
                  ? c.messages.map((m) =>
                      m.id.startsWith("temp-") &&
                      m.bodyText === msg.bodyText &&
                      m.senderType === msg.senderType
                        ? msg
                        : m
                    )
                  : [...c.messages, msg];
                return {
                  ...c,
                  status: msg.senderType === "contact" ? "open" : c.status,
                  messages: nextMessages,
                  lastMessageAt: msg.createdAt,
                };
              });
              return [...updated].sort(
                (a, b) =>
                  new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
              );
            });
            setTypingByConv((prev) => ({ ...prev, [convId]: false }));
            if (msg.senderType === "contact") {
              if (soundEnabled) playNotificationChime();
              if (convId !== selectedId) {
                addToast(
                  `New reply from ${msg.senderName || "Customer"}`
                );
              } else if (!scrollAtBottom) {
                setHasNewBelow(true);
              }
            }
            if (msg.senderType === "agent") {
              setAgentTypingByConv((prev) => {
                if (!prev[convId]) return prev;
                const next = { ...prev };
                delete next[convId];
                return next;
              });
            }
          } else if (data.type === "typing" && data.conversationId) {
            const convId = data.conversationId;
            if (data.senderType === "contact") {
              setTypingByConv((prev) => ({ ...prev, [convId]: Boolean(data.isTyping) }));
            } else if (data.senderType === "agent") {
              const d = data as unknown as {
                agentId?: string;
                agentName?: string;
                isTyping?: boolean;
              };
              if (!d.agentId || d.agentId !== currentUser?.id) {
                setAgentTypingByConv((prev) => {
                  if (d.isTyping) {
                    return {
                      ...prev,
                      [convId]: {
                        agentId: d.agentId,
                        agentName: d.agentName || "Another agent",
                        updatedAt: Date.now(),
                      },
                    };
                  }
                  if (!prev[convId]) return prev;
                  const next = { ...prev };
                  delete next[convId];
                  return next;
                });
              }
            }
          } else if (data.type === "conversation:viewing" && data.conversationId) {
            const d = data as unknown as {
              conversationId: string;
              agentId: string;
              agentName: string;
              isViewing: boolean;
            };
            if (d.agentId && d.agentId !== currentUser?.id) {
              setViewingByConv((prev) => {
                const list = prev[d.conversationId] ?? [];
                const filteredList = list.filter((a) => a.agentId !== d.agentId);
                return {
                  ...prev,
                  [d.conversationId]: d.isViewing
                    ? [...filteredList, { agentId: d.agentId, agentName: d.agentName }]
                    : filteredList,
                };
              });
            }
          } else if (data.type === "conversation:updated" && data.conversationId) {
            const d = data as unknown as {
              conversationId: string;
              status?: InboxConversation["status"];
              ragStatus?: "green" | "amber" | "red" | null;
              assignedAgent?: { id: string; name: string } | null;
            };
            setConversations((prev) =>
              prev.map((c) =>
                c.id === d.conversationId
                  ? {
                      ...c,
                      ...(d.status ? { status: d.status } : {}),
                      ...(d.ragStatus !== undefined
                        ? { ragStatus: d.ragStatus }
                        : {}),
                      ...(d.assignedAgent !== undefined
                        ? { assignedAgent: d.assignedAgent }
                        : {}),
                    }
                  : c
              )
            );
          } else if (data.type === "presence:counts") {
            const d = data as unknown as {
              counts?: Record<string, number>;
              total?: number;
            };
            setLiveVisitorCounts(d.counts ?? {});
            setLiveVisitorTotal(typeof d.total === "number" ? d.total : 0);
          } else if (data.type === "contact:updated") {
            const d = data as unknown as {
              contactId: string;
              name?: string | null;
              isStarred?: boolean;
              hasWarning?: boolean;
              isBlocked?: boolean;
              countryCode?: string | null;
              notes?: string | null;
            };
            setConversations((prev) =>
              prev.map((c) =>
                c.contact.id === d.contactId
                  ? {
                      ...c,
                      contact: {
                        ...c.contact,
                        name: d.name !== undefined ? d.name : c.contact.name,
                        isStarred: d.isStarred ?? c.contact.isStarred,
                        hasWarning: d.hasWarning ?? c.contact.hasWarning,
                        isBlocked: d.isBlocked ?? c.contact.isBlocked,
                        countryCode:
                          d.countryCode !== undefined ? d.countryCode : c.contact.countryCode,
                        notes: d.notes !== undefined ? d.notes : c.contact.notes,
                      },
                    }
                  : c
              )
            );
          }
        } catch {
          // ignore malformed event
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        wsRef.current = null;
        if (!closed) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };
    }

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [usingDemoData]);

  useEffect(() => {
    setIsDarkTheme(document.documentElement.classList.contains("dark"));
  }, []);

  function toggleTheme() {
    const next = !isDarkTheme;
    setIsDarkTheme(next);
    if (next) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("emfin_theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("emfin_theme", "light");
    }
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute("content", next ? "#0f172a" : "#ffffff");
    });
  }

  useEffect(() => {
    if (!websiteMenuOpen && !userMenuOpen && !liveMenuOpen) return;
    function onMouseDown(e: MouseEvent) {
      if (websiteMenuRef.current && !websiteMenuRef.current.contains(e.target as Node)) {
        setWebsiteMenuOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
      if (liveMenuRef.current && !liveMenuRef.current.contains(e.target as Node)) {
        setLiveMenuOpen(false);
      }
    }
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, [websiteMenuOpen, userMenuOpen, liveMenuOpen]);

  function toggleWebsiteFilter(siteId: string) {
    setSelectedWebsiteIds((prev) =>
      prev.includes(siteId) ? prev.filter((id) => id !== siteId) : [...prev, siteId]
    );
  }

  const filtered = useMemo(() => {
    return conversations.filter((c) => {
      if (
        selectedWebsiteIds.length > 0 &&
        !selectedWebsiteIds.includes(c.website.id)
      ) {
        return false;
      }
      const isSpam = Boolean(c.contact.isBlocked);
      if (statusFilter === "spam") {
        if (!isSpam) return false;
      } else {
        if (isSpam) return false;
        if (statusFilter === "open" && c.status !== "open") return false;
        if (statusFilter === "pending" && c.status !== "pending") return false;
        if (statusFilter === "closed" && c.status !== "closed" && c.status !== "resolved") {
          return false;
        }
      }
      if (channelFilter !== "all" && c.channel !== channelFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `#${c.ticketNumber} ${c.ticketNumber} ${c.subject ?? ""} ${c.contact.name ?? ""} ${c.contact.email ?? ""} ${c.website.name} ${c.website.labelName ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [conversations, selectedWebsiteIds, statusFilter, channelFilter, search]);

  const statusCounts = useMemo(() => {
    const counts = { all: 0, open: 0, pending: 0, closed: 0, spam: 0 };
    for (const c of conversations) {
      if (selectedWebsiteIds.length > 0 && !selectedWebsiteIds.includes(c.website.id)) continue;
      if (channelFilter !== "all" && c.channel !== channelFilter) continue;
      if (c.contact.isBlocked) {
        counts.spam += 1;
        continue;
      }
      counts.all += 1;
      if (c.status === "open") counts.open += 1;
      else if (c.status === "pending") counts.pending += 1;
      else if (c.status === "closed" || c.status === "resolved") counts.closed += 1;
    }
    return counts;
  }, [conversations, selectedWebsiteIds, channelFilter]);

  const channelCounts = useMemo(() => {
    const counts = { all: 0, email: 0, web_chat: 0 };
    for (const c of conversations) {
      if (selectedWebsiteIds.length > 0 && !selectedWebsiteIds.includes(c.website.id)) continue;
      const isSpam = Boolean(c.contact.isBlocked);
      if (statusFilter === "spam") {
        if (!isSpam) continue;
      } else {
        if (isSpam) continue;
        if (statusFilter === "open" && c.status !== "open") continue;
        if (statusFilter === "pending" && c.status !== "pending") continue;
        if (statusFilter === "closed" && c.status !== "closed" && c.status !== "resolved") continue;
      }
      counts.all += 1;
      if (c.channel === "email") counts.email += 1;
      else if (c.channel === "web_chat") counts.web_chat += 1;
    }
    return counts;
  }, [conversations, selectedWebsiteIds, statusFilter]);

  const websiteCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of conversations) {
      const isSpam = Boolean(c.contact.isBlocked);
      if (statusFilter === "spam") {
        if (!isSpam) continue;
      } else {
        if (isSpam) continue;
        if (statusFilter === "open" && c.status !== "open") continue;
        if (statusFilter === "pending" && c.status !== "pending") continue;
        if (statusFilter === "closed" && c.status !== "closed" && c.status !== "resolved") continue;
      }
      if (channelFilter !== "all" && c.channel !== channelFilter) continue;
      map[c.website.id] = (map[c.website.id] ?? 0) + 1;
    }
    return map;
  }, [conversations, statusFilter, channelFilter]);

  const active = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? filtered[0] ?? null,
    [conversations, selectedId, filtered]
  );

  const replyText = active ? draftsByConv[active.id]?.text ?? "" : "";
  const replyHtml = active ? draftsByConv[active.id]?.html ?? "" : "";
  const replyAttachments = active ? attachmentsByConv[active.id] ?? [] : [];
  const attachmentError = active ? attachmentErrorByConv[active.id] ?? null : null;

  useEffect(() => {
    const el = replyEditorRef.current;
    if (el) {
      const savedHtml = active?.id ? draftsByConvRef.current[active.id]?.html ?? "" : "";
      if (el.innerHTML !== savedHtml) {
        el.innerHTML = savedHtml;
      }
    }
    setSlashMenuOpen(false);
    updateActiveFormats();
  }, [active?.id]);

  function markConversationViewed(convId: string, lastMessageAt: string) {
    setLastViewedAtByConv((prev) => {
      const existing = prev[convId];
      if (existing && new Date(existing).getTime() >= new Date(lastMessageAt).getTime()) {
        return prev;
      }
      const next = { ...prev, [convId]: lastMessageAt };
      try {
        localStorage.setItem("emfin_viewed_convs", JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }

  const unreadCount = useMemo(() => {
    let count = 0;
    for (const c of conversations) {
      if (c.status === "closed" || c.status === "resolved") continue;
      const viewedAt = lastViewedAtByConv[c.id];
      if (!viewedAt || new Date(viewedAt).getTime() < new Date(c.lastMessageAt).getTime()) {
        count += 1;
      }
    }
    return count;
  }, [conversations, lastViewedAtByConv]);

  useEffect(() => {
    document.title =
      unreadCount > 0 ? `(${unreadCount}) Emfin Loop` : "Emfin Loop";
  }, [unreadCount]);

  useEffect(() => {
    if (active) {
      markConversationViewed(active.id, active.lastMessageAt);
    }
    setHasNewBelow(false);
    setScrollAtBottom(true);
    setCountryMenuOpen(false);
    setSlashMenuOpen(false);
  }, [active?.id, active?.lastMessageAt]);

  useEffect(() => {
    if (!active?.id || !currentUser || !wsRef.current || wsRef.current.readyState !== 1) {
      return;
    }
    const convId = active.id;
    const agentName = currentUser.chatName || currentUser.name;
    wsRef.current.send(
      JSON.stringify({
        type: "conversation:viewing",
        conversationId: convId,
        agentId: currentUser.id,
        agentName,
        isViewing: true,
      })
    );
    return () => {
      if (wsRef.current && wsRef.current.readyState === 1) {
        wsRef.current.send(
          JSON.stringify({
            type: "conversation:viewing",
            conversationId: convId,
            agentId: currentUser.id,
            agentName,
            isViewing: false,
          })
        );
      }
    };
  }, [active?.id, wsConnected, currentUser]);

  useEffect(() => {
    if (scrollAtBottom && threadScrollRef.current) {
      threadScrollRef.current.scrollTo({
        top: threadScrollRef.current.scrollHeight,
        behavior: "smooth",
      });
      setHasNewBelow(false);
    }
  }, [active?.id, active?.messages.length, scrollAtBottom]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((o) => !o);
        setCommandQuery("");
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTypingTarget =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isTypingTarget) return;

      if (e.key.toLowerCase() === "j" && filtered.length > 0) {
        e.preventDefault();
        const idx = filtered.findIndex((c) => c.id === active?.id);
        const next = filtered[(idx + 1) % filtered.length];
        if (next) setSelectedId(next.id);
      } else if (e.key.toLowerCase() === "k" && filtered.length > 0) {
        e.preventDefault();
        const idx = filtered.findIndex((c) => c.id === active?.id);
        const prevIdx = idx <= 0 ? filtered.length - 1 : idx - 1;
        if (filtered[prevIdx]) setSelectedId(filtered[prevIdx].id);
      } else if (e.key.toLowerCase() === "r" && active) {
        e.preventDefault();
        replyEditorRef.current?.focus();
      } else if (e.key.toLowerCase() === "e" && active) {
        e.preventDefault();
        handleStatusChange("closed");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filtered, active]);

  function sendTypingSignal(isTyping: boolean) {
    if (!active || isInternalNote || !wsRef.current || wsRef.current.readyState !== 1) return;
    wsRef.current.send(
      JSON.stringify({
        type: "typing",
        conversationId: active.id,
        senderType: "agent",
        isTyping,
        agentId: currentUser?.id,
        agentName: currentUser ? currentUser.chatName || currentUser.name : "Another agent",
      })
    );
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!active || (!replyText.trim() && replyAttachments.length === 0) || sending) return;
    setSending(true);
    sendTypingSignal(false);

    const cleanHtml = replyHtml.trim() ? sanitizeRichHtml(replyHtml) : null;
    const sentAttachments = [...replyAttachments];
    const finalBodyText =
      replyText.trim() ||
      `Sent attachment: ${sentAttachments.map((a) => a.filename).join(", ")}`;

    const optimisticMsg: InboxMessage = {
      id: `temp-${Date.now()}`,
      senderType: "agent",
      senderName: currentUser ? currentUser.chatName || currentUser.name : "Agent",
      bodyText: finalBodyText,
      bodyHtml: cleanHtml,
      attachments: sentAttachments,
      isInternalNote,
      createdAt: new Date().toISOString(),
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === active.id
          ? {
              ...c,
              messages: [...c.messages, optimisticMsg],
              lastMessageAt: optimisticMsg.createdAt,
            }
          : c
      )
    );
    setDraftsByConv((prev) => {
      if (!prev[active.id]) return prev;
      const next = { ...prev };
      delete next[active.id];
      return next;
    });
    setSlashMenuOpen(false);
    setAttachmentsByConv((prev) => {
      if (!prev[active.id]) return prev;
      const next = { ...prev };
      delete next[active.id];
      return next;
    });
    setAttachmentErrorByConv((prev) => {
      if (!prev[active.id]) return prev;
      const next = { ...prev };
      delete next[active.id];
      return next;
    });
    if (replyEditorRef.current) {
      replyEditorRef.current.innerHTML = "";
    }

    if (!usingDemoData) {
      try {
        const res = await fetch(`/api/conversations/${active.id}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bodyText: optimisticMsg.bodyText,
            bodyHtml: cleanHtml ?? undefined,
            attachments: sentAttachments.length > 0 ? sentAttachments : undefined,
            isInternalNote,
          }),
        });
        if (res.ok) {
          const resData = (await res.json()) as {
            emailSendError?: string | null;
            conversationStatus?: InboxConversation["status"];
          };
          if (resData.conversationStatus) {
            const targetId = active.id;
            const nextSt = resData.conversationStatus;
            setConversations((prev) =>
              prev.map((c) => (c.id === targetId ? { ...c, status: nextSt } : c))
            );
          }
          if (resData.emailSendError) {
            addToast(`Reply saved, but email failed: ${resData.emailSendError}`, "error");
          }
        } else {
          addToast("Failed to send reply", "error");
        }
      } catch (err) {
        console.error("Failed to persist message:", err);
        addToast("Network error while sending reply", "error");
      }
    }

    setSending(false);
  }

  async function handleStatusChange(nextStatus: InboxConversation["status"]) {
    if (!active) return;
    setConversations((prev) =>
      prev.map((c) => (c.id === active.id ? { ...c, status: nextStatus } : c))
    );
    if (!usingDemoData) {
      try {
        await fetch(`/api/conversations/${active.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        });
      } catch (err) {
        console.error("Failed to update status:", err);
      }
    }
  }

  async function handleRagStatusChange(
    nextRag: "green" | "amber" | "red" | null
  ) {
    if (!active) return;
    const resolved = active.ragStatus === nextRag ? null : nextRag;
    const targetId = active.id;
    setConversations((prev) =>
      prev.map((c) => (c.id === targetId ? { ...c, ragStatus: resolved } : c))
    );
    if (!usingDemoData) {
      try {
        await fetch(`/api/conversations/${targetId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ragStatus: resolved }),
        });
      } catch (err) {
        console.error("Failed to update RAG status:", err);
      }
    }
  }

  async function handleAssignAgent(agentId: string | null) {
    if (!active) return;
    const found = agents.find((a) => a.id === agentId) ?? null;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === active.id ? { ...c, assignedAgent: found } : c
      )
    );
    if (!usingDemoData) {
      try {
        await fetch(`/api/conversations/${active.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignedAgentId: agentId }),
        });
      } catch (err) {
        console.error("Failed to assign agent:", err);
      }
    }
  }

  async function toggleContactFlag(field: "isStarred" | "hasWarning") {
    if (!active) return;
    const contactId = active.contact.id;
    const nextVal = !active.contact[field];
    setConversations((prev) =>
      prev.map((c) =>
        c.contact.id === contactId
          ? { ...c, contact: { ...c.contact, [field]: nextVal } }
          : c
      )
    );
    if (!usingDemoData) {
      try {
        await fetch(`/api/contacts/${contactId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [field]: nextVal }),
        });
      } catch (err) {
        console.error("Failed to update contact flag:", err);
      }
    }
  }

  async function handleToggleBlockContact() {
    if (!active) return;
    const contactId = active.contact.id;
    const convId = active.id;
    const nextBlocked = !active.contact.isBlocked;

    setConversations((prev) =>
      prev.map((c) => {
        if (c.contact.id !== contactId) return c;
        return {
          ...c,
          status: nextBlocked && c.id === convId ? "closed" : c.status,
          contact: { ...c.contact, isBlocked: nextBlocked },
        };
      })
    );

    if (!usingDemoData) {
      try {
        await Promise.all([
          fetch(`/api/contacts/${contactId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isBlocked: nextBlocked }),
          }),
          ...(nextBlocked
            ? [
                fetch(`/api/conversations/${convId}`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ status: "closed" }),
                }),
              ]
            : []),
        ]);
      } catch (err) {
        console.error("Failed to update block status:", err);
      }
    }
  }

  async function handleSaveContactName() {
    if (!active || savingContactName) return;
    const contactId = active.contact.id;
    const nextName = contactNameDraft.trim() || null;
    setSavingContactName(true);
    setConversations((prev) =>
      prev.map((c) =>
        c.contact.id === contactId
          ? { ...c, contact: { ...c.contact, name: nextName } }
          : c
      )
    );
    setEditingContactName(false);
    if (!usingDemoData) {
      try {
        await fetch(`/api/contacts/${contactId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: nextName ?? "" }),
        });
      } catch (err) {
        console.error("Failed to update contact name:", err);
      }
    }
    setSavingContactName(false);
  }

  async function handleCountryChange(code: string) {
    if (!active) return;
    const contactId = active.contact.id;
    const nextCode = code.trim().toUpperCase() || null;
    setConversations((prev) =>
      prev.map((c) =>
        c.contact.id === contactId
          ? { ...c, contact: { ...c.contact, countryCode: nextCode } }
          : c
      )
    );
    if (!usingDemoData) {
      try {
        await fetch(`/api/contacts/${contactId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ countryCode: nextCode }),
        });
      } catch (err) {
        console.error("Failed to update country:", err);
      }
    }
  }

  useEffect(() => {
    setNotesDraft(active?.contact.notes ?? "");
    setNotesSaved(false);
  }, [active?.contact.id, active?.contact.notes]);

  async function fetchOrderSummary(
    contactId: string,
    websiteId: string,
    force = false
  ) {
    if (usingDemoData) return;
    setOrderSummaryLoading(true);
    try {
      const res = await fetch(`/api/contacts/${contactId}/order-summary`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ websiteId, force }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        configured: boolean;
        summary: CustomerOrderSummary | null;
      };
      setOrderSummaryConfigured(data.configured);
      if (data.summary) {
        setConversations((prev) =>
          prev.map((c) =>
            c.contact.id === contactId
              ? {
                  ...c,
                  contact: {
                    ...c.contact,
                    customAttributes: {
                      ...(c.contact.customAttributes ?? {}),
                      orderSummary: data.summary,
                    },
                  },
                }
              : c
          )
        );
      }
    } catch (err) {
      console.error("Failed to fetch BigQuery order summary:", err);
    } finally {
      setOrderSummaryLoading(false);
    }
  }

  function buildAdminUrl(
    template: string | undefined,
    vars: { userId?: number | null; ecardId?: number | null }
  ): string | null {
    const raw = template?.trim();
    if (!raw || vars.userId == null) return null;
    if (raw.includes("{{ecard_id}}") && vars.ecardId == null) return null;
    const url = raw
      .split("{{user_id}}")
      .join(String(vars.userId))
      .split("{{ecard_id}}")
      .join(vars.ecardId != null ? String(vars.ecardId) : "");
    return /^https?:\/\//i.test(url) ? url : null;
  }

  useEffect(() => {
    if (
      !active ||
      usingDemoData ||
      !active.contact.email ||
      !active.website.orderConfig?.enabled
    ) {
      return;
    }
    const existing = active.contact.customAttributes?.orderSummary as
      | CustomerOrderSummary
      | undefined;
    const configuredDataset = active.website.orderConfig?.dataset?.trim();
    const expectedDataset =
      configuredDataset && /^[a-zA-Z0-9_]+$/.test(configuredDataset)
        ? configuredDataset
        : `${active.website.name} ${active.website.domain}`
              .toLowerCase()
              .includes("eco2greetings")
          ? "aws_eco2greetings"
          : "aws_ecardshack";
    const isFresh =
      existing &&
      existing.queryVersion === 2 &&
      existing.dataset === expectedDataset &&
      existing.syncedAt &&
      Date.now() - new Date(existing.syncedAt).getTime() < 12 * 60 * 60 * 1000;
    if (!isFresh) {
      void fetchOrderSummary(active.contact.id, active.website.id, false);
    }
  }, [
    active?.contact.id,
    active?.contact.email,
    active?.website.id,
    active?.website.orderConfig?.enabled,
    active?.website.orderConfig?.dataset,
  ]);

  async function handleSaveNotes() {
    if (!active || savingNotes) return;
    if ((active.contact.notes ?? "") === notesDraft) return;
    const contactId = active.contact.id;
    setSavingNotes(true);
    setConversations((prev) =>
      prev.map((c) =>
        c.contact.id === contactId
          ? { ...c, contact: { ...c.contact, notes: notesDraft } }
          : c
      )
    );
    if (!usingDemoData) {
      try {
        await fetch(`/api/contacts/${contactId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: notesDraft }),
        });
        setNotesSaved(true);
        setTimeout(() => setNotesSaved(false), 2000);
      } catch (err) {
        console.error("Failed to save customer notes:", err);
      }
    } else {
      setNotesSaved(true);
      setTimeout(() => setNotesSaved(false), 2000);
    }
    setSavingNotes(false);
  }

  async function handleAddTag(rawName: string) {
    if (!active) return;
    const clean = rawName.trim();
    if (!clean) return;

    const existingTag = availableTags.find(
      (t) => t.name.toLowerCase() === clean.toLowerCase()
    );
    const targetName = existingTag ? existingTag.name : clean;

    if (active.tags.some((t) => t.name.toLowerCase() === targetName.toLowerCase())) {
      setTagInput("");
      setTagDropdownOpen(false);
      return;
    }

    if (usingDemoData) {
      const newTag = existingTag ?? {
        id: `demo-${Date.now()}`,
        name: targetName,
        color: "#64748b",
      };
      if (!existingTag) {
        setAvailableTags((prev) =>
          [...prev, newTag].sort((a, b) => a.name.localeCompare(b.name))
        );
      }
      setConversations((prev) =>
        prev.map((c) =>
          c.id === active.id ? { ...c, tags: [...c.tags, newTag] } : c
        )
      );
      setTagInput("");
      setTagDropdownOpen(false);
      return;
    }

    try {
      const res = await fetch(`/api/conversations/${active.id}/tags`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: targetName }),
      });
      if (res.ok) {
        const data = (await res.json()) as { tag: { id: string; name: string; color: string } };
        setAvailableTags((prev) =>
          prev.some((t) => t.id === data.tag.id)
            ? prev
            : [...prev, data.tag].sort((a, b) => a.name.localeCompare(b.name))
        );
        setConversations((prev) =>
          prev.map((c) =>
            c.id === active.id && !c.tags.some((t) => t.id === data.tag.id)
              ? { ...c, tags: [...c.tags, data.tag] }
              : c
          )
        );
        setTagInput("");
        setTagDropdownOpen(false);
      }
    } catch (err) {
      console.error("Failed to add tag:", err);
    }
  }

  async function handleRemoveTag(tagId: string) {
    if (!active) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === active.id
          ? { ...c, tags: c.tags.filter((t) => t.id !== tagId) }
          : c
      )
    );
    if (!usingDemoData) {
      try {
        await fetch(`/api/conversations/${active.id}/tags?tagId=${encodeURIComponent(tagId)}`, {
          method: "DELETE",
        });
      } catch (err) {
        console.error("Failed to remove tag:", err);
      }
    }
  }

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-slate-50 pb-[env(safe-area-inset-bottom)] dark:bg-slate-950">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <img
            src="/logo.webp"
            alt="Emfin Loop"
            className="h-8 w-8 shrink-0 rounded-lg object-contain"
          />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              Emfin Loop
            </h1>
            <p className="hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
              Unified messaging
            </p>
          </div>
          {usingDemoData && (
            <span className="ml-2 hidden rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 lg:inline-block">
              Preview Mode (Connect Postgres &amp; run db:seed for live data)
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {websites.length > 0 && (
            <div ref={liveMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setLiveMenuOpen((o) => !o)}
                title="Live visitors across websites"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <span className="relative flex h-2 w-2">
                  {liveVisitorTotal > 0 && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex h-2 w-2 rounded-full ${
                      liveVisitorTotal > 0
                        ? "bg-emerald-500"
                        : "bg-slate-300 dark:bg-slate-600"
                    }`}
                  />
                </span>
                <span className="tabular-nums font-semibold">{liveVisitorTotal}</span>
                <span className="hidden sm:inline text-slate-500 dark:text-slate-400">
                  Live
                </span>
              </button>

              {liveMenuOpen && (
                <div className="fixed left-3 right-3 top-14 z-40 mt-1 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-800 sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-1.5 sm:w-64">
                  <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 px-2 pb-1.5 dark:border-slate-700">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Live Visitors Now
                    </span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      {liveVisitorTotal} total
                    </span>
                  </div>
                  <div className="space-y-1">
                    {websites.map((w) => {
                      const count = liveVisitorCounts[w.id] ?? 0;
                      return (
                        <div
                          key={w.id}
                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: w.labelColor || "#475569" }}
                            />
                            <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                              {w.name}
                            </span>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                              count > 0
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : "bg-slate-100 text-slate-500 dark:bg-slate-700/70 dark:text-slate-400"
                            }`}
                          >
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {websites.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!composeWebsiteId && websites[0]) {
                  setComposeWebsiteId(websites[0].id);
                }
                setComposeError(null);
                setComposeOpen(true);
              }}
              title="Compose Email"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white transition hover:bg-blue-700"
            >
              <Mail className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Compose Email</span>
            </button>
          )}
          <Link
            href="/analytics"
            title="Analytics"
            aria-label="Analytics"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <BarChart3 className="h-4 w-4" />
          </Link>
          <Link
            href="/websites"
            title="Settings"
            aria-label="Settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <Settings className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            title={soundEnabled ? "Mute notification sound" : "Enable notification sound"}
            aria-label={soundEnabled ? "Mute notification sound" : "Enable notification sound"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-400" />
            )}
          </button>

          {/* User Initials Badge & Menu */}
          <div ref={userMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen((o) => !o)}
              title={currentUser?.name || "Account"}
              aria-label="User menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white ring-2 ring-slate-200 transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:ring-slate-700 dark:hover:bg-white"
            >
              {getInitials(currentUser?.name ?? null, currentUser?.email ?? null)}
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                {currentUser && (
                  <div className="border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {currentUser.name}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {currentUser.email}
                    </p>
                  </div>
                )}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      toggleTheme();
                    }}
                    className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <span className="flex items-center gap-2">
                      {isDarkTheme ? (
                        <Sun className="h-3.5 w-3.5 text-amber-400" />
                      ) : (
                        <Moon className="h-3.5 w-3.5 text-slate-500" />
                      )}
                      <span>{isDarkTheme ? "Light Mode" : "Dark Mode"}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setSignOutModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main 3-Pane Workspace */}
      <div
        style={
          {
            "--left-pane-width": `${leftWidth}px`,
            "--right-pane-width": `${rightWidth}px`,
          } as React.CSSProperties
        }
        className={`flex min-h-0 flex-1 ${
          draggingPane ? "select-none cursor-col-resize" : ""
        }`}
      >
        {/* Left Rail: Views & Conversation Queue */}
        <aside
          className={`${
            mobileView === "list" ? "flex w-full" : "hidden"
          } shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:flex md:w-[var(--left-pane-width)]`}
        >
          {/* Top-level Status Filters: All, Open, Pending, Closed, Spam */}
          <div className="flex gap-1 border-b border-slate-200 p-2 text-xs dark:border-slate-800">
            {(
              [
                { id: "all", label: "All", icon: Inbox, count: statusCounts.all },
                { id: "open", label: "Open", icon: MessageSquare, count: statusCounts.open },
                { id: "pending", label: "Pending", icon: Clock, count: statusCounts.pending },
                { id: "closed", label: "Closed", icon: CheckCircle2, count: statusCounts.closed },
                { id: "spam", label: "Spam", icon: Ban, count: statusCounts.spam },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  title={tab.label}
                  aria-label={`${tab.label} (${tab.count})`}
                  className={`flex flex-1 items-center justify-center gap-1 rounded-md px-1.5 py-1.5 font-medium transition ${
                    statusFilter === tab.id
                      ? tab.id === "spam"
                        ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                        : "bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300"
                      : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span
                    className={
                      tab.id === "all"
                        ? undefined
                        : leftWidth < 430
                        ? "hidden sm:inline md:hidden"
                        : "hidden sm:inline"
                    }
                  >
                    {tab.label}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                      statusFilter === tab.id
                        ? tab.id === "spam"
                          ? "bg-amber-100 text-amber-700 dark:bg-amber-900/70 dark:text-amber-200"
                          : "bg-blue-100 text-blue-700 dark:bg-blue-900/70 dark:text-blue-200"
                        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Sub-filter by Channel (All, Email, Chat) + Needs Reply + Multi-select Websites */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50/70 px-2 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "all", label: "All", count: channelCounts.all },
                  { id: "email", label: "Email", count: channelCounts.email },
                  { id: "web_chat", label: "Chat", count: channelCounts.web_chat },
                ] as const
              ).map((ch) => (
                <button
                  key={ch.id}
                  onClick={() => setChannelFilter(ch.id)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${
                    channelFilter === ch.id
                      ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                      : "text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                  }`}
                >
                  <span>{ch.label}</span>
                  <span className="text-[10px] opacity-75">({ch.count})</span>
                </button>
              ))}
            </div>

            <div ref={websiteMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setWebsiteMenuOpen((o) => !o)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                  selectedWebsiteIds.length > 0
                    ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <Globe className="h-3 w-3 shrink-0" />
                <span className="max-w-[90px] truncate">
                  {selectedWebsiteIds.length === 0
                    ? "All"
                    : selectedWebsiteIds.length === 1
                    ? websites.find((w) => w.id === selectedWebsiteIds[0])?.name ||
                      "1 Site"
                    : `${selectedWebsiteIds.length} Sites`}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
              </button>

              {websiteMenuOpen && (
                <div className="absolute right-0 z-30 mt-1 w-56 max-w-[calc(100vw-1rem)] rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800 md:left-0 md:right-auto">
                  <button
                    type="button"
                    onClick={() => setSelectedWebsiteIds([])}
                    className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        readOnly
                        checked={selectedWebsiteIds.length === 0}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
                      />
                      <span>All Websites</span>
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {Object.values(websiteCounts).reduce((a, b) => a + b, 0)}
                    </span>
                  </button>
                  <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
                  <div className="max-h-48 overflow-y-auto">
                    {websites.map((w) => {
                      const checked = selectedWebsiteIds.includes(w.id);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => toggleWebsiteFilter(w.id)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              readOnly
                              checked={checked}
                              className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
                            />
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: w.labelColor || "#475569" }}
                            />
                            <span className="truncate">{w.name}</span>
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-400">
                            {websiteCounts[w.id] ?? 0}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="border-b border-slate-200 p-2 dark:border-slate-800">
            <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tickets or customers..."
                className="w-full bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400 dark:text-slate-100"
              />
            </div>
          </div>

          {filtered.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900/80">
              <label className="flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={
                    filtered.length > 0 &&
                    filtered.every((c) => selectedConvIds.includes(c.id))
                  }
                  onChange={() => {
                    const allFilteredSelected = filtered.every((c) =>
                      selectedConvIds.includes(c.id)
                    );
                    if (allFilteredSelected) {
                      const filteredSet = new Set(filtered.map((c) => c.id));
                      setSelectedConvIds((prev) => prev.filter((id) => !filteredSet.has(id)));
                    } else {
                      setSelectedConvIds((prev) =>
                        Array.from(new Set([...prev, ...filtered.map((c) => c.id)]))
                      );
                    }
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
                />
                <span className="font-medium">
                  {selectedConvIds.length > 0
                    ? `${selectedConvIds.length} selected`
                    : "Select all"}
                </span>
              </label>

              {selectedConvIds.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setBulkConfirmModal({ action: "spam", count: selectedConvIds.length })
                    }
                    className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                  >
                    <Ban className="h-3 w-3" />
                    Spam
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBulkConfirmModal({ action: "delete", count: selectedConvIds.length })
                    }
                    className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-2 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                <Inbox className="h-7 w-7 text-slate-300 dark:text-slate-600" />
                <p>No conversations match this filter.</p>
                {(statusFilter !== "all" ||
                  channelFilter !== "all" ||
                  selectedWebsiteIds.length > 0 ||
                  search.trim() !== "") && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("all");
                      setChannelFilter("all");
                      setSelectedWebsiteIds([]);
                      setSearch("");
                    }}
                    className="mt-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              filtered.map((conv) => {
                const isSelected = active?.id === conv.id;
                const isChecked = selectedConvIds.includes(conv.id);
                const viewedAt = lastViewedAtByConv[conv.id];
                const isViewed =
                  Boolean(viewedAt) &&
                  new Date(viewedAt).getTime() >= new Date(conv.lastMessageAt).getTime();
                const isUnread = !isViewed && !isSelected;
                const latestCustomerMsg = [...conv.messages]
                  .reverse()
                  .find((m) => m.senderType === "contact");
                const lastPublicMsg = [...conv.messages]
                  .reverse()
                  .find((m) => !m.isInternalNote);
                const normalizedStatus =
                  conv.status === "resolved" ? "closed" : conv.status;
                const rawPreviewText =
                  conv.channel === "web_chat"
                    ? latestCustomerMsg?.bodyText ??
                      lastPublicMsg?.bodyText ??
                      "New live chat"
                    : lastPublicMsg?.bodyText ?? "";
                const previewText = rawPreviewText
                  .replace(/<style[\s\S]*?<\/style>/gi, " ")
                  .replace(/<script[\s\S]*?<\/script>/gi, " ")
                  .replace(/<head[\s\S]*?<\/head>/gi, " ")
                  .replace(/\[cid:[^\]]*\]?/gi, " ")
                  .replace(/<[^>]+>/g, " ")
                  .replace(/@[a-z-]+\s*[^{;]*\{[\s\S]*?\}\s*\}/gi, " ")
                  .replace(/@[a-z-]+\s*\([^)]*\)\s*\{[^}]*\}/gi, " ")
                  .replace(/&nbsp;/gi, " ")
                  .replace(/&amp;/gi, "&")
                  .replace(/&lt;/gi, "<")
                  .replace(/&gt;/gi, ">")
                  .replace(/&quot;/gi, '"')
                  .replace(/&#39;|&apos;/gi, "'")
                  .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
                  .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
                    String.fromCharCode(parseInt(hex, 16))
                  )
                  .replace(/\s+/g, " ")
                  .trim();

                return (
                  <div
                    key={conv.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedId(conv.id);
                      setMobileView("thread");
                      markConversationViewed(conv.id, conv.lastMessageAt);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(conv.id);
                        setMobileView("thread");
                        markConversationViewed(conv.id, conv.lastMessageAt);
                      }
                    }}
                    className={`group relative w-full cursor-pointer p-3 text-left transition ${
                      isUnread
                        ? "border-l-2 border-l-blue-600 dark:border-l-blue-400"
                        : "border-l-2 border-l-transparent"
                    } ${
                      isChecked
                        ? "bg-amber-50/60 dark:bg-amber-950/20"
                        : isSelected
                        ? "bg-blue-50/80 dark:bg-blue-950/40"
                        : isViewed
                        ? "bg-slate-100/75 hover:bg-slate-100 dark:bg-slate-800/35 dark:hover:bg-slate-800/60"
                        : "bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    {/* Hover quick actions */}
                    <div className="absolute right-2 top-2 z-10 hidden items-center gap-1 rounded-md border border-slate-200 bg-white/95 px-1 py-0.5 shadow-sm backdrop-blur group-hover:flex dark:border-slate-700 dark:bg-slate-800/95">
                      {conv.status !== "closed" && (
                        <button
                          type="button"
                          title="Close ticket"
                          onClick={async (e) => {
                            e.stopPropagation();
                            setConversations((prev) =>
                              prev.map((c) =>
                                c.id === conv.id ? { ...c, status: "closed" } : c
                              )
                            );
                            if (!usingDemoData) {
                              await fetch(`/api/conversations/${conv.id}`, {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ status: "closed" }),
                              }).catch(() => {});
                            }
                          }}
                          className="rounded p-1 text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 dark:text-slate-400 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-400"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {!conv.contact.isBlocked ? (
                        <button
                          type="button"
                          title="Mark as spam"
                          onClick={(e) => {
                            e.stopPropagation();
                            setBulkConfirmModal({
                              action: "spam",
                              count: 1,
                              ids: [conv.id],
                            });
                          }}
                          className="rounded p-1 text-slate-500 hover:bg-amber-50 hover:text-amber-600 dark:text-slate-400 dark:hover:bg-amber-950/50 dark:hover:text-amber-400"
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          title="Delete conversation"
                          onClick={(e) => {
                            e.stopPropagation();
                            setBulkConfirmModal({
                              action: "delete",
                              count: 1,
                              ids: [conv.id],
                            });
                          }}
                          className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelectConv(conv.id)}
                          aria-label={`Select ticket #${conv.ticketNumber}`}
                          className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-blue-600"
                        />
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                          style={{ backgroundColor: conv.website.labelColor || "#475569" }}
                        >
                          {conv.website.labelName || conv.website.name}
                        </span>
                        <span
                          className={`truncate text-xs ${
                            isUnread || isSelected
                              ? "font-semibold text-slate-900 dark:text-slate-100"
                              : "font-medium text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          {conv.contact.name || conv.contact.email || "Visitor"}
                        </span>
                        <CountryFlag code={conv.contact.countryCode} />
                        {conv.contact.isStarred && (
                          <Star
                            aria-label="Premium / Bespoke"
                            className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500"
                          />
                        )}
                        {conv.contact.hasWarning && (
                          <AlertTriangle
                            aria-label="Warning"
                            className="h-3.5 w-3.5 shrink-0 text-red-500"
                          />
                        )}
                      </div>
                      <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400 group-hover:opacity-0">
                        {isUnread && (
                          <span
                            title="Unread"
                            className="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400"
                          />
                        )}
                        #{conv.ticketNumber}
                      </span>
                    </div>

                    {conv.channel === "email" && conv.subject && (
                      <p
                        className={`mt-1 truncate text-xs ${
                          isUnread || isSelected
                            ? "font-semibold text-slate-800 dark:text-slate-200"
                            : "font-medium text-slate-600 dark:text-slate-400"
                        }`}
                      >
                        {conv.subject}
                      </p>
                    )}

                    {previewText && (
                      <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                        {previewText}
                      </p>
                    )}

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            conv.channel === "web_chat"
                              ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                          }`}
                        >
                          {conv.channel === "web_chat" ? (
                            <MessageSquare className="h-2.5 w-2.5" />
                          ) : (
                            <Mail className="h-2.5 w-2.5" />
                          )}
                          {conv.channel === "web_chat" ? "Chat" : "Email"}
                        </span>
                        <span
                          className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium capitalize ${
                            normalizedStatus === "open"
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : normalizedStatus === "pending"
                              ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {normalizedStatus}
                        </span>
                        {conv.ragStatus && (
                          <span
                            title={`Status: ${conv.ragStatus.charAt(0).toUpperCase() + conv.ragStatus.slice(1)}`}
                            aria-label={`Status ${conv.ragStatus}`}
                            className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15 ${
                              conv.ragStatus === "green"
                                ? "bg-emerald-500"
                                : conv.ragStatus === "amber"
                                  ? "bg-amber-400"
                                  : "bg-red-500"
                            }`}
                          />
                        )}
                        {conv.aiActive && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-purple-50 px-1.5 py-0.5 text-[10px] font-medium text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                            <Bot className="h-2.5 w-2.5" />
                            AI
                          </span>
                        )}
                        {agentTypingByConv[conv.id] && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                            {agentTypingByConv[conv.id].agentName} replying...
                          </span>
                        )}
                      </div>
                      <span
                        suppressHydrationWarning
                        className="shrink-0 text-[10px] text-slate-400 dark:text-slate-500"
                      >
                        {formatListTimestamp(conv.lastMessageAt)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Left-Center Resize Handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize tickets column"
          onPointerDown={() => setDraggingPane("left")}
          className={`hidden w-1 shrink-0 cursor-col-resize transition-colors md:block ${
            draggingPane === "left" ? "bg-blue-500" : "bg-transparent hover:bg-blue-400/60"
          }`}
        />

        {/* Center Pane: Conversation Thread & Composer */}
        <main
          className={`${
            mobileView === "thread" ? "flex" : "hidden"
          } min-w-0 flex-1 flex-col bg-slate-50 dark:bg-slate-950 md:flex`}
        >
          {active ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-5 sm:py-3 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <button
                    type="button"
                    onClick={handleMobileBackToList}
                    title="Back to tickets"
                    aria-label="Back to tickets"
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 md:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  {active.website.iconUrl && (
                    <img
                      src={active.website.iconUrl}
                      alt={active.website.name}
                      title={active.website.name}
                      className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {active.channel === "web_chat"
                          ? "Live chat"
                          : active.subject || "Support Conversation"}
                      </h2>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        #{active.ticketNumber}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {active.website.name} &middot; {active.website.supportEmail}
                      </p>
                      {(viewingByConv[active.id]?.length ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <Eye className="h-2.5 w-2.5" />
                          {viewingByConv[active.id].map((v) => v.agentName).join(", ")} viewing
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <div
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                    title="Set ticket colour status (Green / Amber / Red)"
                  >
                    {(["green", "amber", "red"] as const).map((color) => {
                      const isSelected = active.ragStatus === color;
                      const dotClass =
                        color === "green"
                          ? "bg-emerald-500"
                          : color === "amber"
                            ? "bg-amber-400"
                            : "bg-red-500";
                      const ringClass =
                        color === "green"
                          ? "ring-emerald-500/40"
                          : color === "amber"
                            ? "ring-amber-400/50"
                            : "ring-red-500/40";
                      return (
                        <button
                          key={color}
                          type="button"
                          onClick={() => handleRagStatusChange(color)}
                          title={`${color.charAt(0).toUpperCase() + color.slice(1)}${isSelected ? " (click to clear)" : ""}`}
                          aria-label={`Set status ${color}`}
                          className={`h-3 w-3 rounded-full transition ${dotClass} ${
                            isSelected
                              ? `scale-110 ring-2 ring-offset-1 ring-offset-white dark:ring-offset-slate-800 ${ringClass}`
                              : "opacity-35 hover:opacity-80"
                          }`}
                        />
                      );
                    })}
                  </div>
                  {active.channel === "web_chat" && (
                    <button
                      type="button"
                      onClick={async () => {
                        const next = !active.aiActive;
                        setConversations((prev) =>
                          prev.map((c) =>
                            c.id === active.id ? { ...c, aiActive: next } : c
                          )
                        );
                        if (!usingDemoData) {
                          await fetch(`/api/conversations/${active.id}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ aiActive: next }),
                          }).catch(() => {});
                        }
                      }}
                      title={
                        active.aiActive
                          ? "AI auto-replies enabled (click to pause)"
                          : "AI auto-replies paused (click to enable)"
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                        active.aiActive
                          ? "border-purple-300 bg-purple-50 text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-300"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      }`}
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">
                        {active.aiActive ? "AI On" : "AI Off"}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMobileDetailsOpen(true)}
                    title="Customer details"
                    aria-label="Customer details"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 lg:hidden"
                  >
                    <User className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleBlockContact}
                    title={
                      active.contact.isBlocked
                        ? "Unblock sender"
                        : "Mark as spam & block future emails from this sender"
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 sm:px-2.5 py-1.5 text-xs font-medium transition ${
                      active.contact.isBlocked
                        ? "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                        : "border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                    }`}
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">
                      {active.contact.isBlocked ? "Blocked (Unblock)" : "Spam / Block"}
                    </span>
                  </button>
                  <select
                    value={active.status === "resolved" ? "closed" : active.status}
                    onChange={(e) =>
                      handleStatusChange(e.target.value as InboxConversation["status"])
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2 sm:px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="open">Open</option>
                    <option value="pending">Pending</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>

              {/* Messages */}
              <div className="relative flex min-h-0 flex-1 flex-col">
                <div
                  ref={threadScrollRef}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    const atBottom =
                      el.scrollHeight - el.scrollTop - el.clientHeight < 60;
                    setScrollAtBottom(atBottom);
                    if (atBottom) setHasNewBelow(false);
                  }}
                  className="flex-1 overflow-y-auto p-4"
                >
                  {active.messages.map((msg, idx) => {
                    const prevMsg = idx > 0 ? active.messages[idx - 1] : null;
                    const dateLabel = getDateDividerLabel(msg.createdAt);
                    const prevDateLabel = prevMsg
                      ? getDateDividerLabel(prevMsg.createdAt)
                      : null;
                    const showDateDivider = dateLabel !== prevDateLabel;
                    const isGrouped = Boolean(
                      !showDateDivider &&
                        prevMsg &&
                        !msg.isInternalNote &&
                        !prevMsg.isInternalNote &&
                        prevMsg.senderType === msg.senderType &&
                        (prevMsg.senderName ?? "") === (msg.senderName ?? "") &&
                        new Date(msg.createdAt).getTime() -
                          new Date(prevMsg.createdAt).getTime() <
                          2 * 60 * 1000
                    );
                    const isContact = msg.senderType === "contact";
                    const isAi = msg.senderType === "ai";
                    return (
                      <div key={msg.id}>
                        {showDateDivider && (
                          <div className="my-3 flex items-center justify-center">
                            <span
                              suppressHydrationWarning
                              className="rounded-full border border-slate-200 bg-white/90 px-3 py-0.5 text-[11px] font-medium text-slate-500 shadow-sm dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-400"
                            >
                              {dateLabel}
                            </span>
                          </div>
                        )}
                        <div
                          className={`flex flex-col ${
                            isContact ? "items-start" : "items-end"
                          } ${idx === 0 || showDateDivider ? "" : isGrouped ? "mt-1" : "mt-2"}`}
                        >
                          <div
                            className={`max-w-full overflow-hidden rounded-xl px-3 py-1.5 text-sm shadow-sm sm:max-w-xl ${
                              msg.isInternalNote
                                ? "border border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-100"
                                : isContact
                                ? "border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                                : isAi
                                ? "border border-purple-200 bg-purple-50 text-purple-950 dark:border-purple-800/60 dark:bg-purple-950/50 dark:text-purple-100"
                                : "bg-blue-600 text-white"
                            }`}
                          >
                            {!isGrouped && (
                              <div className="mb-0.5 flex items-center justify-between gap-3 text-[11px] opacity-75">
                                <div className="flex items-center gap-1.5">
                                  {msg.isInternalNote ? (
                                    <>
                                      <StickyNote className="h-3 w-3" />
                                      <span>Internal Note</span>
                                    </>
                                  ) : isAi ? (
                                    <>
                                      <Bot className="h-3 w-3" />
                                      <span>AI First-Responder</span>
                                    </>
                                  ) : isContact ? (
                                    <span>
                                      {active.contact.name ||
                                        active.contact.email ||
                                        "Customer"}
                                    </span>
                                  ) : (
                                    <span>{msg.senderName || "Agent"}</span>
                                  )}
                                </div>
                                <span
                                  suppressHydrationWarning
                                  className="shrink-0 text-[10px]"
                                >
                                  {formatListTimestamp(msg.createdAt)}
                                </span>
                              </div>
                            )}
                            {msg.bodyHtml ? (
                              <div
                                className="overflow-x-auto leading-relaxed break-words [&_*]:!max-w-full [&_*]:!min-w-0 [&_*]:!bg-transparent [&_*]:!text-inherit [&_a]:underline [&_img]:!h-auto [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-1 last:[&_p]:mb-0 [&_table]:!w-full [&_td]:!w-auto [&_ul]:list-disc [&_ul]:pl-5"
                                dangerouslySetInnerHTML={{
                                  __html: sanitizeRichHtml(msg.bodyHtml),
                                }}
                              />
                            ) : (
                              <p className="whitespace-pre-wrap leading-relaxed">
                                {msg.bodyText}
                              </p>
                            )}
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="mt-2 space-y-2">
                                {msg.attachments.map((att) => {
                                  const isImg = att.contentType.startsWith("image/");
                                  return isImg ? (
                                    <button
                                      key={att.id}
                                      type="button"
                                      onClick={() =>
                                        setLightboxImage({
                                          url: att.url,
                                          filename: att.filename,
                                        })
                                      }
                                      className="block overflow-hidden rounded-lg border border-black/10 transition hover:opacity-90 dark:border-white/15"
                                    >
                                      <img
                                        src={att.url}
                                        alt={att.filename}
                                        className="max-h-56 w-auto max-w-full object-contain"
                                      />
                                    </button>
                                  ) : (
                                    <a
                                      key={att.id}
                                      href={att.url}
                                      download={att.filename}
                                      className="inline-flex max-w-full items-center gap-2 rounded-lg border border-black/10 bg-black/5 px-2.5 py-1.5 text-xs font-medium hover:bg-black/10 dark:border-white/15 dark:bg-white/10 dark:hover:bg-white/15"
                                    >
                                      <FileText className="h-3.5 w-3.5 shrink-0" />
                                      <span className="truncate">{att.filename}</span>
                                      <Download className="h-3 w-3 shrink-0 opacity-70" />
                                    </a>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {typingByConv[active.id] && (
                    <div className="mt-2 text-xs italic text-slate-500 dark:text-slate-400">
                      {active.contact.name || "Visitor"} is typing...
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {!scrollAtBottom && (
                  <button
                    type="button"
                    onClick={() => {
                      threadScrollRef.current?.scrollTo({
                        top: threadScrollRef.current.scrollHeight,
                        behavior: "smooth",
                      });
                      setHasNewBelow(false);
                      setScrollAtBottom(true);
                    }}
                    className={`absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium shadow-lg transition ${
                      hasNewBelow
                        ? "bg-blue-600 text-white hover:bg-blue-700"
                        : "border border-slate-200 bg-white/95 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200"
                    }`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                    <span>{hasNewBelow ? "New messages below" : "Jump to latest"}</span>
                  </button>
                )}
              </div>

              {/* Composer */}
              <form
                onSubmit={handleSend}
                className="border-t border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                {agentTypingByConv[active.id] && (
                  <div className="mb-2 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      <strong>{agentTypingByConv[active.id].agentName}</strong> is currently
                      replying to this conversation.
                    </span>
                  </div>
                )}

                <div className="mb-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsInternalNote(false)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      !isInternalNote
                        ? "bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300"
                        : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    }`}
                  >
                    Reply ({active.channel === "web_chat" ? "Live Chat" : "Email"})
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsInternalNote(true)}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                      isInternalNote
                        ? "bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200"
                        : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    }`}
                  >
                    <StickyNote className="h-3 w-3" />
                    Internal Note
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip"
                  className="hidden"
                  onChange={(e) => {
                    handleFileSelect(e.target.files);
                    e.target.value = "";
                  }}
                />

                <div className="flex gap-2">
                  <div
                    className={`flex flex-1 flex-col rounded-lg border transition-colors ${
                      isInternalNote
                        ? "border-amber-300 bg-amber-50/50 focus-within:border-amber-400 dark:border-amber-800 dark:bg-amber-950/30"
                        : "border-slate-200 bg-white focus-within:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                    }`}
                  >
                    {/* Joined Formatting & Expand Toolbar */}
                    <div
                      className={`flex items-center justify-between gap-1 rounded-t-lg border-b px-2 py-1 ${
                        isInternalNote
                          ? "border-amber-200/80 bg-amber-100/40 dark:border-amber-800/60 dark:bg-amber-950/40"
                          : "border-slate-200 bg-slate-50/80 dark:border-slate-700 dark:bg-slate-800/80"
                      }`}
                    >
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          title="Bold (Ctrl+B)"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applyFormat("bold");
                            updateActiveFormats();
                          }}
                          className={`rounded p-1 transition ${
                            activeFormats.bold
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300"
                              : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                          }`}
                        >
                          <Bold className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Italic (Ctrl+I)"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applyFormat("italic");
                            updateActiveFormats();
                          }}
                          className={`rounded p-1 transition ${
                            activeFormats.italic
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300"
                              : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                          }`}
                        >
                          <Italic className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Underline (Ctrl+U)"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applyFormat("underline");
                            updateActiveFormats();
                          }}
                          className={`rounded p-1 transition ${
                            activeFormats.underline
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300"
                              : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                          }`}
                        >
                          <Underline className="h-3.5 w-3.5" />
                        </button>
                        <span className="mx-1 h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
                        <button
                          type="button"
                          title="Bulleted list"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applyFormat("insertUnorderedList");
                          }}
                          className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                        >
                          <List className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Numbered list"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applyFormat("insertOrderedList");
                          }}
                          className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                        >
                          <ListOrdered className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Insert link"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applyFormat("createLink");
                          }}
                          className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                        </button>
                        <span className="mx-1 h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
                        <button
                          type="button"
                          title="Attach file or image (max 5 MB)"
                          onClick={() => fileInputRef.current?.click()}
                          className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Canned responses (type /)"
                          onClick={() => {
                            setSlashMenuOpen((o) => !o);
                            setSlashQuery("");
                          }}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium transition ${
                            slashMenuOpen
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300"
                              : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                          }`}
                        >
                          <Zap className="h-3 w-3" />
                          <span className="hidden sm:inline">Macros</span>
                        </button>
                        {!isInternalNote && (
                          <button
                            type="button"
                            disabled={aiDrafting}
                            title="Draft reply with Gemini AI (tip: type brief instructions first to guide the draft)"
                            onClick={handleAiDraft}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-purple-600 transition hover:bg-purple-50 hover:text-purple-700 disabled:opacity-50 dark:text-purple-400 dark:hover:bg-purple-950/50 dark:hover:text-purple-300"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span className="hidden sm:inline">
                              {aiDrafting ? "Drafting..." : "AI Draft"}
                            </span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setComposerExpanded((prev) => !prev)}
                        title={composerExpanded ? "Contract message box" : "Expand message box"}
                        aria-label={composerExpanded ? "Contract message box" : "Expand message box"}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-slate-500 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                      >
                        {composerExpanded ? (
                          <Minimize2 className="h-3.5 w-3.5" />
                        ) : (
                          <Maximize2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    {replyAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 border-b border-slate-100 px-2.5 py-2 dark:border-slate-700/70">
                        {replyAttachments.map((att) => (
                          <div
                            key={att.id}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            {att.contentType.startsWith("image/") ? (
                              <img
                                src={att.url}
                                alt={att.filename}
                                className="h-5 w-5 rounded object-cover"
                              />
                            ) : (
                              <FileText className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            <span className="max-w-[140px] truncate">{att.filename}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachmentsByConv((prev) => ({
                                  ...prev,
                                  [active.id]: (prev[active.id] ?? []).filter(
                                    (item) => item.id !== att.id
                                  ),
                                }))
                              }
                              className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-100"
                              aria-label={`Remove ${att.filename}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {attachmentError && (
                      <div className="border-b border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                        {attachmentError}
                      </div>
                    )}

                    <div className="relative flex-1">
                      {slashMenuOpen && (
                        <div className="absolute bottom-full left-0 z-50 mb-1.5 w-80 max-w-full rounded-lg border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                          <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 dark:border-slate-700">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              Canned Responses
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setNewMacroOpen((v) => !v)}
                                className="inline-flex items-center gap-0.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/70 dark:text-blue-300"
                              >
                                <Plus className="h-2.5 w-2.5" />
                                New Macro
                              </button>
                              <button
                                type="button"
                                onClick={() => setSlashMenuOpen(false)}
                                className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {newMacroOpen ? (
                            <div className="space-y-1.5 text-xs">
                              <input
                                type="text"
                                placeholder="Title (e.g. Refund Policy)"
                                value={newMacroTitle}
                                onChange={(e) => setNewMacroTitle(e.target.value)}
                                className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                              <input
                                type="text"
                                placeholder="Shortcut (e.g. refund)"
                                value={newMacroShortcut}
                                onChange={(e) => setNewMacroShortcut(e.target.value)}
                                className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                              <textarea
                                rows={2}
                                placeholder="Message body (use {{name}} for customer name)..."
                                value={newMacroContent}
                                onChange={(e) => setNewMacroContent(e.target.value)}
                                className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setNewMacroOpen(false)}
                                  className="rounded px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    !newMacroTitle.trim() ||
                                    !newMacroShortcut.trim() ||
                                    !newMacroContent.trim()
                                  }
                                  onClick={handleCreateMacro}
                                  className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                >
                                  Save Macro
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="max-h-48 space-y-1 overflow-y-auto">
                              {cannedResponses
                                .filter((m) => {
                                  if (!slashQuery) return true;
                                  const q = slashQuery.toLowerCase();
                                  return (
                                    m.title.toLowerCase().includes(q) ||
                                    m.shortcut.toLowerCase().includes(q) ||
                                    m.content.toLowerCase().includes(q)
                                  );
                                })
                                .map((macro) => (
                                  <button
                                    key={macro.id}
                                    type="button"
                                    onClick={() => insertMacro(macro)}
                                    className="flex w-full flex-col rounded-md px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700/70"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                        {macro.title}
                                      </span>
                                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                                        /{macro.shortcut}
                                      </span>
                                    </div>
                                    <span className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                                      {macro.content}
                                    </span>
                                  </button>
                                ))}
                              {cannedResponses.length === 0 && (
                                <p className="py-3 text-center text-[11px] text-slate-400">
                                  No macros yet. Click &ldquo;+ New Macro&rdquo; to create one.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {!replyText.trim() && (
                        <span className="pointer-events-none absolute left-2.5 top-2.5 text-sm text-slate-400 dark:text-slate-500">
                          {isInternalNote
                            ? "Add a private note for your team..."
                            : `Reply to ${active.contact.name || active.contact.email || "customer"}... (type / for macros)`}
                        </span>
                      )}
                      <div
                        ref={replyEditorRef}
                        contentEditable
                        role="textbox"
                        aria-multiline="true"
                        onInput={syncEditorState}
                        onKeyUp={updateActiveFormats}
                        onMouseUp={updateActiveFormats}
                        onKeyDown={(e) => {
                          if (e.key === "Escape" && slashMenuOpen) {
                            e.preventDefault();
                            setSlashMenuOpen(false);
                            return;
                          }
                          if (
                            active.channel === "web_chat" &&
                            e.key === "Enter" &&
                            !e.shiftKey &&
                            !e.nativeEvent.isComposing
                          ) {
                            e.preventDefault();
                            e.currentTarget.closest("form")?.requestSubmit();
                          }
                        }}
                        className={`w-full overflow-y-auto p-2.5 text-sm outline-none transition-[min-height] duration-150 dark:text-slate-100 [&_*]:!bg-transparent [&_*]:!text-inherit [&_a]:!text-blue-600 [&_a]:underline dark:[&_a]:!text-blue-400 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 ${
                          composerExpanded
                            ? "min-h-[260px] max-h-[55vh]"
                            : "min-h-[72px] max-h-48"
                        }`}
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    title="Send"
                    aria-label="Send"
                    disabled={sending || (!replyText.trim() && replyAttachments.length === 0)}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 self-end rounded-lg bg-blue-600 p-2.5 sm:px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Send className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </div>

                {!isInternalNote &&
                  active.channel === "email" &&
                  currentUser?.signature && (
                    <div className="mt-1.5">
                      <button
                        type="button"
                        onClick={() => setSigPreviewOpen((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                      >
                        <ChevronDown
                          className={`h-3 w-3 transition-transform ${
                            sigPreviewOpen ? "rotate-180" : ""
                          }`}
                        />
                        <span className="truncate max-w-md">
                          Signature: {signatureToPlainText(currentUser.signature).split("\n")[0]}
                        </span>
                      </button>
                      {sigPreviewOpen && (
                        <div
                          className="mt-1 rounded border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300 [&_a]:text-blue-600 [&_a]:underline dark:[&_a]:text-blue-400 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:mb-1 [&_ul]:list-disc [&_ul]:pl-4"
                          dangerouslySetInnerHTML={{
                            __html: formatSignatureForEmail(
                              currentUser.signature,
                              ""
                            ).html,
                          }}
                        />
                      )}
                    </div>
                  )}
              </form>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              Select a conversation to view messages.
            </div>
          )}
        </main>

        {/* Right Sidebar: Customer Context & Ticket Properties */}
        {active && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              title="Drag to resize customer details column"
              onPointerDown={() => setDraggingPane("right")}
              className={`hidden w-1 shrink-0 cursor-col-resize transition-colors lg:block ${
                draggingPane === "right"
                  ? "bg-blue-500"
                  : "bg-transparent hover:bg-blue-400/60"
              }`}
            />
            {mobileDetailsOpen && (
              <div
                onClick={handleCloseMobileDetails}
                className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs lg:hidden"
              />
            )}
            <aside
              className={`${
                mobileDetailsOpen
                  ? "fixed inset-y-0 right-0 z-50 flex w-80 max-w-[85vw] shadow-2xl"
                  : "hidden"
              } shrink-0 flex-col overflow-y-auto border-l border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:static lg:z-auto lg:flex lg:w-[var(--right-pane-width)] lg:shadow-none`}
            >
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800 lg:hidden">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Customer Details
                </span>
                <button
                  type="button"
                  onClick={handleCloseMobileDetails}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label="Close customer details"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="relative border-b border-slate-100 pb-4 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <User className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {editingContactName ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          value={contactNameDraft}
                          onChange={(e) => setContactNameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleSaveContactName();
                            } else if (e.key === "Escape") {
                              setEditingContactName(false);
                            }
                          }}
                          placeholder="Customer name"
                          className="min-w-0 flex-1 rounded border border-blue-400 bg-white px-2 py-0.5 text-xs font-medium text-slate-900 outline-none dark:border-blue-500 dark:bg-slate-800 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={handleSaveContactName}
                          disabled={savingContactName}
                          title="Save name"
                          className="rounded p-1 text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingContactName(false)}
                          title="Cancel"
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {active.contact.name || active.contact.email || "Anonymous Visitor"}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setContactNameDraft(active.contact.name ?? "");
                            setEditingContactName(true);
                          }}
                          title="Edit customer name"
                          aria-label="Edit customer name"
                          className="rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCountryMenuOpen((o) => !o);
                            setCountrySearch("");
                          }}
                          title={
                            COUNTRIES.find(
                              (c) => c.code === active.contact.countryCode
                            )?.name || "Set customer country"
                          }
                          aria-label="Set customer country"
                          className="inline-flex items-center justify-center rounded p-0.5 transition hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {active.contact.countryCode &&
                          /^[A-Za-z]{2}$/.test(active.contact.countryCode) ? (
                            <CountryFlag code={active.contact.countryCode} />
                          ) : (
                            <span
                              className="inline-flex h-3 w-4 items-center justify-center rounded-[2px] border border-dashed border-slate-300 bg-slate-100 text-[8px] font-bold leading-none text-slate-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-400"
                              title="Country unknown — click to set"
                            >
                              ??
                            </span>
                          )}
                        </button>
                      <button
                        type="button"
                        onClick={() => toggleContactFlag("isStarred")}
                        title={active.contact.isStarred ? "Remove star" : "Star customer (Premium / Bespoke)"}
                        aria-label={active.contact.isStarred ? "Remove star" : "Star customer"}
                        className="rounded p-0.5 transition hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Star
                          className={`h-4 w-4 shrink-0 ${
                            active.contact.isStarred
                              ? "fill-amber-400 text-amber-500"
                              : "text-slate-300 hover:text-amber-400 dark:text-slate-600 dark:hover:text-amber-400"
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleContactFlag("hasWarning")}
                        title={active.contact.hasWarning ? "Remove warning" : "Flag with warning"}
                        aria-label={active.contact.hasWarning ? "Remove warning" : "Flag with warning"}
                        className="rounded p-0.5 transition hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <AlertTriangle
                          className={`h-4 w-4 shrink-0 ${
                            active.contact.hasWarning
                              ? "text-red-500"
                              : "text-slate-300 hover:text-red-400 dark:text-slate-600 dark:hover:text-red-400"
                          }`}
                        />
                      </button>
                    </div>
                    )}
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {active.contact.email || "No email captured"}
                    </p>
                  </div>
                </div>

                {countryMenuOpen && (
                  <div className="absolute left-0 right-0 top-12 z-30 rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                    <input
                      type="text"
                      autoFocus
                      value={countrySearch}
                      onChange={(e) => setCountrySearch(e.target.value)}
                      placeholder="Search country..."
                      className="mb-1.5 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <div className="max-h-44 overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => {
                          handleCountryChange("");
                          setCountryMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[11px] text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700"
                      >
                        Unknown / Clear
                      </button>
                      {COUNTRIES.filter((c) => {
                        const q = countrySearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          c.name.toLowerCase().includes(q) ||
                          c.code.toLowerCase().includes(q)
                        );
                      }).map((c) => (
                        <button
                          key={c.code}
                          type="button"
                          onClick={() => {
                            handleCountryChange(c.code);
                            setCountryMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[11px] hover:bg-slate-100 dark:hover:bg-slate-700 ${
                            active.contact.countryCode === c.code
                              ? "bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                              : "text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <CountryFlag code={c.code} />
                            <span className="truncate">{c.name}</span>
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {c.code}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 space-y-4 text-xs">
                <div>
                  <p className="font-semibold uppercase tracking-wider text-slate-400">
                    Ticket Details
                  </p>
                  <dl className="mt-2 space-y-2">
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                      <dd className="font-medium capitalize text-slate-800 dark:text-slate-200">
                        {active.status}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-slate-400">Priority</dt>
                      <dd className="font-medium capitalize text-slate-800 dark:text-slate-200">
                        {active.priority}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500 dark:text-slate-400">Indicator</dt>
                      <dd className="flex items-center gap-1.5">
                        {(["green", "amber", "red"] as const).map((color) => {
                          const isSelected = active.ragStatus === color;
                          const dotClass =
                            color === "green"
                              ? "bg-emerald-500"
                              : color === "amber"
                                ? "bg-amber-400"
                                : "bg-red-500";
                          return (
                            <button
                              key={color}
                              type="button"
                              onClick={() => handleRagStatusChange(color)}
                              title={`${color.charAt(0).toUpperCase() + color.slice(1)}${isSelected ? " (click to clear)" : ""}`}
                              aria-label={`Set indicator ${color}`}
                              className={`h-3.5 w-3.5 rounded-full transition ${dotClass} ${
                                isSelected
                                  ? "scale-110 ring-2 ring-slate-400 ring-offset-1 dark:ring-slate-300 dark:ring-offset-slate-900"
                                  : "opacity-35 hover:opacity-85"
                              }`}
                            />
                          );
                        })}
                        {active.ragStatus && (
                          <button
                            type="button"
                            onClick={() => handleRagStatusChange(null)}
                            title="Clear indicator"
                            className="ml-0.5 text-[10px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                          >
                            Clear
                          </button>
                        )}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">Assigned To</dt>
                      <dd>
                        <select
                          value={active.assignedAgent?.id ?? ""}
                          onChange={(e) =>
                            handleAssignAgent(e.target.value || null)
                          }
                          className="max-w-[140px] rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <option value="">Unassigned</option>
                          {agents.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </dd>
                    </div>
                  </dl>
                </div>

                <div>
                  <p className="flex items-center gap-1 font-semibold uppercase tracking-wider text-slate-400">
                    <Tag className="h-3 w-3" />
                    Tags
                  </p>
                  {active.tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {active.tags.map((t) => (
                        <span
                          key={t.id}
                          className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {t.name}
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(t.id)}
                            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-100"
                            aria-label={`Remove ${t.name}`}
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Filterable Tag Suggestions Combobox */}
                  <div className="relative mt-2">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleAddTag(tagInput);
                      }}
                      className="flex gap-1.5"
                    >
                      <input
                        type="text"
                        value={tagInput}
                        onFocus={() => setTagDropdownOpen(true)}
                        onBlur={() => setTimeout(() => setTagDropdownOpen(false), 150)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setTagDropdownOpen(false);
                        }}
                        onChange={(e) => {
                          setTagInput(e.target.value);
                          setTagDropdownOpen(true);
                        }}
                        placeholder="Add or search tags..."
                        className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={!tagInput.trim()}
                        className="inline-flex items-center rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </form>

                    {tagDropdownOpen && (() => {
                      const q = tagInput.trim().toLowerCase();
                      const appliedNames = new Set(
                        active.tags.map((t) => t.name.toLowerCase())
                      );
                      const scopedTags = availableTags.filter(
                        (t) => !t.websiteId || t.websiteId === active.website.id
                      );
                      const matching = scopedTags.filter(
                        (t) =>
                          !appliedNames.has(t.name.toLowerCase()) &&
                          (q === "" || t.name.toLowerCase().includes(q))
                      );
                      const exactExists =
                        q !== "" &&
                        scopedTags.some((t) => t.name.toLowerCase() === q);

                      if (matching.length === 0 && (q === "" || exactExists)) {
                        return null;
                      }

                      return (
                        <div className="absolute left-0 right-0 z-20 mt-1 max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800">
                          {matching.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleAddTag(t.name);
                              }}
                              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[11px] text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <span>{t.name}</span>
                              <span className="text-[10px] text-slate-400">Add</span>
                            </button>
                          ))}
                          {q !== "" && !exactExists && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleAddTag(tagInput);
                              }}
                              className="flex w-full items-center gap-1.5 border-t border-slate-100 px-2.5 py-1.5 text-left text-[11px] font-medium text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-slate-700"
                            >
                              <Plus className="h-3 w-3" />
                              Create &ldquo;{tagInput.trim()}&rdquo;
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Order History (BigQuery) */}
                {active.contact.email && active.website.orderConfig?.enabled && (
                  <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                    {(() => {
                      const summary = active.contact.customAttributes
                        ?.orderSummary as CustomerOrderSummary | undefined;
                      const customerAdminUrl = summary?.found
                        ? buildAdminUrl(
                            active.website.orderConfig?.customerAdminUrlTemplate,
                            { userId: summary.bqUserId }
                          )
                        : null;
                      return (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <p className="flex items-center gap-1 font-semibold uppercase tracking-wider text-slate-400">
                              <ShoppingBag className="h-3 w-3" />
                              Order History
                            </p>
                            <div className="flex items-center gap-1">
                              {customerAdminUrl && (
                                <a
                                  href={customerAdminUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Open customer in Admin"
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
                                >
                                  Admin
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                disabled={orderSummaryLoading}
                                onClick={() =>
                                  fetchOrderSummary(
                                    active.contact.id,
                                    active.website.id,
                                    true
                                  )
                                }
                                title="Refresh from BigQuery"
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${
                                    orderSummaryLoading ? "animate-spin" : ""
                                  }`}
                                />
                                Refresh
                              </button>
                            </div>
                          </div>

                          {orderSummaryLoading && !summary ? (
                            <p className="mt-2 text-[11px] text-slate-400">
                              Checking BigQuery...
                            </p>
                          ) : !summary && orderSummaryConfigured === false ? (
                            <p className="mt-2 text-[11px] text-slate-400">
                              Add <code className="rounded bg-slate-100 px-1 py-0.5 text-[10px] dark:bg-slate-800">BIGQUERY_CREDENTIALS_JSON</code> to view BigQuery order data.
                            </p>
                          ) : summary && !summary.found ? (
                            <p className="mt-2 text-[11px] text-slate-400">
                              No matching customer in BigQuery ({summary.dataset}).
                            </p>
                          ) : summary?.found ? (
                            <div className="mt-2 space-y-2.5">
                              <div className="grid grid-cols-2 gap-2">
                                <div className="rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/60">
                                  <p className="text-[10px] text-slate-400">
                                    Total Spend
                                  </p>
                                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                    £{summary.totalSpend.toFixed(2)}
                                  </p>
                                </div>
                                <div className="rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/60">
                                  <p className="text-[10px] text-slate-400">
                                    Orders
                                  </p>
                                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                    {summary.orderCount}
                                  </p>
                                </div>
                                <div className="rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/60">
                                  <p className="text-[10px] text-slate-400">
                                    First Order
                                  </p>
                                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                    {summary.firstOrderYear ?? "—"}
                                  </p>
                                </div>
                                <div className="rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/60">
                                  <p className="text-[10px] text-slate-400">
                                    Loyalty Bonus
                                  </p>
                                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                    {summary.eligibleForLoyaltyBonus ? (
                                      <span className="text-emerald-600 dark:text-emerald-400">
                                        Eligible
                                      </span>
                                    ) : (
                                      "No"
                                    )}
                                  </p>
                                </div>
                              </div>

                              {summary.company && (
                                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                  <span className="text-slate-400">Company: </span>
                                  {summary.company}
                                </p>
                              )}

                              {summary.recentEcards.length > 0 && (
                                <div>
                                  <p className="mb-1 text-[10px] font-medium text-slate-400">
                                    Recent eCards
                                  </p>
                                  <div className="space-y-1">
                                    {summary.recentEcards.map((ec) => {
                                      const ecardAdminUrl = buildAdminUrl(
                                        active.website.orderConfig
                                          ?.ecardAdminUrlTemplate,
                                        {
                                          userId: summary.bqUserId,
                                          ecardId: ec.ecardId,
                                        }
                                      );
                                      return (
                                        <div
                                          key={ec.ecardId}
                                          className="flex items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50/60 px-2 py-1 dark:border-slate-800 dark:bg-slate-800/40"
                                        >
                                          {ecardAdminUrl ? (
                                            <a
                                              href={ecardAdminUrl}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              title="Open eCard in Admin"
                                              className="min-w-0 flex-1 hover:underline"
                                            >
                                              <div className="flex items-center gap-1.5">
                                                <span className="inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                                                  #{ec.ecardId}
                                                  <ExternalLink className="h-2.5 w-2.5" />
                                                </span>
                                                {ec.purchased === 1 && (
                                                  <span className="rounded bg-emerald-100 px-1 py-0.2 text-[9px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                                    Paid
                                                  </span>
                                                )}
                                              </div>
                                              {ec.name && (
                                                <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                                                  {ec.name}
                                                </p>
                                              )}
                                            </a>
                                          ) : (
                                            <div className="min-w-0 flex-1">
                                              <div className="flex items-center gap-1.5">
                                                <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                                                  #{ec.ecardId}
                                                </span>
                                                {ec.purchased === 1 && (
                                                  <span className="rounded bg-emerald-100 px-1 py-0.2 text-[9px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                                    Paid
                                                  </span>
                                                )}
                                              </div>
                                              {ec.name && (
                                                <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                                                  {ec.name}
                                                </p>
                                              )}
                                            </div>
                                          )}
                                          <div className="flex shrink-0 items-center gap-1.5 text-[10px] text-slate-400">
                                            {ec.liveDate && (
                                              <span>
                                                {(() => {
                                                  const m = ec.liveDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
                                                  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
                                                  const d = new Date(ec.liveDate);
                                                  return Number.isNaN(d.getTime())
                                                    ? ec.liveDate.slice(0, 10)
                                                    : d.toLocaleDateString("en-GB");
                                                })()}
                                              </span>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() => {
                                                void navigator.clipboard?.writeText(
                                                  String(ec.ecardId)
                                                );
                                                setCopiedEcardId(ec.ecardId);
                                                setTimeout(
                                                  () => setCopiedEcardId(null),
                                                  1500
                                                );
                                              }}
                                              title="Copy eCard ID"
                                              className="rounded p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700"
                                            >
                                              {copiedEcardId === ec.ecardId ? (
                                                <Check className="h-3 w-3 text-emerald-500" />
                                              ) : (
                                                <Copy className="h-3 w-3" />
                                              )}
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                )}

                {/* Customer Notes */}
                <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold uppercase tracking-wider text-slate-400">
                      Customer Notes
                    </p>
                    {notesSaved && (
                      <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        Saved
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={4}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    onBlur={handleSaveNotes}
                    placeholder="Add persistent notes about this customer..."
                    className="mt-2 w-full resize-y rounded-lg border border-slate-200 bg-slate-50/70 p-2 text-xs text-slate-800 outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
                  />
                  <button
                    type="button"
                    disabled={savingNotes || (active.contact.notes ?? "") === notesDraft}
                    onClick={handleSaveNotes}
                    className="mt-1.5 w-full rounded-md border border-slate-200 bg-white py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {savingNotes ? "Saving..." : "Save Notes"}
                  </button>
                </div>

                {/* Previous Tickets */}
                {(() => {
                  const pastTickets = conversations.filter(
                    (c) => c.contact.id === active.contact.id && c.id !== active.id
                  );
                  if (pastTickets.length === 0) return null;
                  return (
                    <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                      <p className="flex items-center gap-1 font-semibold uppercase tracking-wider text-slate-400">
                        <History className="h-3 w-3" />
                        Previous Tickets ({pastTickets.length})
                      </p>
                      <div className="mt-2 space-y-1.5">
                        {pastTickets.slice(0, 6).map((pt) => (
                          <button
                            key={pt.id}
                            type="button"
                            onClick={() => {
                              setSelectedId(pt.id);
                              setMobileView("thread");
                              setMobileDetailsOpen(false);
                              markConversationViewed(pt.id, pt.lastMessageAt);
                            }}
                            className="flex w-full flex-col rounded-lg border border-slate-200 bg-slate-50/60 p-2 text-left transition hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-blue-700 dark:hover:bg-slate-800"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                                #{pt.ticketNumber} &middot; {pt.subject || "Live Chat"}
                              </span>
                              <span className="shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[9px] font-medium capitalize text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                {pt.status}
                              </span>
                            </div>
                            <span
                              suppressHydrationWarning
                              className="mt-0.5 text-[10px] text-slate-400"
                            >
                              {formatListTimestamp(pt.lastMessageAt)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </aside>
          </>
        )}
      </div>

      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Compose New Email
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleComposeEmail} autoComplete="off" className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  From Website
                </label>
                <select
                  value={composeWebsiteId}
                  onChange={(e) => setComposeWebsiteId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {websites.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.supportEmail})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="relative">
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    To Email
                  </label>
                  <input
                    type="text"
                    inputMode="email"
                    name="recipient_search"
                    required
                    autoComplete="new-password"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    value={composeTo}
                    onFocus={() => {
                      if (composeSuggestions.length > 0) {
                        setComposeSuggestOpen(true);
                      }
                    }}
                    onBlur={() => {
                      setTimeout(() => setComposeSuggestOpen(false), 150);
                    }}
                    onChange={(e) => {
                      setComposeTo(e.target.value);
                      setComposeSuggestOpen(true);
                    }}
                    placeholder="customer@example.com"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  {composeSuggestOpen && composeSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                      {composeSuggestions.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            if (c.email) setComposeTo(c.email);
                            if (c.name) setComposeName(c.name);
                            setComposeSuggestOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-700"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {c.email || c.name}
                            </p>
                            {c.name && c.email && (
                              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {c.name}
                              </p>
                            )}
                          </div>
                          {c.countryCode && (
                            <CountryFlag code={c.countryCode} />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Customer Name (optional)
                  </label>
                  <input
                    type="text"
                    name="recipient_name_search"
                    autoComplete="new-password"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    value={composeName}
                    onChange={(e) => setComposeName(e.target.value)}
                    placeholder="Jane Doe"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    CC (optional)
                  </label>
                  <input
                    type="text"
                    value={composeCc}
                    onChange={(e) => setComposeCc(e.target.value)}
                    placeholder="colleague@example.com, other@example.com"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Subject
                  </label>
                  <input
                    type="text"
                    required
                    value={composeSubject}
                    onChange={(e) => setComposeSubject(e.target.value)}
                    placeholder="Regarding your order..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Message
                </label>
                <input
                  ref={composeFileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip"
                  className="hidden"
                  onChange={(e) => {
                    void handleComposeFilesSelected(e.target.files);
                    e.target.value = "";
                  }}
                />
                <div className="flex flex-col rounded-lg border border-slate-200 bg-white focus-within:border-blue-500 dark:border-slate-700 dark:bg-slate-800">
                  {/* Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-100 bg-slate-50/80 px-2 py-1 rounded-t-lg dark:border-slate-700/80 dark:bg-slate-900/50">
                    <div className="flex flex-wrap items-center gap-0.5">
                      <button
                        type="button"
                        title="Bold (Ctrl+B)"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyComposeFormat("bold");
                          updateComposeActiveFormats();
                        }}
                        className={`rounded p-1 transition ${
                          composeActiveFormats.bold
                            ? "bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300"
                            : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                        }`}
                      >
                        <Bold className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Italic (Ctrl+I)"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyComposeFormat("italic");
                          updateComposeActiveFormats();
                        }}
                        className={`rounded p-1 transition ${
                          composeActiveFormats.italic
                            ? "bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300"
                            : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                        }`}
                      >
                        <Italic className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Underline (Ctrl+U)"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyComposeFormat("underline");
                          updateComposeActiveFormats();
                        }}
                        className={`rounded p-1 transition ${
                          composeActiveFormats.underline
                            ? "bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300"
                            : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                        }`}
                      >
                        <Underline className="h-3.5 w-3.5" />
                      </button>
                      <span className="mx-1 h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
                      <button
                        type="button"
                        title="Bulleted list"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyComposeFormat("insertUnorderedList");
                        }}
                        className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                      >
                        <List className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Numbered list"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyComposeFormat("insertOrderedList");
                        }}
                        className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                      >
                        <ListOrdered className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Insert link"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyComposeFormat("createLink");
                        }}
                        className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                      </button>
                      <span className="mx-1 h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
                      <button
                        type="button"
                        title="Attach file or image (max 5 MB)"
                        onClick={() => composeFileInputRef.current?.click()}
                        className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Canned responses (type /)"
                        onClick={() => {
                          setComposeSlashMenuOpen((o) => !o);
                          setComposeSlashQuery("");
                        }}
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium transition ${
                          composeSlashMenuOpen
                            ? "bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300"
                            : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                        }`}
                      >
                        <Zap className="h-3 w-3" />
                        <span className="hidden sm:inline">Macros</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setComposeExpanded((prev) => !prev)}
                      title={composeExpanded ? "Contract message box" : "Expand message box"}
                      aria-label={composeExpanded ? "Contract message box" : "Expand message box"}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-slate-500 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                      {composeExpanded ? (
                        <Minimize2 className="h-3.5 w-3.5" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {composeAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 border-b border-slate-100 px-2.5 py-2 dark:border-slate-700/70">
                      {composeAttachments.map((att) => (
                        <div
                          key={att.id}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {att.contentType.startsWith("image/") ? (
                            <img
                              src={att.url}
                              alt={att.filename}
                              className="h-5 w-5 rounded object-cover"
                            />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-slate-400" />
                          )}
                          <span className="max-w-[140px] truncate">{att.filename}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setComposeAttachments((prev) =>
                                prev.filter((item) => item.id !== att.id)
                              )
                            }
                            className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-100"
                            aria-label={`Remove ${att.filename}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {composeAttachError && (
                    <div className="border-b border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                      {composeAttachError}
                    </div>
                  )}

                  <div className="relative">
                    {composeSlashMenuOpen && (
                      <div className="absolute left-2 top-1 z-50 w-80 max-w-full rounded-lg border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                        <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 dark:border-slate-700">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Canned Responses
                          </span>
                          <button
                            type="button"
                            onClick={() => setComposeSlashMenuOpen(false)}
                            className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="max-h-48 space-y-1 overflow-y-auto">
                          {cannedResponses
                            .filter(
                              (m) =>
                                !composeSlashQuery ||
                                m.shortcut.toLowerCase().includes(composeSlashQuery) ||
                                m.title.toLowerCase().includes(composeSlashQuery)
                            )
                            .map((macro) => (
                              <button
                                key={macro.id}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  insertComposeMacro(macro);
                                }}
                                className="flex w-full flex-col rounded-md px-2 py-1.5 text-left transition hover:bg-blue-50 dark:hover:bg-slate-700/70"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                    {macro.title}
                                  </span>
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                                    /{macro.shortcut}
                                  </span>
                                </div>
                                <span className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                                  {macro.content}
                                </span>
                              </button>
                            ))}
                          {cannedResponses.length === 0 && (
                            <p className="py-3 text-center text-[11px] text-slate-400">
                              No macros configured yet.
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {!composeBody.trim() && (
                      <span className="pointer-events-none absolute left-3 top-2.5 text-xs text-slate-400 dark:text-slate-500">
                        Write your email message... (type / for macros)
                      </span>
                    )}
                    <div
                      ref={composeEditorRef}
                      contentEditable
                      role="textbox"
                      aria-multiline="true"
                      onInput={syncComposeEditorState}
                      onKeyUp={updateComposeActiveFormats}
                      onMouseUp={updateComposeActiveFormats}
                      onKeyDown={(e) => {
                        if (e.key === "Escape" && composeSlashMenuOpen) {
                          e.preventDefault();
                          setComposeSlashMenuOpen(false);
                        }
                      }}
                      className={`w-full overflow-y-auto p-3 text-sm text-slate-800 outline-none transition-[min-height] duration-150 dark:text-slate-100 [&_*]:!bg-transparent [&_*]:!text-inherit [&_a]:!text-blue-600 [&_a]:underline dark:[&_a]:!text-blue-400 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 ${
                        composeExpanded
                          ? "min-h-[340px] max-h-[60vh]"
                          : "min-h-[220px] max-h-[45vh]"
                      }`}
                    />
                  </div>
                </div>
                {currentUser?.signature && (
                  <p className="mt-1.5 truncate text-[11px] text-slate-400 dark:text-slate-500">
                    Signature appended: {signatureToPlainText(currentUser.signature).split("\n")[0]}
                  </p>
                )}
              </div>

              {composeError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {composeError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    composing ||
                    (!composeBody.trim() && composeAttachments.length === 0)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {composing ? "Sending..." : "Send Email"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {bulkConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                  bulkConfirmModal.action === "delete"
                    ? "bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"
                    : "bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400"
                }`}
              >
                {bulkConfirmModal.action === "delete" ? (
                  <Trash2 className="h-4 w-4" />
                ) : (
                  <Ban className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {bulkConfirmModal.action === "delete"
                    ? `Delete ${bulkConfirmModal.count} conversation${bulkConfirmModal.count === 1 ? "" : "s"}?`
                    : `Mark ${bulkConfirmModal.count} conversation${bulkConfirmModal.count === 1 ? "" : "s"} as spam?`}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {bulkConfirmModal.action === "delete"
                    ? "This will permanently delete the selected conversations and all of their messages. This action cannot be undone."
                    : "This will close the selected conversations and block future emails from these senders."}
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkProcessing}
                onClick={() => setBulkConfirmModal(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkProcessing}
                onClick={handleBulkActionConfirm}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                  bulkConfirmModal.action === "delete"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-amber-600 hover:bg-amber-700"
                }`}
              >
                {bulkProcessing
                  ? "Processing..."
                  : bulkConfirmModal.action === "delete"
                  ? `Delete (${bulkConfirmModal.count})`
                  : `Mark as Spam (${bulkConfirmModal.count})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90vh] max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-4 py-2.5 text-xs text-slate-200">
              <span className="truncate font-medium">{lightboxImage.filename}</span>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxImage.url}
                  download={lightboxImage.filename}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-center overflow-auto bg-black/40 p-4">
              <img
                src={lightboxImage.url}
                alt={lightboxImage.filename}
                className="max-h-[78vh] max-w-full rounded object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Cmd+K Command Palette */}
      {commandPaletteOpen && (
        <div
          onClick={() => setCommandPaletteOpen(false)}
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-20 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5 dark:border-slate-800">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setCommandPaletteOpen(false);
                }}
                placeholder="Jump to ticket #, customer, subject, or action..."
                className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
              />
              <kbd className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                ESC
              </kbd>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 text-xs">
              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Quick Actions
              </p>
              <div className="mb-2 space-y-0.5">
                {websites.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCommandPaletteOpen(false);
                      if (!composeWebsiteId && websites[0]) {
                        setComposeWebsiteId(websites[0].id);
                      }
                      setComposeOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Mail className="h-3.5 w-3.5 text-blue-600" />
                    <span>Compose New Email</span>
                  </button>
                )}
                <Link
                  href="/analytics"
                  onClick={() => setCommandPaletteOpen(false)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <BarChart3 className="h-3.5 w-3.5 text-indigo-500" />
                  <span>Open Analytics Dashboard</span>
                </Link>
                <Link
                  href="/websites"
                  onClick={() => setCommandPaletteOpen(false)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Settings className="h-3.5 w-3.5 text-slate-500" />
                  <span>Open Settings</span>
                </Link>
              </div>

              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Tickets
              </p>
              <div className="space-y-0.5">
                {conversations
                  .filter((c) => {
                    const q = commandQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      `#${c.ticketNumber}`.includes(q) ||
                      `${c.ticketNumber}`.includes(q) ||
                      (c.contact.name ?? "").toLowerCase().includes(q) ||
                      (c.contact.email ?? "").toLowerCase().includes(q) ||
                      (c.subject ?? "").toLowerCase().includes(q)
                    );
                  })
                  .slice(0, 8)
                  .map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(c.id);
                        setMobileView("thread");
                        markConversationViewed(c.id, c.lastMessageAt);
                        setCommandPaletteOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                          #{c.ticketNumber} &middot;{" "}
                          {c.contact.name || c.contact.email || "Visitor"}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {c.subject || "Live Chat"} &middot; {c.website.name}
                        </p>
                      </div>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {c.status}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-400 dark:border-slate-800 dark:bg-slate-950/60">
              <span>Shortcuts: J/K next/prev ticket &middot; R reply &middot; E close</span>
              <span>⌘K to toggle</span>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs shadow-lg backdrop-blur ${
                t.type === "error"
                  ? "border-rose-200 bg-rose-50/95 text-rose-900 dark:border-rose-800 dark:bg-rose-950/95 dark:text-rose-100"
                  : "border-slate-200 bg-white/95 text-slate-800 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-100"
              }`}
            >
              <p className="min-w-0 font-medium">{t.message}</p>
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((item) => item.id !== t.id))
                }
                className="rounded p-0.5 opacity-60 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {/* Sign Out Confirmation Modal */}
      {signOutModalOpen && (
        <div
          onClick={() => !signingOut && setSignOutModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <LogOut className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Sign out of Emfin Loop?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  You will need to sign back in to access your inbox.
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={signingOut}
                onClick={() => setSignOutModalOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={signingOut}
                onClick={async () => {
                  setSigningOut(true);
                  await fetch("/api/auth/logout", { method: "POST" });
                  router.push("/login");
                  router.refresh();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                <LogOut className="h-3.5 w-3.5" />
                {signingOut ? "Signing out..." : "Sign Out"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
