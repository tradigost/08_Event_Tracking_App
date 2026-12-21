import React, { useState } from 'react';
import { X } from 'lucide-react';
import { EVENT_COVERS, type EventCoverKey } from '../types/event';
import { validateEventInput } from '../utils/checkInEngine';

interface CreateEventModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (data: {
    title: string;
    venue: string;
    eventDate: string;
    capacity: number;
    coverKey: EventCoverKey;
  }) => Promise<void>;
}

export const CreateEventModal: React.FC<CreateEventModalProps> = ({
  open,
  onClose,
  onCreate,
}) => {
  const [title, setTitle] = useState('');
  const [venue, setVenue] = useState('');
  const [eventDate, setEventDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [capacity, setCapacity] = useState('500');
  const [coverKey, setCoverKey] = useState<EventCoverKey>('stage');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedCap = Number.parseInt(capacity, 10);
    const err = validateEventInput({
      title,
      venue,
      eventDate,
      capacity: parsedCap,
    });
    if (err) {
      setError(err);
      return;
    }

    setSaving(true);
    try {
      await onCreate({
        title: title.trim(),
        venue: venue.trim(),
        eventDate,
        capacity: parsedCap,
        coverKey,
      });
      setTitle('');
      setVenue('');
      setCapacity('500');
      onClose();
    } catch (err2) {
      setError(err2 instanceof Error ? err2.message : 'Etkinlik oluşturulamadı.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-event-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between">
          <h2 id="create-event-title" className="text-lg font-bold text-slate-950">
            Yeni Etkinlik Oluştur
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4" noValidate>
          <div>
            <label htmlFor="evt-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Etkinlik Adı
            </label>
            <input
              id="evt-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Örn: İstanbul Yaz Müzik & Teknoloji Festivali"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="evt-venue" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Mekan
              </label>
              <input
                id="evt-venue"
                type="text"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="Örn: Zorlu PSM, İstanbul"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label htmlFor="evt-date" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Etkinlik Tarihi
              </label>
              <input
                id="evt-date"
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="evt-capacity" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Hedef Kapasite
            </label>
            <input
              id="evt-capacity"
              type="number"
              min={1}
              max={500000}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">
              Etkinlik Görsel Teması
            </p>
            <div className="grid grid-cols-3 gap-2.5">
              {(Object.keys(EVENT_COVERS) as EventCoverKey[]).map((key) => {
                const cov = EVENT_COVERS[key];
                const active = coverKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCoverKey(key)}
                    className={`rounded-xl overflow-hidden border-2 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-blue-600 ring-2 ring-blue-100'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <img
                      src={cov.src}
                      alt={cov.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-16 object-cover"
                    />
                    <p className="px-2 py-1.5 text-xs font-semibold text-slate-800 truncate">
                      {cov.label}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-rose-600">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Oluşturuluyor...' : 'Etkinliği Oluştur'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
