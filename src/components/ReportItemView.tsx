import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Upload, CheckCircle2, AlertCircle, MapPin, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { CampusLeafletMap } from './CampusLeafletMap.tsx';
import {
  ITEM_CATEGORIES,
  type CampusItem,
  type CampusZone,
  type ItemType,
} from '../../shared/types.ts';

interface ReportItemViewProps {
  initialType: ItemType;
  zones: CampusZone[];
  campusCenter: { lat: number; lng: number };
  editingItem?: CampusItem | null;
  onCancelEdit?: () => void;
  onSuccess: (createdOrUpdated: CampusItem) => void;
  onViewMyReports: () => void;
}

export function ReportItemView({
  initialType,
  zones,
  campusCenter,
  editingItem,
  onCancelEdit,
  onSuccess,
  onViewMyReports,
}: ReportItemViewProps) {
  const isEditing = Boolean(editingItem);
  const [reportType, setReportType] = useState<ItemType>(editingItem?.type || initialType);
  const [title, setTitle] = useState(editingItem?.title || '');
  const [category, setCategory] = useState<string>(editingItem?.category || ITEM_CATEGORIES[0]);
  const [description, setDescription] = useState(editingItem?.description || '');
  const [color, setColor] = useState(editingItem?.color || '');
  const [brand, setBrand] = useState(editingItem?.brand || '');
  const [dateOccurred, setDateOccurred] = useState(
    editingItem?.dateOccurred || new Date().toISOString().slice(0, 10)
  );

  const defaultZone = zones[0];
  const [zoneId, setZoneId] = useState(editingItem?.zoneId || defaultZone?.id || 'zone-central');
  const [locationName, setLocationName] = useState(
    editingItem?.locationName || defaultZone?.name || ''
  );
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: editingItem?.lat ?? defaultZone?.lat ?? campusCenter.lat,
    lng: editingItem?.lng ?? defaultZone?.lng ?? campusCenter.lng,
  });

  const [imageUrl, setImageUrl] = useState(editingItem?.imageUrl || '');
  const [localPreview, setLocalPreview] = useState(editingItem?.imageUrl || '');
  const [uploadingImage, setUploadingImage] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedItem, setSubmittedItem] = useState<CampusItem | null>(null);

  const handleZoneChange = (newZoneId: string) => {
    setZoneId(newZoneId);
    const z = zones.find((item) => item.id === newZoneId);
    if (z) {
      setLocationName(z.name);
      setCoords({ lat: z.lat, lng: z.lng });
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please select a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be 5MB or smaller.');
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setLocalPreview(previewUrl);
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append('image', file);
      const res = await apiFetch<{ imageUrl: string }>('/api/upload', {
        method: 'POST',
        body: formData,
      });
      setImageUrl(res.imageUrl);
    } catch (err: any) {
      setError(err?.message || 'Image upload failed.');
      setLocalPreview('');
      setImageUrl('');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (uploadingImage) {
      setError('Please wait for the image upload to finish.');
      return;
    }

    setSubmitting(true);
    try {
      if (isEditing && editingItem) {
        const res = await apiFetch<{ item: CampusItem }>(`/api/items/${editingItem.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            title,
            category,
            description,
            color,
            brand,
            dateOccurred,
            locationName,
            zoneId,
            lat: coords.lat,
            lng: coords.lng,
            imageUrl,
          }),
        });
        onSuccess(res.item);
      } else {
        const res = await apiFetch<{ item: CampusItem }>('/api/items', {
          method: 'POST',
          body: JSON.stringify({
            type: reportType,
            title,
            category,
            description,
            color,
            brand,
            dateOccurred,
            locationName,
            zoneId,
            lat: coords.lat,
            lng: coords.lng,
            imageUrl,
          }),
        });
        setSubmittedItem(res.item);
        onSuccess(res.item);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save report.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedItem) {
    return (
      <div className="max-w-xl mx-auto rounded-xl border border-[#00D4FF]/30 bg-[#121B2A] p-8 text-center space-y-5">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#00D4FF]/15 text-[#00D4FF]">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold text-[#F5F7FA]">Report Submitted Successfully</h2>
          <p className="text-sm text-[#94A3B8]">
            Your {submittedItem.type} report for <strong className="text-[#F5F7FA]">{submittedItem.title}</strong> has been saved.
          </p>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#080B12] py-3 px-4 inline-block">
          <div className="text-[11px] text-[#94A3B8]">Unique Report ID</div>
          <div className="font-mono text-base font-semibold text-[#00D4FF] tabular-nums">
            {submittedItem.reportId}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onViewMyReports}
            className="rounded-lg bg-[#00D4FF] px-5 py-2.5 text-xs font-semibold text-[#080B12] hover:bg-[#33DDFF] cursor-pointer"
          >
            Go to My Reports
          </button>
          <button
            type="button"
            onClick={() => {
              setSubmittedItem(null);
              setTitle('');
              setDescription('');
              setColor('');
              setBrand('');
              setImageUrl('');
              setLocalPreview('');
            }}
            className="rounded-lg border border-white/15 px-5 py-2.5 text-xs font-semibold text-[#F5F7FA] hover:bg-white/5 cursor-pointer"
          >
            Submit Another Report
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl space-y-6">
      {/* Reporting Option Switch */}
      {!isEditing ? (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex rounded-lg bg-[#101622] p-1 border border-white/8">
            <button
              type="button"
              onClick={() => setReportType('lost')}
              className={`px-5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                reportType === 'lost'
                  ? 'bg-[#FF3B5C] text-white'
                  : 'text-[#94A3B8] hover:text-[#F5F7FA]'
              }`}
            >
              Report Lost Item
            </button>
            <button
              type="button"
              onClick={() => setReportType('found')}
              className={`px-5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                reportType === 'found'
                  ? 'bg-[#00D4FF] text-[#080B12]'
                  : 'text-[#94A3B8] hover:text-[#F5F7FA]'
              }`}
            >
              Report Found Item
            </button>
          </div>
          <span className="text-xs text-[#94A3B8]">
            {reportType === 'lost'
              ? 'Describe the item you lost and where it was last seen.'
              : 'Register an item you found so its rightful owner can verify and recover it.'}
          </span>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-[#F5F7FA]">
            Edit Report ({editingItem?.reportId})
          </h2>
          {onCancelEdit && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="rounded-lg border border-white/15 px-3.5 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F5F7FA] cursor-pointer"
            >
              Cancel Editing
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 p-3.5 text-xs text-[#F5F7FA]">
          <AlertCircle className="h-4 w-4 text-[#FF3B5C] shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Form Fields */}
        <div className="lg:col-span-7 rounded-xl border border-white/8 bg-[#121B2A] p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">Item Name *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Scientific Calculator, Black Wallet"
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">Category *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
              >
                {ITEM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#94A3B8]">Description *</label>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Include distinguishing features, stickers, scratches, or protective case details..."
              className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">Color *</label>
              <input
                type="text"
                required
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="e.g., Matte Black"
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">Brand (Optional)</label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g., Casio, Dell"
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] placeholder-[#94A3B8]/50 focus:border-[#00D4FF] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">
                {reportType === 'lost' ? 'Date Lost *' : 'Date Found *'}
              </label>
              <input
                type="date"
                required
                value={dateOccurred}
                onChange={(e) => setDateOccurred(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
              />
            </div>
          </div>

          {/* Photograph Upload */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#94A3B8]">
              Photograph (JPG, PNG, WebP up to 5MB)
            </label>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <label className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#080B12] px-4 py-2.5 text-xs font-medium text-[#F5F7FA] hover:border-[#00D4FF] cursor-pointer">
                <Upload className="h-4 w-4 text-[#00D4FF]" />
                <span>{uploadingImage ? 'Uploading...' : 'Choose Photograph'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
              {localPreview && (
                <div className="relative h-20 w-28 rounded-lg overflow-hidden border border-white/15 bg-[#080B12]">
                  <img
                    src={localPreview}
                    alt="Item preview"
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setLocalPreview('');
                      setImageUrl('');
                    }}
                    className="absolute top-1 right-1 rounded bg-[#080B12]/80 p-1 text-[#F5F7FA] hover:text-[#FF3B5C] cursor-pointer"
                    aria-label="Remove photo"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Campus Location & Map Picker */}
        <div className="lg:col-span-5 rounded-xl border border-white/8 bg-[#121B2A] p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">Campus Zone *</label>
              <select
                value={zoneId}
                onChange={(e) => handleZoneChange(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#94A3B8]">
                Specific Campus Location *
              </label>
              <input
                type="text"
                required
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="e.g., Central Campus Zone - Ground Floor Hall"
                className="w-full rounded-lg border border-white/10 bg-[#080B12] px-3.5 py-2.5 text-sm text-[#F5F7FA] focus:border-[#00D4FF] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                <span className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-[#00D4FF]" />
                  <span>Click map to adjust exact pin</span>
                </span>
                <span className="font-mono text-[11px] tabular-nums">
                  {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
                </span>
              </div>
              <CampusLeafletMap
                mode="picker"
                center={campusCenter}
                zones={zones}
                selectedCoords={coords}
                onPickCoords={(lat, lng) => setCoords({ lat, lng })}
                heightClass="h-56"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || uploadingImage}
            className={`w-full rounded-lg px-4 py-3 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              reportType === 'lost' && !isEditing
                ? 'bg-[#FF3B5C] text-white hover:bg-[#FF5470]'
                : 'bg-[#00D4FF] text-[#080B12] hover:bg-[#33DDFF]'
            }`}
          >
            {submitting
              ? 'Saving Report...'
              : isEditing
              ? 'Save Changes'
              : `Submit ${reportType === 'lost' ? 'Lost' : 'Found'} Report`}
          </button>
        </div>
      </form>
    </div>
  );
}
