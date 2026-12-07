import { useEffect, useState } from 'react';
import { Plus, Search, ArrowRight, Bell, Sparkles, AlertCircle } from 'lucide-react';
import { apiFetch, formatDateShort } from '../lib/api.ts';
import type { CampusItem, DashboardSummary } from '../../shared/types.ts';

interface DashboardViewProps {
  onNavigate: (tab: string, options?: { reportType?: 'lost' | 'found' }) => void;
  onOpenItem: (item: CampusItem) => void;
  refreshSignal: number;
}

export function DashboardView({
  onNavigate,
  onOpenItem,
  refreshSignal,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<DashboardSummary>('/api/dashboard');
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [refreshSignal]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-white/8 bg-[#121B2A] animate-pulse"
            />
          ))}
        </div>
        <div className="h-48 rounded-xl border border-white/8 bg-[#121B2A] animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-[#FF3B5C]/40 bg-[#121B2A] p-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-sm text-[#F5F7FA]">
          <AlertCircle className="h-5 w-5 text-[#FF3B5C] shrink-0" />
          <span>{error || 'Dashboard unavailable.'}</span>
        </div>
        <button
          type="button"
          onClick={loadDashboard}
          className="rounded-lg border border-white/15 px-3.5 py-2 text-xs font-medium text-[#F5F7FA] hover:bg-white/5 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const statItems = [
    { label: 'My Lost Items', value: data.stats.myLostItems, accent: 'text-[#FF3B5C]' },
    { label: 'My Found Items', value: data.stats.myFoundItems, accent: 'text-[#00D4FF]' },
    { label: 'Potential Matches', value: data.stats.potentialMatches, accent: 'text-[#00D4FF]' },
    { label: 'Active Claims', value: data.stats.activeClaims, accent: 'text-[#1677FF]' },
    { label: 'Recovered Items', value: data.stats.recoveredItems, accent: 'text-[#F5F7FA]' },
  ];

  return (
    <div className="space-y-8">
      {/* Five Important Statistics */}
      <section aria-label="Key Statistics">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {statItems.map((s) => (
            <div
              key={s.label}
              className="rounded-xl border border-white/8 bg-[#121B2A] px-5 py-4 flex flex-col justify-between"
            >
              <span className="text-xs font-medium text-[#94A3B8]">{s.label}</span>
              <span className={`mt-2 text-3xl font-bold font-mono tabular-nums ${s.accent}`}>
                {s.value}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Quick Actions */}
      <section className="rounded-xl border border-white/8 bg-[#121B2A] p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#F5F7FA]">Quick Actions</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Start a new lost or found submission or search active campus reports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('report', { reportType: 'lost' })}
              className="inline-flex items-center gap-2 rounded-lg bg-[#FF3B5C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#FF5470] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Report Lost Item</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('report', { reportType: 'found' })}
              className="inline-flex items-center gap-2 rounded-lg bg-[#00D4FF] px-4 py-2 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Report Found Item</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('explore')}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#101622] px-4 py-2 text-xs font-semibold text-[#F5F7FA] hover:border-[#00D4FF]/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Explore Items</span>
            </button>
          </div>
        </div>
      </section>

      {/* Recent Activity, Recent Matches, Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Activity */}
        <section className="rounded-xl border border-white/8 bg-[#121B2A] p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-white/8">
            <h2 className="text-sm font-semibold text-[#F5F7FA]">Recent Activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('explore')}
              className="text-xs text-[#00D4FF] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>
          {data.recentActivity.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#94A3B8]">
              No campus lost or found reports posted yet.
            </div>
          ) : (
            <ul className="divide-y divide-white/6 mt-1">
              {data.recentActivity.map((item) => (
                <li key={item.id} className="py-3">
                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="w-full text-left group cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#F5F7FA] group-hover:text-[#00D4FF] truncate">
                        {item.title}
                      </span>
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          item.type === 'lost' ? 'text-[#FF3B5C]' : 'text-[#00D4FF]'
                        }`}
                      >
                        {item.type === 'lost' ? 'Lost' : 'Found'}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-[#94A3B8]">
                      <span className="truncate">{item.locationName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums shrink-0">
                        {formatDateShort(item.dateOccurred)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">{item.status}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent Matches */}
        <section className="rounded-xl border border-white/8 bg-[#121B2A] p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-white/8">
            <h2 className="text-sm font-semibold text-[#F5F7FA] flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#00D4FF]" />
              <span>Recent Matches</span>
            </h2>
          </div>
          {data.recentMatches.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#94A3B8]">
              Potential matches for your active reports will appear here automatically.
            </div>
          ) : (
            <ul className="divide-y divide-white/6 mt-1">
              {data.recentMatches.map((m) => (
                <li key={`${m.item.id}-${m.oppositeItem.id}`} className="py-3">
                  <button
                    type="button"
                    onClick={() => onOpenItem(m.oppositeItem)}
                    className="w-full text-left group cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#F5F7FA] group-hover:text-[#00D4FF] truncate">
                        {m.oppositeItem.title}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#00D4FF] tabular-nums shrink-0">
                        {m.score}% match
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#94A3B8] truncate">
                      Matches your {m.item.type} item &ldquo;{m.item.title}&rdquo;
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#94A3B8]/80 truncate">
                      {m.reasons.slice(0, 2).join(' · ')}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Notifications */}
        <section className="rounded-xl border border-white/8 bg-[#121B2A] p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-white/8">
            <h2 className="text-sm font-semibold text-[#F5F7FA] flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#1677FF]" />
              <span>Notifications</span>
            </h2>
          </div>
          {data.notifications.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#94A3B8]">
              You are up to date. New messages, claims, and match alerts will appear here.
            </div>
          ) : (
            <ul className="divide-y divide-white/6 mt-1">
              {data.notifications.map((n) => (
                <li key={n.id} className="py-3">
                  <button
                    type="button"
                    onClick={() => onNavigate(n.linkTab)}
                    className="w-full text-left flex items-start justify-between gap-2 group cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            n.read ? 'text-[#94A3B8]' : 'text-[#F5F7FA]'
                          } group-hover:text-[#00D4FF]`}
                        >
                          {n.title}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#94A3B8] line-clamp-2">{n.message}</p>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8] shrink-0 mt-0.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
