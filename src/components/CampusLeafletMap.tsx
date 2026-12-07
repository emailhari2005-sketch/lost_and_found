import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { CampusItem, CampusZone } from '../../shared/types.ts';

interface CampusLeafletMapProps {
  mode: 'explore' | 'picker';
  center: { lat: number; lng: number };
  zones: CampusZone[];
  items?: CampusItem[];
  selectedCoords?: { lat: number; lng: number };
  onPickCoords?: (lat: number, lng: number) => void;
  onSelectItem?: (item: CampusItem) => void;
  heightClass?: string;
}

export function CampusLeafletMap({
  mode,
  center,
  zones,
  items = [],
  selectedCoords,
  onPickCoords,
  onSelectItem,
  heightClass = 'h-[480px]',
}: CampusLeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const pickerMarkerRef = useRef<L.CircleMarker | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 17,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      pickerMarkerRef.current = null;
    };
  }, []);

  // Re-center when center changes explicitly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (mode === 'picker' && selectedCoords) {
      map.setView([selectedCoords.lat, selectedCoords.lng], map.getZoom(), { animate: true });
    }
  }, [selectedCoords?.lat, selectedCoords?.lng, mode]);

  // Render zones & item markers
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // Configurable Campus Zones
    for (const z of zones) {
      const circle = L.circle([z.lat, z.lng], {
        radius: 65,
        color: '#334155',
        weight: 1,
        dashArray: '4 4',
        fillColor: '#1677FF',
        fillOpacity: 0.08,
      });
      circle.bindTooltip(z.name, {
        direction: 'center',
        className: 'campus-zone-tooltip',
      });
      circle.addTo(group);
    }

    if (mode === 'explore') {
      for (const item of items) {
        const isLost = item.type === 'lost';
        const color = isLost ? '#FF3B5C' : '#00D4FF';

        const marker = L.circleMarker([item.lat, item.lng], {
          radius: 9,
          color: '#080B12',
          weight: 2,
          fillColor: color,
          fillOpacity: 0.95,
        });

        const wrapper = document.createElement('div');
        wrapper.className = 'min-w-[210px] space-y-1.5 text-xs';

        const typeLine = document.createElement('div');
        typeLine.className = 'font-semibold uppercase tracking-wider';
        typeLine.style.color = color;
        typeLine.textContent = `${item.type.toUpperCase()} · ${item.status}`;

        const titleEl = document.createElement('div');
        titleEl.className = 'text-sm font-semibold text-[#F5F7FA]';
        titleEl.textContent = item.title;

        const metaEl = document.createElement('div');
        metaEl.className = 'text-[#94A3B8]';
        metaEl.textContent = `${item.category} · ${item.locationName}`;

        const dateEl = document.createElement('div');
        dateEl.className = 'font-mono text-[11px] text-[#94A3B8]';
        dateEl.textContent = `${item.reportId} · ${item.dateOccurred}`;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className =
          'mt-2 w-full rounded bg-[#00D4FF] px-3 py-1.5 text-xs font-semibold text-[#080B12] hover:opacity-90 cursor-pointer';
        btn.textContent = 'View Details';
        btn.onclick = () => {
          onSelectItem?.(item);
        };

        wrapper.appendChild(typeLine);
        wrapper.appendChild(titleEl);
        wrapper.appendChild(metaEl);
        wrapper.appendChild(dateEl);
        if (onSelectItem) {
          wrapper.appendChild(btn);
        }

        marker.bindPopup(wrapper);
        marker.addTo(group);
      }
    }
  }, [zones, items, mode, onSelectItem]);

  // Picker click handler & pin rendering
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mode !== 'picker') return;

    const coords = selectedCoords || center;
    if (pickerMarkerRef.current) {
      pickerMarkerRef.current.setLatLng([coords.lat, coords.lng]);
    } else {
      pickerMarkerRef.current = L.circleMarker([coords.lat, coords.lng], {
        radius: 10,
        color: '#080B12',
        weight: 2.5,
        fillColor: '#00D4FF',
        fillOpacity: 1,
      }).addTo(map);
    }

    const handleClick = (e: L.LeafletMouseEvent) => {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      pickerMarkerRef.current?.setLatLng([lat, lng]);
      onPickCoords?.(lat, lng);
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [mode, selectedCoords?.lat, selectedCoords?.lng, center.lat, center.lng, onPickCoords]);

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden rounded-lg border border-white/10 ${heightClass}`}
    />
  );
}
