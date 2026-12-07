import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  Send,
  ArrowLeft,
  MessageSquare,
  AlertCircle,
  Search,
  Paperclip,
  Users,
  UserPlus,
  LogOut as LeaveIcon,
  Ban,
  Flag,
  X,
  CheckCheck,
  Check,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiFetch, formatTimeShort } from '../lib/api.ts';
import type {
  ChatMessage,
  ConversationParticipantInfo,
  ConversationSummary,
  PublicUser,
} from '../../shared/types.ts';

interface MessagesViewProps {
  currentUser: PublicUser;
  socket: Socket | null;
  initialConversationId?: string | null;
  onUnreadCountChange?: () => void;
  onOpenItem?: (itemId: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function MessagesView({
  currentUser,
  socket,
  initialConversationId,
  onUnreadCountChange,
  onOpenItem,
}: MessagesViewProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [activeConvId, setActiveConvId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'ALL' | 'PRIVATE' | 'GROUP'>('ALL');

  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<string[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [sending, setSending] = useState(false);

  // Typing users per conversation: convId -> Map<userId, userName>
  const [typingMap, setTypingMap] = useState<Record<string, Record<string, string>>>({});
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Invite modal / Report abuse modal / Lightbox
  const [showInvitePanel, setShowInvitePanel] = useState(false);
  const [eligibleUsers, setEligibleUsers] = useState<ConversationParticipantInfo[]>([]);
  const [selectedInviteIds, setSelectedInviteIds] = useState<string[]>([]);
  const [showReportPanel, setShowReportPanel] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or Spam');
  const [reportDetails, setReportDetails] = useState('');
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = async () => {
    setLoadingConvs(true);
    setError('');
    try {
      const res = await apiFetch<{
        conversations: ConversationSummary[];
        onlineUserIds?: string[];
      }>('/api/conversations');
      const list = Array.isArray(res.conversations) ? res.conversations : [];
      setConversations(list);
      if (Array.isArray(res.onlineUserIds)) {
        setOnlineIds(new Set(res.onlineUserIds));
      }
      if (!activeConvId && !initialConversationId && list.length > 0) {
        setActiveConvId(list[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load conversations.');
    } finally {
      setLoadingConvs(false);
    }
  };

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    if (initialConversationId) {
      setActiveConvId(initialConversationId);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }

    let cancelled = false;
    setShowInvitePanel(false);
    setShowReportPanel(false);

    const loadMessages = async () => {
      setLoadingMsgs(true);
      try {
        const res = await apiFetch<{ messages: ChatMessage[] }>(
          `/api/conversations/${activeConvId}/messages`
        );
        if (!cancelled) {
          setMessages(Array.isArray(res.messages) ? res.messages : []);
          setConversations((prev) =>
            prev.map((c) => (c.id === activeConvId ? { ...c, unreadCount: 0 } : c))
          );
          onUnreadCountChange?.();
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Unable to load messages.');
      } finally {
        if (!cancelled) setLoadingMsgs(false);
      }
    };

    loadMessages();
    socket?.emit('conversation:join', activeConvId);

    return () => {
      cancelled = true;
      socket?.emit('conversation:leave', activeConvId);
    };
  }, [activeConvId, socket]);

  // Real-time Socket.IO listeners
  useEffect(() => {
    if (!socket) return;

    const handlePresenceSync = (payload: { onlineUserIds: string[] }) => {
      setOnlineIds(new Set(payload.onlineUserIds || []));
    };

    const handlePresenceUpdate = (payload: { userId: string; online: boolean }) => {
      setOnlineIds((prev) => {
        const next = new Set(prev);
        if (payload.online) next.add(payload.userId);
        else next.delete(payload.userId);
        return next;
      });
    };

    const handleNewMessage = (msg: ChatMessage) => {
      if (msg.conversationId === activeConvId) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
        if (msg.senderId !== currentUser.id) {
          socket.emit('message:read', activeConvId);
        }
      }
      setConversations((prev) =>
        prev
          .map((c) => {
            if (c.id !== msg.conversationId) return c;
            const isActive = c.id === activeConvId;
            return {
              ...c,
              lastMessage: {
                id: msg.id,
                content:
                  msg.content ||
                  (msg.attachmentUrls?.length
                    ? `[${msg.attachmentUrls.length} attachment]`
                    : ''),
                senderId: msg.senderId,
                senderName: msg.senderName,
                attachmentUrls: msg.attachmentUrls,
                createdAt: msg.createdAt,
              },
              lastMessageAt: msg.createdAt,
              unreadCount:
                !isActive && msg.senderId !== currentUser.id ? c.unreadCount + 1 : c.unreadCount,
            };
          })
          .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
      );
      onUnreadCountChange?.();
    };

    const handleReadAck = (payload: {
      conversationId: string;
      readerId: string;
      messageIds?: string[];
    }) => {
      if (payload.conversationId !== activeConvId) return;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.readBy.includes(payload.readerId)) return m;
          if (!payload.messageIds || payload.messageIds.includes(m.id)) {
            return { ...m, readBy: [...m.readBy, payload.readerId] };
          }
          return m;
        })
      );
    };

    const handleTypingUpdate = (payload: {
      conversationId: string;
      userId: string;
      userName: string;
      isTyping: boolean;
    }) => {
      if (payload.userId === currentUser.id) return;
      setTypingMap((prev) => {
        const current = { ...(prev[payload.conversationId] || {}) };
        if (payload.isTyping) {
          current[payload.userId] = payload.userName;
        } else {
          delete current[payload.userId];
        }
        return { ...prev, [payload.conversationId]: current };
      });
    };

    const handleConversationUpdated = () => {
      loadConversations();
    };

    socket.on('presence:sync', handlePresenceSync);
    socket.on('presence:update', handlePresenceUpdate);
    socket.on('message:new', handleNewMessage);
    socket.on('message:read_ack', handleReadAck);
    socket.on('typing:update', handleTypingUpdate);
    socket.on('conversation:updated', handleConversationUpdated);

    return () => {
      socket.off('presence:sync', handlePresenceSync);
      socket.off('presence:update', handlePresenceUpdate);
      socket.off('message:new', handleNewMessage);
      socket.off('message:read_ack', handleReadAck);
      socket.off('typing:update', handleTypingUpdate);
      socket.off('conversation:updated', handleConversationUpdated);
    };
  }, [socket, activeConvId, currentUser.id]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filterType !== 'ALL' && c.conversationType !== filterType) return false;
      if (!q) return true;
      return (
        c.itemTitle.toLowerCase().includes(q) ||
        c.itemReportId.toLowerCase().includes(q) ||
        c.otherParticipant.name.toLowerCase().includes(q) ||
        (c.title || '').toLowerCase().includes(q) ||
        (c.lastMessage?.content || '').toLowerCase().includes(q)
      );
    });
  }, [conversations, filterType, searchQuery]);

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const activeTypingUsers = activeConvId ? Object.values(typingMap[activeConvId] || {}) : [];

  const isBlocked = Boolean(
    activeConv && (activeConv.status === 'BLOCKED' || activeConv.blockedBy.length > 0)
  );
  const isModerated = Boolean(activeConv && activeConv.status === 'MODERATED');
  const blockedByMe = Boolean(activeConv && activeConv.blockedBy.includes(currentUser.id));
  const isChatFrozen = isBlocked || isModerated;

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!activeConvId || !socket || isChatFrozen) return;
    socket.emit('typing:start', activeConvId);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing:stop', activeConvId);
    }, 1800);
  };

  const handleAttachmentSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Only JPG, PNG, or WebP image attachments are supported.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Attachment must be 5MB or smaller.');
      return;
    }
    setUploadingAttachment(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await apiFetch<{ imageUrl: string }>('/api/upload', {
        method: 'POST',
        body: fd,
      });
      setPendingAttachments((prev) => [...prev, res.imageUrl].slice(0, 4));
    } catch (err: any) {
      setError(err?.message || 'Attachment upload failed.');
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeConvId || sending || isChatFrozen) return;
    const content = draft.trim();
    if (!content && pendingAttachments.length === 0) return;

    const attachmentsToSend = [...pendingAttachments];
    setDraft('');
    setPendingAttachments([]);
    setSending(true);
    setError('');
    socket?.emit('typing:stop', activeConvId);

    try {
      if (socket && socket.connected) {
        await new Promise<void>((resolve, reject) => {
          socket.emit(
            'message:send',
            { conversationId: activeConvId, content, attachmentUrls: attachmentsToSend },
            (ack: { ok: boolean; error?: string; message?: ChatMessage }) => {
              if (ack?.ok && ack.message) {
                setMessages((prev) => {
                  if (prev.some((m) => m.id === ack.message!.id)) return prev;
                  return [...prev, ack.message!];
                });
                resolve();
              } else {
                reject(new Error(ack?.error || 'Failed to send message.'));
              }
            }
          );
        });
      } else {
        const res = await apiFetch<{ message: ChatMessage }>(
          `/api/conversations/${activeConvId}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({ content, attachmentUrls: attachmentsToSend }),
          }
        );
        setMessages((prev) => {
          if (prev.some((m) => m.id === res.message.id)) return prev;
          return [...prev, res.message];
        });
      }
      await loadConversations();
    } catch (err: any) {
      setError(err?.message || 'Message could not be sent.');
      setDraft(content);
      setPendingAttachments(attachmentsToSend);
    } finally {
      setSending(false);
    }
  };

  const handleOpenInvite = async () => {
    if (!activeConv) return;
    setError('');
    try {
      const res = await apiFetch<{ eligibleUsers: ConversationParticipantInfo[] }>(
        `/api/conversations/${activeConv.id}/eligible-users`
      );
      setEligibleUsers(res.eligibleUsers || []);
      setSelectedInviteIds([]);
      setShowInvitePanel(true);
    } catch (err: any) {
      setError(err?.message || 'Unable to load invite candidates.');
    }
  };

  const handleInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeConv || selectedInviteIds.length === 0) return;
    setError('');
    try {
      await apiFetch(`/api/conversations/${activeConv.id}/invite`, {
        method: 'POST',
        body: JSON.stringify({ userIds: selectedInviteIds }),
      });
      setShowInvitePanel(false);
      setFeedback('Participants added to discussion.');
      await loadConversations();
    } catch (err: any) {
      setError(err?.message || 'Failed to invite participants.');
    }
  };

  const handleLeaveGroup = async () => {
    if (!activeConv) return;
    setError('');
    try {
      await apiFetch(`/api/conversations/${activeConv.id}/leave`, { method: 'POST' });
      setActiveConvId(null);
      setFeedback('You left the group discussion.');
      await loadConversations();
    } catch (err: any) {
      setError(err?.message || 'Failed to leave group.');
    }
  };

  const handleToggleBlock = async () => {
    if (!activeConv) return;
    setError('');
    try {
      const res = await apiFetch<{ blocked: boolean }>(`/api/conversations/${activeConv.id}/block`, {
        method: 'POST',
      });
      setFeedback(res.blocked ? 'Conversation blocked.' : 'Conversation unblocked.');
      await loadConversations();
    } catch (err: any) {
      setError(err?.message || 'Could not update block status.');
    }
  };

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeConv) return;
    setError('');
    try {
      await apiFetch(`/api/conversations/${activeConv.id}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason: reportReason, details: reportDetails }),
      });
      setShowReportPanel(false);
      setReportDetails('');
      setFeedback('Abuse report submitted to campus administrators.');
    } catch (err: any) {
      setError(err?.message || 'Failed to submit report.');
    }
  };

  return (
    <div className="rounded-xl border border-white/8 bg-[#121B2A] overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-11rem)] min-h-[520px]">
      {/* LEFT PANEL: Search, Filters & Conversation List */}
      <aside
        className={`md:col-span-4 border-r border-white/8 bg-[#101622] flex flex-col min-h-0 ${
          activeConvId ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-3.5 border-b border-white/8 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F5F7FA]">Conversations</h2>
            <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
              {filteredConversations.length}
            </span>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search user, item, report ID..."
              className="w-full rounded-lg border border-white/10 bg-[#080B12] pl-8 pr-3 py-1.5 text-xs text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#080B12] p-0.5 border border-white/8">
            {(['ALL', 'PRIVATE', 'GROUP'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  filterType === t
                    ? 'bg-[#121B2A] text-[#00D4FF]'
                    : 'text-[#94A3B8] hover:text-[#F5F7FA]'
                }`}
              >
                {t === 'ALL' ? 'All' : t === 'PRIVATE' ? 'Direct' : 'Groups'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/6">
          {loadingConvs ? (
            <div className="p-4 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-16 rounded-lg bg-[#121B2A] animate-pulse" />
              ))}
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#94A3B8] space-y-2">
              <MessageSquare className="h-6 w-6 mx-auto text-[#94A3B8]/60" />
              <p>No conversations match your view.</p>
              <p>Open any lost or found item and click Message Finder or Message Item Owner.</p>
            </div>
          ) : (
            filteredConversations.map((c) => {
              const selected = c.id === activeConvId;
              const isGroup = c.conversationType === 'GROUP';
              const isPeerOnline = isGroup
                ? c.participants.some((p) => p.id !== currentUser.id && onlineIds.has(p.id))
                : onlineIds.has(c.otherParticipant.id);

              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveConvId(c.id)}
                  className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                    selected ? 'bg-[#121B2A]' : 'hover:bg-white/4'
                  }`}
                >
                  {/* Profile Initials Avatar + Live Online Presence Dot */}
                  <div className="relative shrink-0 mt-0.5">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-lg border text-xs font-bold ${
                        isGroup
                          ? 'border-[#00D4FF]/30 bg-[#00D4FF]/10 text-[#00D4FF]'
                          : 'border-white/10 bg-[#080B12] text-[#F5F7FA]'
                      }`}
                    >
                      {isGroup ? <Users className="h-4 w-4" /> : getInitials(c.otherParticipant.name)}
                    </div>
                    <span
                      title={isPeerOnline ? 'Online' : 'Offline'}
                      className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#101622] ${
                        isPeerOnline ? 'bg-emerald-400' : 'bg-[#475569]'
                      }`}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F5F7FA] truncate">
                        {isGroup ? c.title || `Group: ${c.itemTitle}` : c.otherParticipant.name}
                      </span>
                      <span className="font-mono text-[10px] text-[#94A3B8] tabular-nums shrink-0">
                        {formatTimeShort(c.lastMessageAt)}
                      </span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#00D4FF] truncate">
                        {c.itemTitle} · {c.itemReportId}
                      </span>
                      {c.unreadCount > 0 && (
                        <span className="font-mono text-[10px] font-bold text-[#080B12] bg-[#00D4FF] rounded px-1.5 py-0.2 tabular-nums shrink-0">
                          {c.unreadCount}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-[#94A3B8]">
                      <span className="truncate">
                        {c.status !== 'ACTIVE'
                          ? `[${c.status}] `
                          : ''}
                        {c.lastMessage ? c.lastMessage.content : 'Conversation opened'}
                      </span>
                      {isGroup && (
                        <span className="font-mono text-[10px] text-[#94A3B8] shrink-0 tabular-nums">
                          {c.participantCount}p
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT PANEL: Active Conversation */}
      <section
        className={`md:col-span-8 flex flex-col bg-[#080B12] min-h-0 ${
          activeConvId ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-xs text-[#94A3B8]">
            <MessageSquare className="h-8 w-8 mb-3 text-[#94A3B8]/50" />
            <p className="text-sm font-medium text-[#F5F7FA]">Select a conversation</p>
            <p className="mt-1 max-w-sm">
              Communicate privately with finders and owners, or join an authorized item group
              discussion.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-white/8 bg-[#121B2A] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveConvId(null)}
                  className="md:hidden rounded-lg p-1.5 text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
                  aria-label="Back to conversations"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#F5F7FA] truncate">
                      {activeConv.conversationType === 'GROUP'
                        ? activeConv.title || `Discussion: ${activeConv.itemTitle}`
                        : activeConv.otherParticipant.name}
                    </span>
                    {activeConv.conversationType === 'PRIVATE' ? (
                      <span className="text-[11px] text-[#94A3B8] shrink-0">
                        ·{' '}
                        {onlineIds.has(activeConv.otherParticipant.id) ? 'Online' : 'Offline'}
                      </span>
                    ) : (
                      <span className="font-mono text-[11px] text-[#00D4FF] shrink-0 tabular-nums">
                        · {activeConv.participantCount} participants
                      </span>
                    )}
                  </div>

                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => onOpenItem?.(activeConv.itemId)}
                      className="text-[#00D4FF] hover:underline truncate cursor-pointer"
                    >
                      Item: {activeConv.itemTitle} ({activeConv.itemReportId})
                    </button>
                    {activeConv.conversationType === 'GROUP' && (
                      <span className="text-[11px] text-[#94A3B8] truncate">
                        · {activeConv.participants.map((p) => p.name).join(', ')}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Conversation Controls */}
              <div className="flex items-center gap-2 shrink-0">
                {activeConv.conversationType === 'GROUP' &&
                  (activeConv.createdBy === currentUser.id ||
                    activeConv.itemOwnerId === currentUser.id ||
                    currentUser.role === 'admin') && (
                    <button
                      type="button"
                      onClick={handleOpenInvite}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-[#080B12] px-2.5 py-1.5 text-[11px] font-medium text-[#F5F7FA] hover:border-[#00D4FF] cursor-pointer"
                    >
                      <UserPlus className="h-3.5 w-3.5 text-[#00D4FF]" />
                      <span>Invite</span>
                    </button>
                  )}

                {activeConv.conversationType === 'GROUP' && (
                  <button
                    type="button"
                    onClick={handleLeaveGroup}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-[#080B12] px-2.5 py-1.5 text-[11px] font-medium text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
                  >
                    <LeaveIcon className="h-3.5 w-3.5" />
                    <span>Leave</span>
                  </button>
                )}

                {activeConv.conversationType === 'PRIVATE' && (
                  <button
                    type="button"
                    onClick={handleToggleBlock}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
                      blockedByMe
                        ? 'border-[#FF3B5C] bg-[#FF3B5C]/15 text-[#FF3B5C]'
                        : 'border-white/12 bg-[#080B12] text-[#94A3B8] hover:text-[#F5F7FA]'
                    }`}
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>{blockedByMe ? 'Unblock' : 'Block'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowReportPanel((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-[#080B12] px-2.5 py-1.5 text-[11px] font-medium text-[#94A3B8] hover:text-[#FF3B5C] cursor-pointer"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>Report</span>
                </button>
              </div>
            </div>

            {error && (
              <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 px-3 py-2 text-xs text-[#F5F7FA]">
                <span className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 text-[#FF3B5C] shrink-0" />
                  <span>{error}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setError('')}
                  className="text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {feedback && (
              <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border border-[#00D4FF]/40 bg-[#00D4FF]/10 px-3 py-2 text-xs text-[#F5F7FA]">
                <span>{feedback}</span>
                <button
                  type="button"
                  onClick={() => setFeedback('')}
                  className="text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Invite Eligible Users Panel */}
            {showInvitePanel && (
              <form
                onSubmit={handleInviteSubmit}
                className="mx-4 mt-3 rounded-lg border border-[#00D4FF]/30 bg-[#121B2A] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F5F7FA]">
                    Invite Eligible Users to Item Discussion
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowInvitePanel(false)}
                    className="text-xs text-[#94A3B8] cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                {eligibleUsers.length === 0 ? (
                  <p className="text-xs text-[#94A3B8]">
                    No additional interested users or claimants are waiting to be invited for this
                    item yet.
                  </p>
                ) : (
                  <>
                    <div className="max-h-32 overflow-y-auto space-y-1">
                      {eligibleUsers.map((u) => {
                        const checked = selectedInviteIds.includes(u.id);
                        return (
                          <label
                            key={u.id}
                            className="flex items-center gap-2 text-xs text-[#F5F7FA] cursor-pointer py-1"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedInviteIds((prev) =>
                                  checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                                )
                              }
                            />
                            <span>{u.name}</span>
                            <span className="text-[#94A3B8]">· {u.department}</span>
                          </label>
                        );
                      })}
                    </div>
                    <button
                      type="submit"
                      disabled={selectedInviteIds.length === 0}
                      className="rounded-lg bg-[#00D4FF] px-3 py-1.5 text-xs font-semibold text-[#080B12] disabled:opacity-40 cursor-pointer"
                    >
                      Add Selected Participants
                    </button>
                  </>
                )}
              </form>
            )}

            {/* Report Abuse Panel */}
            {showReportPanel && (
              <form
                onSubmit={handleReportSubmit}
                className="mx-4 mt-3 rounded-lg border border-[#FF3B5C]/40 bg-[#121B2A] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F5F7FA]">
                    Report Abusive Conversation
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowReportPanel(false)}
                    className="text-xs text-[#94A3B8] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3 py-1.5 text-xs text-[#F5F7FA]"
                >
                  <option value="Harassment or Spam">Harassment or Spam</option>
                  <option value="Suspicious or Fraudulent Claim">
                    Suspicious or Fraudulent Claim
                  </option>
                  <option value="Inappropriate Content">Inappropriate Content</option>
                  <option value="Extortion or Unsafe Meetup Request">
                    Extortion or Unsafe Meetup Request
                  </option>
                </select>
                <textarea
                  rows={2}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Optional details for campus moderators..."
                  className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3 py-1.5 text-xs text-[#F5F7FA]"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#FF3B5C] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Submit Abuse Report
                </button>
              </form>
            )}

            {/* Messages Scroll Container */}
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {loadingMsgs ? (
                <div className="text-center text-xs text-[#94A3B8] py-8">
                  Loading messages...
                </div>
              ) : messages.length === 0 ? (
                <div className="text-center text-xs text-[#94A3B8] py-10">
                  No messages yet. Send a message to coordinate verification or pickup.
                </div>
              ) : (
                messages.map((m) => {
                  const mine = m.senderId === currentUser.id;
                  const readByOthers = m.readBy.some((uid) => uid !== m.senderId);
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[78%] rounded-xl px-4 py-2.5 text-sm leading-relaxed space-y-2 ${
                          mine
                            ? 'bg-[#00D4FF] text-[#080B12] font-medium'
                            : 'bg-[#121B2A] border border-white/10 text-[#F5F7FA]'
                        }`}
                      >
                        {m.attachmentUrls && m.attachmentUrls.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {m.attachmentUrls.map((url, idx) => (
                              <button
                                key={`${m.id}-att-${idx}`}
                                type="button"
                                onClick={() => setPreviewImage(url)}
                                className="block rounded-lg overflow-hidden border border-black/20 cursor-pointer"
                              >
                                <img
                                  src={url}
                                  alt="Message attachment"
                                  referrerPolicy="no-referrer"
                                  className="max-h-40 max-w-[200px] object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                        {m.content && (
                          <p className="whitespace-pre-wrap break-words">{m.content}</p>
                        )}
                      </div>
                      <span className="mt-1 inline-flex items-center gap-1.5 font-mono text-[10px] text-[#94A3B8] tabular-nums">
                        <span>
                          {mine ? 'You' : m.senderName} · {formatTimeShort(m.createdAt)}
                        </span>
                        {mine &&
                          (readByOthers ? (
                            <CheckCheck className="h-3 w-3 text-[#00D4FF]" aria-label="Read" />
                          ) : (
                            <Check className="h-3 w-3 text-[#94A3B8]" aria-label="Sent" />
                          ))}
                      </span>
                    </div>
                  );
                })
              )}
              {activeTypingUsers.length > 0 && (
                <div className="text-xs italic text-[#00D4FF]">
                  {activeTypingUsers.join(', ')}{' '}
                  {activeTypingUsers.length === 1 ? 'is' : 'are'} typing...
                </div>
              )}
              <div ref={threadEndRef} />
            </div>

            {/* Pending Attachments Preview Strip */}
            {pendingAttachments.length > 0 && (
              <div className="px-4 py-2 border-t border-white/8 bg-[#101622] flex flex-wrap items-center gap-2">
                {pendingAttachments.map((url, idx) => (
                  <div
                    key={url + idx}
                    className="relative h-14 w-16 rounded border border-white/15 overflow-hidden"
                  >
                    <img src={url} alt="Pending attachment" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute top-0.5 right-0.5 rounded bg-black/75 p-0.5 text-white cursor-pointer"
                      aria-label="Remove attachment"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Composer or Frozen Banner */}
            {isChatFrozen ? (
              <div className="p-3.5 border-t border-white/8 bg-[#121B2A] text-center text-xs text-[#FF3B5C]">
                {isModerated
                  ? 'This conversation has been frozen by a campus administrator.'
                  : blockedByMe
                  ? 'You blocked this conversation. Click Unblock above to resume messaging.'
                  : 'Messaging is disabled because this conversation was blocked.'}
              </div>
            ) : (
              <form
                onSubmit={handleSend}
                className="p-3.5 border-t border-white/8 bg-[#121B2A] flex items-center gap-2.5"
              >
                <label
                  title="Attach image (JPG, PNG, WebP)"
                  className="rounded-lg border border-white/10 bg-[#080B12] p-2.5 text-[#94A3B8] hover:text-[#00D4FF] hover:border-[#00D4FF]/40 cursor-pointer shrink-0"
                >
                  <Paperclip className="h-4 w-4" />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAttachmentSelect}
                    disabled={uploadingAttachment}
                    className="hidden"
                  />
                </label>

                <input
                  type="text"
                  value={draft}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder={
                    uploadingAttachment ? 'Uploading image...' : 'Write a message...'
                  }
                  maxLength={2000}
                  className="flex-1 min-w-0 rounded-lg border border-white/10 bg-[#080B12] px-4 py-2.5 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={
                    sending ||
                    uploadingAttachment ||
                    (!draft.trim() && pendingAttachments.length === 0)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#00D4FF] px-4 py-2.5 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            )}
          </>
        )}
      </section>

      {/* Attachment Lightbox */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setPreviewImage(null)}
        >
          <img
            src={previewImage}
            alt="Full attachment preview"
            className="max-h-[88vh] max-w-[92vw] rounded-lg border border-white/15 object-contain"
          />
        </div>
      )}
    </div>
  );
}
