import { useEffect, useState, type FormEvent } from 'react';
import {
  X,
  MessageSquare,
  ShieldCheck,
  Pencil,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Lock,
  Users,
} from 'lucide-react';
import { apiFetch, formatDateShort } from '../lib/api.ts';
import { ItemVisual } from './ItemVisual.tsx';
import type {
  CampusItem,
  ItemClaim,
  MatchCandidate,
  PublicUser,
  ClaimStatus,
  ConversationSummary,
  ItemGroupDiscussionInfo,
} from '../../shared/types.ts';

interface ItemDetailModalProps {
  itemId: string;
  currentUser: PublicUser;
  onClose: () => void;
  onOpenChat: (conversationId: string) => void;
  onEditItem: (item: CampusItem) => void;
  onMutated: () => void;
  onOpenOtherItem: (item: CampusItem) => void;
}

export function ItemDetailModal({
  itemId,
  currentUser,
  onClose,
  onOpenChat,
  onEditItem,
  onMutated,
  onOpenOtherItem,
}: ItemDetailModalProps) {
  const [item, setItem] = useState<CampusItem | null>(null);
  const [matches, setMatches] = useState<MatchCandidate[]>([]);
  const [claims, setClaims] = useState<ItemClaim[]>([]);
  const [itemConversations, setItemConversations] = useState<ConversationSummary[]>([]);
  const [groupDiscussion, setGroupDiscussion] = useState<ItemGroupDiscussionInfo | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  // Claim form state
  const [showClaimForm, setShowClaimForm] = useState(false);
  const [verificationDetails, setVerificationDetails] = useState('');
  const [proofLocation, setProofLocation] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);

  // Group discussion creation form state (owner)
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<string[]>([]);
  const [allowInterestedToJoin, setAllowInterestedToJoin] = useState(true);
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Delete confirmation dialog state
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [mutating, setMutating] = useState(false);

  // Optional Gemini verification questions state
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [aiInsights, setAiInsights] = useState<Record<string, string>>({});

  const loadDetail = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        item: CampusItem;
        matches: MatchCandidate[];
        claims: ItemClaim[];
        itemConversations: ConversationSummary[];
        groupDiscussion: ItemGroupDiscussionInfo;
      }>(`/api/items/${itemId}`);
      setItem(res.item);
      setMatches(Array.isArray(res.matches) ? res.matches : []);
      setClaims(Array.isArray(res.claims) ? res.claims : []);
      setItemConversations(Array.isArray(res.itemConversations) ? res.itemConversations : []);
      setGroupDiscussion(res.groupDiscussion || null);
      setGroupTitle(`Discussion: ${res.item.title}`);
    } catch (err: any) {
      setError(err?.message || 'Unable to load item details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [itemId]);

  const isOwner = Boolean(item && item.ownerId === currentUser.id);
  const canClaimOrMessage = Boolean(
    item && !isOwner && item.status !== 'Closed' && item.status !== 'Recovered'
  );

  // Build unique eligible users for owner's "Contact Interested User" and "Group Discussion"
  const interestedContacts = (() => {
    const map = new Map<string, { id: string; name: string; department: string; source: string }>();
    for (const conv of itemConversations) {
      if (conv.conversationType === 'PRIVATE' && conv.otherParticipant.id !== currentUser.id) {
        map.set(conv.otherParticipant.id, {
          id: conv.otherParticipant.id,
          name: conv.otherParticipant.name,
          department: conv.otherParticipant.department,
          source: 'Messaged',
        });
      }
    }
    for (const c of claims) {
      if (c.claimantId !== currentUser.id && !map.has(c.claimantId)) {
        map.set(c.claimantId, {
          id: c.claimantId,
          name: c.claimantName,
          department: c.claimantDepartment,
          source: `Claim (${c.status})`,
        });
      }
    }
    for (const m of matches) {
      const opp = m.oppositeItem;
      if (opp.ownerId !== currentUser.id && !map.has(opp.ownerId)) {
        map.set(opp.ownerId, {
          id: opp.ownerId,
          name: opp.ownerName,
          department: opp.ownerDepartment,
          source: `${m.score}% Match`,
        });
      }
    }
    return [...map.values()];
  })();

  const handleStartMessage = async (recipientId?: string) => {
    if (!item) return;
    setActionError('');
    try {
      const res = await apiFetch<{ conversationId: string }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ itemId: item.id, recipientId: recipientId || item.ownerId }),
      });
      onClose();
      onOpenChat(res.conversationId);
    } catch (err: any) {
      setActionError(err?.message || 'Could not start private conversation.');
    }
  };

  const handleJoinGroupDiscussion = async () => {
    if (!groupDiscussion?.conversationId) return;
    setActionError('');
    try {
      const res = await apiFetch<{ conversationId: string }>(
        `/api/conversations/${groupDiscussion.conversationId}/join`,
        { method: 'POST' }
      );
      onClose();
      onOpenChat(res.conversationId);
    } catch (err: any) {
      setActionError(err?.message || 'Could not join group discussion.');
    }
  };

  const handleCreateGroupDiscussion = async (e: FormEvent) => {
    e.preventDefault();
    if (!item) return;
    setActionError('');
    setCreatingGroup(true);
    try {
      const res = await apiFetch<{ conversationId: string }>('/api/conversations/group', {
        method: 'POST',
        body: JSON.stringify({
          itemId: item.id,
          title: groupTitle,
          participantIds: selectedParticipantIds,
          allowInterestedToJoin,
        }),
      });
      onMutated();
      onClose();
      onOpenChat(res.conversationId);
    } catch (err: any) {
      setActionError(err?.message || 'Could not create group discussion.');
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleSubmitClaim = async (e: FormEvent) => {
    e.preventDefault();
    if (!item) return;
    setActionError('');
    setSubmittingClaim(true);
    try {
      await apiFetch('/api/claims', {
        method: 'POST',
        body: JSON.stringify({
          itemId: item.id,
          verificationDetails,
          proofLocation,
        }),
      });
      setShowClaimForm(false);
      setVerificationDetails('');
      setProofLocation('');
      setActionSuccess('Ownership claim submitted. The reporter has been notified.');
      await loadDetail();
      onMutated();
    } catch (err: any) {
      setActionError(err?.message || 'Could not submit claim.');
    } finally {
      setSubmittingClaim(false);
    }
  };

  const handleUpdateClaimStatus = async (claimId: string, status: ClaimStatus) => {
    setActionError('');
    setMutating(true);
    try {
      await apiFetch(`/api/claims/${claimId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setActionSuccess(`Claim updated to ${status}.`);
      await loadDetail();
      onMutated();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to update claim.');
    } finally {
      setMutating(false);
    }
  };

  const handleCloseReport = async () => {
    if (!item) return;
    setActionError('');
    setMutating(true);
    try {
      await apiFetch(`/api/items/${item.id}/close`, { method: 'PATCH' });
      setActionSuccess('Report has been closed.');
      await loadDetail();
      onMutated();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to close report.');
    } finally {
      setMutating(false);
    }
  };

  const handleDeleteReport = async () => {
    if (!item) return;
    setActionError('');
    setMutating(true);
    try {
      await apiFetch(`/api/items/${item.id}`, { method: 'DELETE' });
      onMutated();
      onClose();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to delete report.');
      setMutating(false);
    }
  };

  const handleAskGemini = async (candidate: MatchCandidate) => {
    setAiLoadingId(candidate.oppositeItem.id);
    setActionError('');
    try {
      const res = await apiFetch<{ insight: string }>('/api/matches/ai-analyze', {
        method: 'POST',
        body: JSON.stringify({
          itemId: candidate.item.id,
          oppositeItemId: candidate.oppositeItem.id,
        }),
      });
      setAiInsights((prev) => ({
        ...prev,
        [candidate.oppositeItem.id]: res.insight,
      }));
    } catch (err: any) {
      setActionError(err?.message || 'Verification assistant unavailable.');
    } finally {
      setAiLoadingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-white/12 bg-[#121B2A] text-[#F5F7FA] shadow-2xl">
        {/* Sticky Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-white/8 bg-[#101622] px-6 py-4">
          <div className="min-w-0">
            <span className="font-mono text-xs text-[#94A3B8]">
              {item ? `${item.reportId} · ${item.type.toUpperCase()} REPORT` : 'Item Details'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/8 hover:text-[#F5F7FA] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {loading ? (
            <div className="space-y-4">
              <div className="h-52 rounded-lg bg-[#080B12] animate-pulse" />
              <div className="h-24 rounded-lg bg-[#080B12] animate-pulse" />
            </div>
          ) : error || !item ? (
            <div className="flex items-center gap-3 rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 p-4 text-sm">
              <AlertCircle className="h-5 w-5 text-[#FF3B5C]" />
              <span>{error || 'Item not found.'}</span>
            </div>
          ) : (
            <>
              {actionError && (
                <div className="flex items-start gap-2.5 rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 p-3.5 text-xs">
                  <AlertCircle className="h-4 w-4 text-[#FF3B5C] shrink-0 mt-0.5" />
                  <span>{actionError}</span>
                </div>
              )}

              {actionSuccess && (
                <div className="flex items-start gap-2.5 rounded-lg border border-[#00D4FF]/40 bg-[#00D4FF]/10 p-3.5 text-xs">
                  <CheckCircle2 className="h-4 w-4 text-[#00D4FF] shrink-0 mt-0.5" />
                  <span>{actionSuccess}</span>
                </div>
              )}

              {/* Primary Item Overview */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                <div className="md:col-span-5 rounded-lg overflow-hidden border border-white/10">
                  <ItemVisual
                    imageUrl={item.imageUrl}
                    title={item.title}
                    category={item.category}
                    className="h-56 w-full"
                  />
                </div>

                <div className="md:col-span-7 space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold ${
                          item.type === 'lost' ? 'text-[#FF3B5C]' : 'text-[#00D4FF]'
                        }`}
                      >
                        {item.type === 'lost' ? 'Lost Item' : 'Found Item'} · {item.status}
                      </span>
                      <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
                        {formatDateShort(item.dateOccurred)}
                      </span>
                    </div>
                    <h2 className="mt-1 text-2xl font-bold text-[#F5F7FA]">{item.title}</h2>
                  </div>

                  <p className="text-sm leading-relaxed text-[#94A3B8]">{item.description}</p>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-white/8 pt-3 text-xs">
                    <div>
                      <dt className="text-[#94A3B8]">Category</dt>
                      <dd className="font-medium text-[#F5F7FA] mt-0.5">{item.category}</dd>
                    </div>
                    <div>
                      <dt className="text-[#94A3B8]">Color</dt>
                      <dd className="font-medium text-[#F5F7FA] mt-0.5">{item.color}</dd>
                    </div>
                    <div>
                      <dt className="text-[#94A3B8]">Brand</dt>
                      <dd className="font-medium text-[#F5F7FA] mt-0.5">
                        {item.brand || 'Not specified'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#94A3B8]">Campus Location</dt>
                      <dd className="font-medium text-[#F5F7FA] mt-0.5">{item.locationName}</dd>
                    </div>
                    <div>
                      <dt className="text-[#94A3B8]">Reported By</dt>
                      <dd className="font-medium text-[#F5F7FA] mt-0.5">
                        {item.ownerName} · {item.ownerDepartment}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#94A3B8]">Coordinates</dt>
                      <dd className="font-mono text-[#F5F7FA] mt-0.5 tabular-nums">
                        {item.lat.toFixed(4)}, {item.lng.toFixed(4)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-4">
                {isOwner ? (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onEditItem(item);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#101622] px-3.5 py-2 text-xs font-semibold text-[#F5F7FA] hover:border-[#00D4FF] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit Report</span>
                    </button>

                    {groupDiscussion?.exists && groupDiscussion.conversationId ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenChat(groupDiscussion.conversationId!);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#00D4FF]/50 bg-[#00D4FF]/10 px-3.5 py-2 text-xs font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 cursor-pointer"
                      >
                        <Users className="h-3.5 w-3.5" />
                        <span>Open Group Discussion ({groupDiscussion.participantCount})</span>
                      </button>
                    ) : (
                      groupDiscussion?.canCreate && (
                        <button
                          type="button"
                          onClick={() => setShowGroupForm((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#00D4FF]/50 bg-[#00D4FF]/10 px-3.5 py-2 text-xs font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 cursor-pointer"
                        >
                          <Users className="h-3.5 w-3.5" />
                          <span>Start Group Discussion</span>
                        </button>
                      )
                    )}

                    {item.status !== 'Closed' && item.status !== 'Recovered' && (
                      <button
                        type="button"
                        disabled={mutating}
                        onClick={handleCloseReport}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#101622] px-3.5 py-2 text-xs font-semibold text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        <span>Close Report</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 px-3.5 py-2 text-xs font-semibold text-[#FF3B5C] hover:bg-[#FF3B5C]/20 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete Report</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    {canClaimOrMessage && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStartMessage()}
                          className="inline-flex items-center gap-2 rounded-lg bg-[#00D4FF] px-4 py-2 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] cursor-pointer"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>
                            {item.type === 'found' ? 'Message Finder' : 'Message Item Owner'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowClaimForm((v) => !v)}
                          className="inline-flex items-center gap-2 rounded-lg border border-[#1677FF] bg-[#1677FF]/15 px-4 py-2 text-xs font-semibold text-[#F5F7FA] hover:bg-[#1677FF]/25 cursor-pointer"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-[#00D4FF]" />
                          <span>
                            {item.type === 'found'
                              ? 'Submit Ownership Claim'
                              : 'I Found This Item'}
                          </span>
                        </button>
                      </>
                    )}

                    {groupDiscussion?.exists && groupDiscussion.isParticipant && groupDiscussion.conversationId && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenChat(groupDiscussion.conversationId!);
                        }}
                        className="inline-flex items-center gap-2 rounded-lg border border-[#00D4FF]/50 bg-[#00D4FF]/10 px-4 py-2 text-xs font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 cursor-pointer"
                      >
                        <Users className="h-3.5 w-3.5" />
                        <span>Open Item Discussion ({groupDiscussion.participantCount})</span>
                      </button>
                    )}

                    {groupDiscussion?.exists && groupDiscussion.canJoin && (
                      <button
                        type="button"
                        onClick={handleJoinGroupDiscussion}
                        className="inline-flex items-center gap-2 rounded-lg border border-[#00D4FF]/50 bg-[#00D4FF]/10 px-4 py-2 text-xs font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 cursor-pointer"
                      >
                        <Users className="h-3.5 w-3.5" />
                        <span>Join Item Discussion ({groupDiscussion.participantCount})</span>
                      </button>
                    )}
                  </div>
                )}

                <span className="text-[11px] text-[#94A3B8]">
                  Personal emails & phone numbers remain hidden
                </span>
              </div>

              {/* Owner: Create Item Group Discussion Panel */}
              {showGroupForm && isOwner && (
                <form
                  onSubmit={handleCreateGroupDiscussion}
                  className="rounded-lg border border-[#00D4FF]/30 bg-[#080B12] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F5F7FA]">
                      Create Item Group Discussion
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowGroupForm(false)}
                      className="text-xs text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs text-[#94A3B8]">Discussion Title</label>
                    <input
                      type="text"
                      required
                      value={groupTitle}
                      onChange={(e) => setGroupTitle(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#101622] px-3 py-2 text-xs text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
                    />
                  </div>
                  {interestedContacts.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="block text-xs text-[#94A3B8]">
                        Invite Interested Users / Claimants / Matched Reporters
                      </label>
                      <div className="max-h-36 overflow-y-auto space-y-1.5 rounded-lg border border-white/8 bg-[#101622] p-2.5">
                        {interestedContacts.map((c) => {
                          const checked = selectedParticipantIds.includes(c.id);
                          return (
                            <label
                              key={c.id}
                              className="flex items-center justify-between gap-2 text-xs text-[#F5F7FA] cursor-pointer py-1"
                            >
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedParticipantIds((prev) =>
                                      checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                                    )
                                  }
                                  className="rounded border-white/20 bg-[#080B12] text-[#00D4FF]"
                                />
                                <span>{c.name}</span>
                                <span className="text-[#94A3B8]">· {c.department}</span>
                              </span>
                              <span className="font-mono text-[11px] text-[#00D4FF]">
                                {c.source}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <label className="flex items-center gap-2 text-xs text-[#94A3B8] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowInterestedToJoin}
                      onChange={(e) => setAllowInterestedToJoin(e.target.checked)}
                      className="rounded border-white/20 bg-[#080B12] text-[#00D4FF]"
                    />
                    <span>
                      Allow users who have contacted or claimed this item to click Join Item Discussion
                    </span>
                  </label>
                  <button
                    type="submit"
                    disabled={creatingGroup}
                    className="rounded-lg bg-[#00D4FF] px-4 py-2 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] cursor-pointer"
                  >
                    {creatingGroup ? 'Creating Discussion...' : 'Create Group Discussion'}
                  </button>
                </form>
              )}

              {/* Interested Contacts & Separate Conversations for this Item */}
              {isOwner && interestedContacts.length > 0 && (
                <div className="border-t border-white/8 pt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F5F7FA]">
                      Interested Users & Private Conversations
                    </h3>
                    <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
                      {interestedContacts.length} contact{interestedContacts.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {interestedContacts.map((contact) => {
                      const existingConv = itemConversations.find(
                        (c) =>
                          c.conversationType === 'PRIVATE' &&
                          c.otherParticipant.id === contact.id
                      );
                      return (
                        <div
                          key={contact.id}
                          className="rounded-lg border border-white/10 bg-[#080B12] p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F5F7FA] truncate">
                              {contact.name}
                            </div>
                            <div className="text-[11px] text-[#94A3B8] truncate">
                              {contact.department} · {contact.source}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              existingConv
                                ? (() => {
                                    onClose();
                                    onOpenChat(existingConv.id);
                                  })()
                                : handleStartMessage(contact.id)
                            }
                            className="rounded-lg border border-[#00D4FF]/40 bg-[#00D4FF]/10 px-3 py-1.5 text-xs font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 shrink-0 cursor-pointer"
                          >
                            {existingConv ? 'Open Chat' : 'Contact Interested User'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Mandatory Confirmation Dialog for Deletion */}
              {confirmDelete && isOwner && (
                <div className="rounded-lg border border-[#FF3B5C]/50 bg-[#FF3B5C]/10 p-4 space-y-3">
                  <p className="text-xs font-medium text-[#F5F7FA]">
                    Are you sure you want to permanently delete report{' '}
                    <span className="font-mono">{item.reportId}</span>? This cannot be undone.
                  </p>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={handleDeleteReport}
                      className="rounded-lg bg-[#FF3B5C] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#FF5470] cursor-pointer"
                    >
                      {mutating ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-white/15 px-4 py-1.5 text-xs font-medium text-[#F5F7FA] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Ownership Claim Submission Form */}
              {showClaimForm && canClaimOrMessage && (
                <form
                  onSubmit={handleSubmitClaim}
                  className="rounded-lg border border-white/12 bg-[#080B12] p-4 space-y-3"
                >
                  <h3 className="text-sm font-semibold text-[#F5F7FA]">
                    Ownership Verification Claim
                  </h3>
                  <p className="text-xs text-[#94A3B8]">
                    Provide specific identifying details not visible in the listing so the{' '}
                    {item.type === 'found' ? 'finder' : 'owner'} can verify your claim.
                  </p>
                  <textarea
                    required
                    rows={3}
                    value={verificationDetails}
                    onChange={(e) => setVerificationDetails(e.target.value)}
                    placeholder="Describe unique contents, wallpaper, serial digits, marks, or ID card details..."
                    className="w-full rounded-lg border border-white/10 bg-[#101622] px-3 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={proofLocation}
                    onChange={(e) => setProofLocation(e.target.value)}
                    placeholder="Approximate time or spot on campus (optional)"
                    className="w-full rounded-lg border border-white/10 bg-[#101622] px-3 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
                  />
                  <div className="flex items-center gap-2.5">
                    <button
                      type="submit"
                      disabled={submittingClaim}
                      className="rounded-lg bg-[#00D4FF] px-4 py-2 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] cursor-pointer"
                    >
                      {submittingClaim ? 'Submitting...' : 'Submit Claim'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowClaimForm(false)}
                      className="rounded-lg border border-white/15 px-4 py-2 text-xs text-[#94A3B8] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Claims Section (visible to owner, claimant, or admin) */}
              {claims.length > 0 && (
                <div className="border-t border-white/8 pt-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#F5F7FA]">
                    Ownership Claims & Recovery Workflow
                  </h3>
                  <div className="space-y-3">
                    {claims.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-lg border border-white/10 bg-[#080B12] p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F5F7FA]">
                            Claimant: {c.claimantName} · {c.claimantDepartment}
                          </span>
                          <span className="font-mono font-semibold text-[#00D4FF]">
                            {c.status}
                          </span>
                        </div>
                        <p className="text-xs text-[#94A3B8]">{c.verificationDetails}</p>
                        {c.proofLocation && (
                          <p className="text-[11px] text-[#94A3B8]/80">
                            Context: {c.proofLocation}
                          </p>
                        )}
                        {(isOwner || currentUser.role === 'admin') &&
                          c.status !== 'Recovered' &&
                          c.status !== 'Rejected' && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {c.status === 'Pending' && (
                                <button
                                  type="button"
                                  disabled={mutating}
                                  onClick={() =>
                                    handleUpdateClaimStatus(c.id, 'Under Verification')
                                  }
                                  className="rounded border border-[#1677FF] px-3 py-1 text-xs font-medium text-[#F5F7FA] hover:bg-[#1677FF]/20 cursor-pointer"
                                >
                                  Start Verification
                                </button>
                              )}
                              {(c.status === 'Pending' || c.status === 'Under Verification') && (
                                <button
                                  type="button"
                                  disabled={mutating}
                                  onClick={() => handleUpdateClaimStatus(c.id, 'Approved')}
                                  className="rounded border border-[#00D4FF]/50 px-3 py-1 text-xs font-medium text-[#00D4FF] hover:bg-[#00D4FF]/15 cursor-pointer"
                                >
                                  Approve Verification
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={mutating}
                                onClick={() => handleUpdateClaimStatus(c.id, 'Recovered')}
                                className="rounded bg-[#00D4FF] px-3 py-1 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] cursor-pointer"
                              >
                                Mark Handed Over & Recovered
                              </button>
                              <button
                                type="button"
                                disabled={mutating}
                                onClick={() => handleUpdateClaimStatus(c.id, 'Rejected')}
                                className="rounded border border-[#FF3B5C]/40 px-3 py-1 text-xs font-medium text-[#FF3B5C] hover:bg-[#FF3B5C]/15 cursor-pointer"
                              >
                                Reject Claim
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStartMessage(c.claimantId)}
                                className="rounded border border-white/15 px-3 py-1 text-xs text-[#F5F7FA] hover:border-[#00D4FF] cursor-pointer"
                              >
                                Message Claimant
                              </button>
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Intelligent Matching Section */}
              {matches.length > 0 && (
                <div className="border-t border-white/8 pt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F5F7FA] flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-[#00D4FF]" />
                      <span>Potential Matching Reports</span>
                    </h3>
                    <span className="text-[11px] text-[#94A3B8]">
                      Similarity assists discovery; ownership must still be verified
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {matches.slice(0, 4).map((m) => (
                      <div
                        key={m.oppositeItem.id}
                        className="rounded-lg border border-white/8 bg-[#080B12] p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenOtherItem(m.oppositeItem)}
                            className="text-sm font-semibold text-[#F5F7FA] hover:text-[#00D4FF] cursor-pointer"
                          >
                            {m.oppositeItem.title} ({m.oppositeItem.reportId})
                          </button>
                          <span className="font-mono text-xs font-semibold text-[#00D4FF] tabular-nums">
                            {m.score}% similarity
                          </span>
                        </div>
                        <p className="text-xs text-[#94A3B8]">{m.reasons.join(' · ')}</p>
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onOpenOtherItem(m.oppositeItem)}
                            className="text-xs font-medium text-[#00D4FF] hover:underline cursor-pointer"
                          >
                            Inspect Listing
                          </button>
                          {m.oppositeItem.ownerId !== currentUser.id && (
                            <button
                              type="button"
                              onClick={() => handleStartMessage(m.oppositeItem.ownerId)}
                              className="text-xs font-medium text-[#F5F7FA] hover:text-[#00D4FF] cursor-pointer"
                            >
                              Contact Interested User
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={aiLoadingId === m.oppositeItem.id}
                            onClick={() => handleAskGemini(m)}
                            className="text-xs text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
                          >
                            {aiLoadingId === m.oppositeItem.id
                              ? 'Generating verification tips...'
                              : 'Suggest Verification Questions'}
                          </button>
                        </div>
                        {aiInsights[m.oppositeItem.id] && (
                          <div className="rounded border border-white/8 bg-[#101622] p-2.5 text-xs text-[#F5F7FA]/90 leading-relaxed">
                            {aiInsights[m.oppositeItem.id]}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
