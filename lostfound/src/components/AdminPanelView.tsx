import { useEffect, useState, type FormEvent } from 'react';
import { Check, X, Trash2, MapPin, Plus, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiFetch, formatDateShort } from '../lib/api.ts';
import { CampusLeafletMap } from './CampusLeafletMap.tsx';
import type {
  AdminStats,
  CampusItem,
  CampusSettings,
  CampusZone,
  ClaimStatus,
  ConversationAbuseReport,
  DepartmentItem,
  ItemClaim,
  ItemStatus,
  PublicUser,
} from '../../shared/types.ts';

interface AdminOverviewResponse {
  stats: AdminStats;
  users: PublicUser[];
  items: CampusItem[];
  claims: ItemClaim[];
  conversationReports: ConversationAbuseReport[];
  zones: CampusZone[];
  departments: DepartmentItem[];
  settings: CampusSettings;
}

interface AdminPanelViewProps {
  campusCenter: { lat: number; lng: number };
  onConfigChanged: () => void;
  onDataMutated: () => void;
}

export function AdminPanelView({
  campusCenter,
  onConfigChanged,
  onDataMutated,
}: AdminPanelViewProps) {
  const [tab, setTab] = useState<'reports' | 'claims' | 'abuse' | 'locations' | 'departments'>(
    'reports'
  );
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Campus Zone form state
  const [zoneName, setZoneName] = useState('');
  const [zoneDesc, setZoneDesc] = useState('');
  const [zoneCoords, setZoneCoords] = useState(campusCenter);
  const [editingZoneId, setEditingZoneId] = useState<string | null>(null);

  // Department form state
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');

  // Settings form state
  const [domainsInput, setDomainsInput] = useState('');
  const [requireApproval, setRequireApproval] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<AdminOverviewResponse>('/api/admin/overview');
      setData(res);
      setDomainsInput(res.settings.allowedEmailDomains.join(', '));
      setRequireApproval(res.settings.requireAdminApprovalForPosts);
    } catch (err: any) {
      setError(err?.message || 'Unable to load admin overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const handleModerateItem = async (id: string, status: ItemStatus) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/items/${id}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setFeedback(`Report updated to ${status}.`);
      await loadOverview();
      onDataMutated();
    } catch (err: any) {
      setError(err?.message || 'Moderation failed.');
    }
  };

  const handleDeleteItem = async (id: string) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/items/${id}`, { method: 'DELETE' });
      setFeedback('Inappropriate report removed.');
      await loadOverview();
      onDataMutated();
    } catch (err: any) {
      setError(err?.message || 'Delete failed.');
    }
  };

  const handleClaimAction = async (claimId: string, status: ClaimStatus) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/claims/${claimId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setFeedback(`Claim marked as ${status}.`);
      await loadOverview();
      onDataMutated();
    } catch (err: any) {
      setError(err?.message || 'Failed to update claim.');
    }
  };

  const handleAbuseAction = async (
    reportId: string,
    status: 'Reviewed' | 'Action Taken' | 'Dismissed',
    freezeConversation = false
  ) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/conversation-reports/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, freezeConversation }),
      });
      setFeedback(`Conversation report marked: ${status}.`);
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to moderate conversation report.');
    }
  };

  const handleSaveZone = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      if (editingZoneId) {
        await apiFetch(`/api/admin/zones/${editingZoneId}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: zoneName,
            description: zoneDesc,
            lat: zoneCoords.lat,
            lng: zoneCoords.lng,
          }),
        });
        setFeedback('Campus zone updated.');
      } else {
        await apiFetch('/api/admin/zones', {
          method: 'POST',
          body: JSON.stringify({
            name: zoneName,
            description: zoneDesc,
            lat: zoneCoords.lat,
            lng: zoneCoords.lng,
          }),
        });
        setFeedback('Campus zone added.');
      }
      setZoneName('');
      setZoneDesc('');
      setEditingZoneId(null);
      await loadOverview();
      onConfigChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to save campus zone.');
    }
  };

  const handleDeleteZone = async (id: string) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/zones/${id}`, { method: 'DELETE' });
      setFeedback('Campus zone deleted.');
      await loadOverview();
      onConfigChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete zone.');
    }
  };

  const handleAddDepartment = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await apiFetch('/api/admin/departments', {
        method: 'POST',
        body: JSON.stringify({ name: deptName, code: deptCode }),
      });
      setDeptName('');
      setDeptCode('');
      setFeedback('Department added.');
      await loadOverview();
      onConfigChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to add department.');
    }
  };

  const handleDeleteDepartment = async (id: string) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/departments/${id}`, { method: 'DELETE' });
      setFeedback('Department removed.');
      await loadOverview();
      onConfigChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to remove department.');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      const domains = domainsInput
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean);
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          allowedEmailDomains: domains,
          requireAdminApprovalForPosts: requireApproval,
        }),
      });
      setFeedback('Institution settings updated.');
      await loadOverview();
      onConfigChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to save settings.');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-white/8 bg-[#121B2A] animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl border border-white/8 bg-[#121B2A] animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-[#FF3B5C]/40 bg-[#121B2A] p-6 text-sm text-[#F5F7FA]">
        {error || 'Administrator data unavailable.'}
      </div>
    );
  }

  const metrics = [
    { label: 'Total Users', value: data.stats.totalUsers, color: 'text-[#F5F7FA]' },
    { label: 'Lost Reports', value: data.stats.lostReports, color: 'text-[#FF3B5C]' },
    { label: 'Found Reports', value: data.stats.foundReports, color: 'text-[#00D4FF]' },
    { label: 'Pending Claims', value: data.stats.pendingClaims, color: 'text-[#1677FF]' },
    { label: 'Recovered Items', value: data.stats.recoveredItems, color: 'text-[#00D4FF]' },
  ];

  return (
    <div className="space-y-6">
      {/* 5 Admin KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="rounded-xl border border-white/8 bg-[#121B2A] px-5 py-4 flex flex-col justify-between"
          >
            <span className="text-xs font-medium text-[#94A3B8]">{m.label}</span>
            <span className={`mt-2 text-3xl font-bold font-mono tabular-nums ${m.color}`}>
              {m.value}
            </span>
          </div>
        ))}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#101622] p-1 border border-white/8 w-fit">
        {(
          [
            ['reports', 'Reports & Moderation'],
            ['claims', 'Claims Review'],
            ['abuse', `Abuse Reports (${(data.conversationReports || []).length})`],
            ['locations', 'Campus Locations'],
            ['departments', 'Departments & Settings'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === key
                ? 'bg-[#121B2A] text-[#00D4FF] border border-white/10'
                : 'text-[#94A3B8] hover:text-[#F5F7FA]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 p-3 text-xs text-[#F5F7FA]">
          <AlertCircle className="h-4 w-4 text-[#FF3B5C] shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="flex items-center gap-2 rounded-lg border border-[#00D4FF]/40 bg-[#00D4FF]/10 p-3 text-xs text-[#F5F7FA]">
          <CheckCircle2 className="h-4 w-4 text-[#00D4FF] shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Tab 1: Reports & Moderation */}
      {tab === 'reports' && (
        <div className="rounded-xl border border-white/8 bg-[#121B2A] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F5F7FA]">All Item Reports</h2>
            <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
              {data.items.length} total
            </span>
          </div>
          {data.items.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#94A3B8]">No reports submitted yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/8 bg-[#101622] text-[#94A3B8]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Report ID</th>
                    <th className="px-4 py-3 font-medium">Item</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Reporter</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Moderation Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6">
                  {data.items.map((item) => (
                    <tr key={item.id} className="hover:bg-white/2">
                      <td className="px-4 py-3 font-mono text-[#94A3B8] tabular-nums whitespace-nowrap">
                        {item.reportId}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#F5F7FA]">{item.title}</div>
                        <div className="text-[#94A3B8]">{item.locationName}</div>
                      </td>
                      <td className="px-4 py-3 capitalize font-semibold">
                        <span className={item.type === 'lost' ? 'text-[#FF3B5C]' : 'text-[#00D4FF]'}>
                          {item.type}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[#94A3B8]">
                        <div>{item.ownerName}</div>
                        <div className="text-[11px]">{item.ownerDepartment}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-[#F5F7FA] whitespace-nowrap">
                        {item.status}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          {item.status !== 'Approved' && item.status !== 'Recovered' && (
                            <button
                              type="button"
                              onClick={() => handleModerateItem(item.id, 'Approved')}
                              title="Approve report"
                              className="rounded border border-[#00D4FF]/40 px-2.5 py-1 text-[#00D4FF] hover:bg-[#00D4FF]/15 cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                          {item.status !== 'Closed' && (
                            <button
                              type="button"
                              onClick={() => handleModerateItem(item.id, 'Closed')}
                              title="Close / Reject report"
                              className="rounded border border-white/15 px-2.5 py-1 text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
                            >
                              Close
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            title="Remove inappropriate report"
                            className="rounded border border-[#FF3B5C]/40 p-1.5 text-[#FF3B5C] hover:bg-[#FF3B5C]/15 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Claims Review */}
      {tab === 'claims' && (
        <div className="rounded-xl border border-white/8 bg-[#121B2A] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F5F7FA]">Ownership Claims</h2>
            <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
              {data.claims.length} total
            </span>
          </div>
          {data.claims.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#94A3B8]">
              No ownership claims have been submitted yet.
            </div>
          ) : (
            <div className="divide-y divide-white/6">
              {data.claims.map((c) => (
                <div
                  key={c.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[#F5F7FA]">
                        {c.itemTitle} ({c.itemReportId})
                      </span>
                      <span className="text-[#94A3B8]">·</span>
                      <span className="font-mono text-[#00D4FF]">{c.status}</span>
                      <span className="text-[#94A3B8]">·</span>
                      <span className="font-mono text-[#94A3B8] tabular-nums">
                        {formatDateShort(c.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#94A3B8]">
                      Claimant: {c.claimantName} ({c.claimantDepartment}) · Finder:{' '}
                      {c.finderName}
                    </p>
                    <p className="text-xs text-[#F5F7FA]/90">{c.verificationDetails}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleClaimAction(c.id, 'Under Verification')}
                      className="rounded border border-[#1677FF] px-3 py-1.5 text-xs text-[#F5F7FA] hover:bg-[#1677FF]/20 cursor-pointer"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClaimAction(c.id, 'Approved')}
                      className="inline-flex items-center gap-1 rounded border border-[#00D4FF]/50 px-3 py-1.5 text-xs text-[#00D4FF] hover:bg-[#00D4FF]/15 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClaimAction(c.id, 'Recovered')}
                      className="rounded bg-[#00D4FF] px-3 py-1.5 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] cursor-pointer"
                    >
                      Recovered
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClaimAction(c.id, 'Rejected')}
                      className="inline-flex items-center gap-1 rounded border border-[#FF3B5C]/40 px-3 py-1.5 text-xs text-[#FF3B5C] hover:bg-[#FF3B5C]/15 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Conversation Abuse Reports */}
      {tab === 'abuse' && (
        <div className="rounded-xl border border-white/8 bg-[#121B2A] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F5F7FA]">Conversation Abuse Reports</h2>
            <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
              {(data.conversationReports || []).length} total
            </span>
          </div>
          {(data.conversationReports || []).length === 0 ? (
            <div className="p-8 text-center text-xs text-[#94A3B8]">
              No conversation abuse reports have been submitted.
            </div>
          ) : (
            <div className="divide-y divide-white/6">
              {(data.conversationReports || []).map((rep) => (
                <div
                  key={rep.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[#F5F7FA]">
                        {rep.itemTitle || 'Item Conversation'}{' '}
                        {rep.itemReportId ? `(${rep.itemReportId})` : ''}
                      </span>
                      <span className="text-[#94A3B8]">·</span>
                      <span
                        className={`font-mono ${
                          rep.status === 'Action Taken'
                            ? 'text-[#FF3B5C]'
                            : rep.status === 'Pending'
                            ? 'text-[#00D4FF]'
                            : 'text-[#94A3B8]'
                        }`}
                      >
                        {rep.status}
                      </span>
                      <span className="text-[#94A3B8]">·</span>
                      <span className="font-mono text-[#94A3B8] tabular-nums">
                        {formatDateShort(rep.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#94A3B8]">
                      Reported by: {rep.reportedByName || 'Campus User'} · Reason: {rep.reason}
                    </p>
                    {rep.details && (
                      <p className="text-xs text-[#F5F7FA]/90">{rep.details}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAbuseAction(rep.id, 'Reviewed', false)}
                      className="rounded border border-[#1677FF] px-3 py-1.5 text-xs text-[#F5F7FA] hover:bg-[#1677FF]/20 cursor-pointer"
                    >
                      Mark Reviewed
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAbuseAction(rep.id, 'Action Taken', true)}
                      className="rounded border border-[#FF3B5C]/50 bg-[#FF3B5C]/15 px-3 py-1.5 text-xs font-semibold text-[#FF3B5C] hover:bg-[#FF3B5C]/25 cursor-pointer"
                    >
                      Action Taken (Freeze Chat)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAbuseAction(rep.id, 'Dismissed', false)}
                      className="rounded border border-white/15 px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Configurable Campus Locations */}
      {tab === 'locations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveZone}
            className="lg:col-span-5 rounded-xl border border-white/8 bg-[#121B2A] p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-[#F5F7FA]">
              {editingZoneId ? 'Edit Campus Zone' : 'Add Campus Zone / Building'}
            </h2>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">Zone Name *</label>
              <input
                type="text"
                required
                value={zoneName}
                onChange={(e) => setZoneName(e.target.value)}
                placeholder="e.g., Central Block / Library Zone"
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">Description</label>
              <input
                type="text"
                value={zoneDesc}
                onChange={(e) => setZoneDesc(e.target.value)}
                placeholder="Campus landmark or zone notes"
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#00D4FF]" />
                  <span>Click map to pick coordinates</span>
                </span>
                <span className="font-mono tabular-nums">
                  {zoneCoords.lat.toFixed(5)}, {zoneCoords.lng.toFixed(5)}
                </span>
              </div>
              <CampusLeafletMap
                mode="picker"
                center={campusCenter}
                zones={data.zones}
                selectedCoords={zoneCoords}
                onPickCoords={(lat, lng) => setZoneCoords({ lat, lng })}
                heightClass="h-48"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="rounded-lg bg-[#00D4FF] px-4 py-2 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] cursor-pointer"
              >
                {editingZoneId ? 'Update Zone' : 'Add Campus Zone'}
              </button>
              {editingZoneId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingZoneId(null);
                    setZoneName('');
                    setZoneDesc('');
                  }}
                  className="rounded-lg border border-white/15 px-4 py-2 text-xs text-[#94A3B8] cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-white/8 bg-[#121B2A] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/8">
              <h2 className="text-sm font-semibold text-[#F5F7FA]">Configured Campus Zones</h2>
            </div>
            <div className="divide-y divide-white/6">
              {data.zones.map((z) => (
                <div key={z.id} className="p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#F5F7FA]">{z.name}</div>
                    <div className="text-xs text-[#94A3B8] truncate">{z.description}</div>
                    <div className="font-mono text-[11px] text-[#00D4FF] tabular-nums mt-0.5">
                      {z.lat.toFixed(5)}, {z.lng.toFixed(5)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingZoneId(z.id);
                        setZoneName(z.name);
                        setZoneDesc(z.description);
                        setZoneCoords({ lat: z.lat, lng: z.lng });
                      }}
                      className="rounded border border-white/15 px-3 py-1 text-xs text-[#F5F7FA] hover:border-[#00D4FF] cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteZone(z.id)}
                      className="rounded border border-[#FF3B5C]/40 p-1.5 text-[#FF3B5C] hover:bg-[#FF3B5C]/15 cursor-pointer"
                      aria-label={`Delete ${z.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Departments & Settings */}
      {tab === 'departments' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-white/8 bg-[#121B2A] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#F5F7FA]">Manage Departments</h2>
            <form onSubmit={handleAddDepartment} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                required
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="Department / School name"
                className="flex-1 rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-xs text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
              />
              <input
                type="text"
                required
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value)}
                placeholder="Code"
                className="w-24 rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-xs font-mono text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#00D4FF] px-3.5 py-2 text-xs font-semibold text-[#080B12] cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>

            <ul className="divide-y divide-white/6 border-t border-white/8">
              {data.departments.map((d) => (
                <li key={d.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-medium text-[#F5F7FA]">{d.name}</span>
                    <span className="ml-2 font-mono text-[#94A3B8]">({d.code})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteDepartment(d.id)}
                    className="text-[#FF3B5C] hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <form
            onSubmit={handleSaveSettings}
            className="rounded-xl border border-white/8 bg-[#121B2A] p-5 space-y-4 h-fit"
          >
            <h2 className="text-sm font-semibold text-[#F5F7FA]">
              Institutional Validation & Moderation Settings
            </h2>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">
                Allowed Student Email Domains (comma-separated, leave blank to allow any valid email)
              </label>
              <input
                type="text"
                value={domainsInput}
                onChange={(e) => setDomainsInput(e.target.value)}
                placeholder="e.g., sathyabama.ac.in"
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs text-[#F5F7FA] cursor-pointer">
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
                className="rounded border-white/20 bg-[#080B12] text-[#00D4FF]"
              />
              <span>Require Admin approval before new student reports appear publicly</span>
            </label>

            <button
              type="submit"
              className="rounded-lg bg-[#00D4FF] px-4 py-2 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] cursor-pointer"
            >
              Save Settings
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
