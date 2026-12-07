import { useEffect, useState, useMemo } from 'react';
import { Search, AlertCircle } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { CampusLeafletMap } from './CampusLeafletMap.tsx';
import type { CampusItem, CampusZone } from '../../shared/types.ts';

interface CampusMapViewProps {
  zones: CampusZone[];
  campusCenter: { lat: number; lng: number };
  onOpenItem: (item: CampusItem) => void;
  refreshSignal: number;
}

export function CampusMapView({
  zones,
  campusCenter,
  onOpenItem,
  refreshSignal,
}: CampusMapViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'lost' | 'found'>('all');
  const [search, setSearch] = useState('');
  const [selectedZoneId, setSelectedZoneId] = useState<string>('all');
  const [items, setItems] = useState<CampusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadMapItems = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ items: CampusItem[] }>('/api/items');
      setItems(Array.isArray(res.items) ? res.items.filter((i) => i.status !== 'Closed') : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load map markers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMapItems();
  }, [refreshSignal]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.type !== statusFilter) return false;
      if (selectedZoneId !== 'all' && item.zoneId !== selectedZoneId) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          item.title.toLowerCase().includes(q) ||
          item.locationName.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.reportId.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [items, statusFilter, selectedZoneId, search]);

  const activeZone = zones.find((z) => z.id === selectedZoneId);
  const mapCenter = activeZone ? { lat: activeZone.lat, lng: activeZone.lng } : campusCenter;

  return (
    <div className="space-y-5">
      {/* Map Controls Toolbar */}
      <div className="rounded-xl border border-white/8 bg-[#121B2A] p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-[#101622] p-1 border border-white/8">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-[#121B2A] text-[#F5F7FA] border border-white/10'
                  : 'text-[#94A3B8] hover:text-[#F5F7FA]'
              }`}
            >
              All ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('lost')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                statusFilter === 'lost'
                  ? 'bg-[#FF3B5C] text-white'
                  : 'text-[#94A3B8] hover:text-[#F5F7FA]'
              }`}
            >
              Lost ({items.filter((i) => i.type === 'lost').length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('found')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                statusFilter === 'found'
                  ? 'bg-[#00D4FF] text-[#080B12]'
                  : 'text-[#94A3B8] hover:text-[#F5F7FA]'
              }`}
            >
              Found ({items.filter((i) => i.type === 'found').length})
            </button>
          </div>

          <select
            value={selectedZoneId}
            onChange={(e) => setSelectedZoneId(e.target.value)}
            aria-label="Filter by campus zone"
            className="rounded-lg border border-white/10 bg-[#080B12] px-3 py-2 text-xs text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
          >
            <option value="all">All Campus Zones</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative min-w-[240px]">
            <Search className="h-4 w-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search location or item..."
              className="w-full rounded-lg border border-white/10 bg-[#080B12] pl-9 pr-3 py-2 text-xs text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-4 text-xs text-[#94A3B8] shrink-0">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#FF3B5C] inline-block" />
              <span>Lost</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#00D4FF] inline-block" />
              <span>Found</span>
            </span>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FF3B5C]/40 bg-[#121B2A] p-4 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-[#F5F7FA]">
            <AlertCircle className="h-4 w-4 text-[#FF3B5C]" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadMapItems}
            className="rounded border border-white/15 px-3 py-1.5 text-[#F5F7FA] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Map Viewport */}
      <div className="rounded-xl border border-white/8 bg-[#121B2A] p-3 space-y-3">
        {loading ? (
          <div className="h-[520px] rounded-lg bg-[#080B12] animate-pulse" />
        ) : (
          <CampusLeafletMap
            mode="explore"
            center={mapCenter}
            zones={zones}
            items={filteredItems}
            onSelectItem={onOpenItem}
            heightClass="h-[520px]"
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#94A3B8]">
          <span>
            Sathyabama Institute of Science and Technology, Chennai · Center{' '}
            <span className="font-mono tabular-nums">
              {campusCenter.lat.toFixed(4)}° N, {campusCenter.lng.toFixed(4)}° E
            </span>
          </span>
          <span className="tabular-nums">
            Showing {filteredItems.length} active marker{filteredItems.length === 1 ? '' : 's'} ·
            Click any pin to view item details
          </span>
        </div>
      </div>
    </div>
  );
}
