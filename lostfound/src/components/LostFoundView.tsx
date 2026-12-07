import { useEffect, useState } from 'react';
import { Search, AlertCircle, RotateCcw } from 'lucide-react';
import { apiFetch, formatDateShort } from '../lib/api.ts';
import { ItemVisual } from './ItemVisual.tsx';
import {
  ITEM_CATEGORIES,
  type CampusItem,
  type CampusZone,
  type ItemType,
} from '../../shared/types.ts';

interface LostFoundViewProps {
  zones: CampusZone[];
  onOpenItem: (item: CampusItem) => void;
  onReportClick: (type: ItemType) => void;
  refreshSignal: number;
}

export function LostFoundView({
  zones,
  onOpenItem,
  onReportClick,
  refreshSignal,
}: LostFoundViewProps) {
  const [activeTab, setActiveTab] = useState<ItemType>('lost');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [location, setLocation] = useState('all');
  const [dateFilter, setDateFilter] = useState('');

  const [items, setItems] = useState<CampusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadItems = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ type: activeTab });
      if (search.trim()) params.set('search', search.trim());
      if (category !== 'All') params.set('category', category);
      if (location !== 'all') params.set('location', location);
      if (dateFilter) params.set('date', dateFilter);

      const res = await apiFetch<{ items: CampusItem[] }>(`/api/items?${params.toString()}`);
      setItems(Array.isArray(res.items) ? res.items : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load items.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
  }, [activeTab, category, location, dateFilter, refreshSignal]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadItems();
  };

  const resetFilters = () => {
    setSearch('');
    setCategory('All');
    setLocation('all');
    setDateFilter('');
  };

  return (
    <div className="space-y-6">
      {/* Two Clear Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="inline-flex rounded-lg bg-[#101622] p-1 border border-white/8 self-start">
          <button
            type="button"
            onClick={() => setActiveTab('lost')}
            className={`px-5 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'lost'
                ? 'bg-[#FF3B5C] text-white'
                : 'text-[#94A3B8] hover:text-[#F5F7FA]'
            }`}
          >
            LOST ITEMS
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('found')}
            className={`px-5 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'found'
                ? 'bg-[#00D4FF] text-[#080B12]'
                : 'text-[#94A3B8] hover:text-[#F5F7FA]'
            }`}
          >
            FOUND ITEMS
          </button>
        </div>

        <button
          type="button"
          onClick={() => onReportClick(activeTab)}
          className="self-start sm:self-auto rounded-lg border border-[#00D4FF]/40 bg-[#00D4FF]/10 px-4 py-2 text-xs font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 transition-colors whitespace-nowrap cursor-pointer"
        >
          Report {activeTab === 'lost' ? 'Lost' : 'Found'} Item
        </button>
      </div>

      {/* Simple Filter Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="rounded-xl border border-white/8 bg-[#121B2A] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        <div className="relative lg:col-span-2">
          <Search className="h-4 w-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search item name, color, brand, report ID..."
            className="w-full rounded-lg border border-white/10 bg-[#080B12] pl-9 pr-3 py-2 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
          />
        </div>

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Filter by category"
          className="rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
        >
          <option value="All">All Categories</option>
          {ITEM_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          aria-label="Filter by location"
          className="rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
        >
          <option value="all">All Campus Locations</option>
          {zones.map((z) => (
            <option key={z.id} value={z.id}>
              {z.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-2">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by date"
            className="flex-1 min-w-0 rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#00D4FF] px-3.5 py-2 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] shrink-0 cursor-pointer"
          >
            Search
          </button>
          {(search || category !== 'All' || location !== 'all' || dateFilter) && (
            <button
              type="button"
              onClick={resetFilters}
              title="Reset filters"
              className="rounded-lg border border-white/10 p-2 text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
        </div>
      </form>

      {/* Items Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-72 rounded-xl border border-white/8 bg-[#121B2A] animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-[#FF3B5C]/40 bg-[#121B2A] p-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm text-[#F5F7FA]">
            <AlertCircle className="h-5 w-5 text-[#FF3B5C]" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadItems}
            className="rounded-lg border border-white/15 px-3.5 py-2 text-xs font-medium text-[#F5F7FA] cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-white/8 bg-[#121B2A] p-12 text-center space-y-3">
          <p className="text-sm font-medium text-[#F5F7FA]">
            No {activeTab === 'lost' ? 'lost' : 'found'} items match your current filters.
          </p>
          <p className="text-xs text-[#94A3B8]">
            Try clearing filters or submit a new {activeTab} item report.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onReportClick(activeTab)}
              className="rounded-lg bg-[#00D4FF] px-4 py-2 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] cursor-pointer"
            >
              Report {activeTab === 'lost' ? 'Lost' : 'Found'} Item
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item) => (
            <article
              key={item.id}
              className="rounded-xl border border-white/8 bg-[#121B2A] overflow-hidden flex flex-col justify-between transition-colors hover:border-white/20"
            >
              <div>
                <ItemVisual
                  imageUrl={item.imageUrl}
                  title={item.title}
                  category={item.category}
                  className="h-44 w-full"
                />
                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[#94A3B8] tabular-nums">{item.reportId}</span>
                    <span
                      className={`font-semibold ${
                        item.status === 'Recovered'
                          ? 'text-[#00D4FF]'
                          : item.status === 'Closed'
                          ? 'text-[#94A3B8]'
                          : item.type === 'lost'
                          ? 'text-[#FF3B5C]'
                          : 'text-[#1677FF]'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>

                  <h3 className="text-base font-semibold text-[#F5F7FA] truncate">{item.title}</h3>

                  <div className="text-xs text-[#94A3B8] space-y-1">
                    <div className="flex items-center gap-1.5 truncate">
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{item.locationName}</span>
                    </div>
                    <div className="font-mono tabular-nums">
                      {activeTab === 'lost' ? 'Lost' : 'Found'} {formatDateShort(item.dateOccurred)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-4 pb-4 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenItem(item)}
                  className="w-full rounded-lg border border-white/12 bg-[#101622] px-4 py-2 text-xs font-semibold text-[#F5F7FA] hover:border-[#00D4FF] hover:text-[#00D4FF] transition-colors cursor-pointer"
                >
                  View Details
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
