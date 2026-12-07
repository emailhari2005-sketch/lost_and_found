import { useEffect, useState } from 'react';
import { Pencil, Trash2, Lock, Eye, AlertCircle, Plus } from 'lucide-react';
import { apiFetch, formatDateShort } from '../lib/api.ts';
import type { CampusItem, ItemType } from '../../shared/types.ts';

interface MyReportsViewProps {
  onOpenItem: (item: CampusItem) => void;
  onEditItem: (item: CampusItem) => void;
  onReportNew: (type: ItemType) => void;
  onMutated: () => void;
  refreshSignal: number;
}

export function MyReportsView({
  onOpenItem,
  onEditItem,
  onReportNew,
  onMutated,
  refreshSignal,
}: MyReportsViewProps) {
  const [items, setItems] = useState<CampusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadMyReports = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ items: CampusItem[] }>('/api/items?mine=true');
      setItems(Array.isArray(res.items) ? res.items : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load your reports.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMyReports();
  }, [refreshSignal]);

  const handleClose = async (id: string) => {
    setBusyId(id);
    setError('');
    try {
      await apiFetch(`/api/items/${id}/close`, { method: 'PATCH' });
      await loadMyReports();
      onMutated();
    } catch (err: any) {
      setError(err?.message || 'Failed to close report.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    setError('');
    try {
      await apiFetch(`/api/items/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      await loadMyReports();
      onMutated();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete report.');
    } finally {
      setBusyId(null);
    }
  };

  const lostReports = items.filter((i) => i.type === 'lost');
  const foundReports = items.filter((i) => i.type === 'found');

  const renderSection = (title: string, list: CampusItem[], type: ItemType) => (
    <section className="rounded-xl border border-white/8 bg-[#121B2A] overflow-hidden">
      <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#F5F7FA]">{title}</h2>
          <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">
            {list.length} report{list.length === 1 ? '' : 's'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onReportNew(type)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#101622] px-3 py-1.5 text-xs font-semibold text-[#F5F7FA] hover:border-[#00D4FF] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 text-[#00D4FF]" />
          <span>New {type === 'lost' ? 'Lost' : 'Found'} Report</span>
        </button>
      </div>

      {list.length === 0 ? (
        <div className="p-8 text-center text-xs text-[#94A3B8]">
          You have not submitted any {type} item reports yet.
        </div>
      ) : (
        <div className="divide-y divide-white/6">
          {list.map((item) => (
            <div key={item.id} className="p-4 sm:px-5 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-[#94A3B8] tabular-nums">{item.reportId}</span>
                    <span aria-hidden="true" className="text-[#94A3B8]">
                      ·
                    </span>
                    <span
                      className={`font-semibold ${
                        item.status === 'Recovered'
                          ? 'text-[#00D4FF]'
                          : item.status === 'Closed'
                          ? 'text-[#94A3B8]'
                          : 'text-[#1677FF]'
                      }`}
                    >
                      {item.status}
                    </span>
                    <span aria-hidden="true" className="text-[#94A3B8]">
                      ·
                    </span>
                    <span className="font-mono text-[#94A3B8] tabular-nums">
                      Reported {formatDateShort(item.createdAt)}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-[#F5F7FA] truncate">{item.title}</h3>
                  <div className="text-xs text-[#94A3B8]">
                    {item.category} · {item.locationName}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#101622] px-3 py-1.5 text-xs font-medium text-[#F5F7FA] hover:border-[#00D4FF] cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>View Details</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onEditItem(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#101622] px-3 py-1.5 text-xs font-medium text-[#F5F7FA] hover:border-[#00D4FF] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>

                  {item.status !== 'Closed' && item.status !== 'Recovered' && (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleClose(item.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#101622] px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>Close Report</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(item.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 px-3 py-1.5 text-xs font-medium text-[#FF3B5C] hover:bg-[#FF3B5C]/20 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              {confirmDeleteId === item.id && (
                <div className="rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 p-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-[#F5F7FA]">
                    Confirm permanent deletion of <span className="font-mono">{item.reportId}</span>?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleDelete(item.id)}
                      className="rounded-md bg-[#FF3B5C] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      {busyId === item.id ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-md border border-white/15 px-3 py-1.5 text-xs text-[#F5F7FA] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-48 rounded-xl border border-white/8 bg-[#121B2A] animate-pulse" />
        <div className="h-48 rounded-xl border border-white/8 bg-[#121B2A] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-[#FF3B5C]/40 bg-[#121B2A] p-4 flex items-center gap-2.5 text-xs text-[#F5F7FA]">
          <AlertCircle className="h-4 w-4 text-[#FF3B5C]" />
          <span>{error}</span>
        </div>
      )}

      {renderSection('My Lost Reports', lostReports, 'lost')}
      {renderSection('My Found Reports', foundReports, 'found')}
    </div>
  );
}
