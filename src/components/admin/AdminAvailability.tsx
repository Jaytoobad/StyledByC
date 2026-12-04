import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Calendar, Clock } from 'lucide-react';
import {
  adminDeleteAvailability,
  adminListAvailability,
  adminToggleAvailability,
  adminUpsertAvailability,
  type AvailabilityRow,
} from '../../lib/api';
import { getBookingStartTimes } from '../../config/booking';

function formatDay(dateStr: string): string {
  const d = new Date(dateStr);
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

export function AdminAvailability() {
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<AvailabilityRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminListAvailability(selectedDate);
      if (res.ok) {
        setRows(res.availability || []);
      } else {
        setError(res.error || 'Failed to load availability.');
      }
    } catch {
      setError('Failed to load availability.');
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    load();
  }, [load]);

  const slotTimes = getBookingStartTimes(selectedDate);

  const rowByTime = useCallback(
    (time: string): AvailabilityRow | undefined => rows.find((r) => r.startTime === time),
    [rows],
  );

  const toggleSlot = async (time: string, currentlyOpen: boolean) => {
    const existing = rowByTime(time);
    setSaving(time);
    try {
      if (existing) {
        const res = await adminToggleAvailability(existing.id, !currentlyOpen);
        if (!res.ok) throw new Error(res.error || 'Toggle failed.');
      } else {
        const res = await adminUpsertAvailability({
          date: selectedDate,
          startTime: time,
          endTime: `${String((Number(time.slice(0, 2)) + 1) % 24).padStart(2, '0')}:${time.slice(3)}`,
          isOpen: !currentlyOpen,
        });
        if (!res.ok) throw new Error(res.error || 'Create failed.');
      }
      setSuccess(`Slot ${time} updated.`);
      await load();
    } catch {
      setError(`Failed to update slot ${time}.`);
    } finally {
      setSaving(null);
    }
  };

  const addSlot = async () => {
    if (!newDate || !newStart || !newEnd) {
      setError('Date, start time, and end time are required.');
      return;
    }
    setSaving('new');
    try {
      const res = await adminUpsertAvailability({
        date: newDate,
        startTime: newStart,
        endTime: newEnd,
        isOpen: true,
      });
      if (!res.ok) throw new Error(res.error || 'Failed to add slot.');
      setNewDate('');
      setNewStart('');
      setNewEnd('');
      setSuccess(`Added slot ${newStart}–${newEnd} on ${newDate}.`);
      if (newDate === selectedDate) await load();
    } catch {
      setError('Failed to add slot.');
    } finally {
      setSaving(null);
    }
  };

  const deleteRow = async (id: string) => {
    if (!window.confirm('Remove this availability slot?')) return;
    setSaving(id);
    try {
      const res = await adminDeleteAvailability(id);
      if (!res.ok) throw new Error(res.error || 'Delete failed.');
      setSuccess('Slot removed.');
      await load();
    } catch {
      setError('Failed to remove slot.');
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="card admin-card" style={{ padding: 20, maxWidth: 800 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <Calendar size={18} />
        <h2 style={{ margin: 0, fontSize: 18, fontFamily: 'var(--sb-serif)' }}>
          Availability: {formatDay(selectedDate)}
        </h2>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--sb-grey)', marginBottom: 16 }}>
        Toggle booking slots open or closed for the selected date. Closed slots will not appear for
        customers to book.
      </p>

      {error && (
        <div
          role="alert"
          style={{
            background: '#fff3f3',
            border: '1px solid var(--sb-border)',
            color: 'var(--sb-black)',
            padding: 10,
            borderRadius: 6,
            marginBottom: 12,
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}
      {success && (
        <div
          style={{
            background: '#f3fff4',
            border: '1px solid var(--sb-border)',
            color: 'var(--sb-black)',
            padding: 10,
            borderRadius: 6,
            marginBottom: 12,
            fontSize: 13,
          }}
        >
          {success}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 16 }}>
        <label style={{ fontSize: 13, color: 'var(--sb-grey)', whiteSpace: 'nowrap' }}>Date</label>
        <input
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="admin-input"
          style={{ width: 140 }}
        />
      </div>

      {loading ? (
        <p style={{ fontSize: 13, color: 'var(--sb-grey)' }}>Loading…</p>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {slotTimes.length === 0 && (
            <p style={{ fontSize: 13, color: 'var(--sb-grey)' }}>
              No bookable start times configured for this day.
            </p>
          )}
          {slotTimes.map((time) => {
            const row = rowByTime(time);
            const isOpen = row ? row.isOpen : false;
            return (
              <div
                key={time}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 12px',
                  border: '1px solid var(--sb-border)',
                  borderRadius: 6,
                  background: isOpen ? 'var(--sb-white)' : '#f5f5f5',
                }}
              >
                <Clock size={14} />
                <span style={{ fontSize: 13, minWidth: 50, color: 'var(--sb-black)' }}>{time}</span>
                <button
                  type="button"
                  onClick={() => toggleSlot(time, isOpen)}
                  disabled={saving === time}
                  className={`btn ${isOpen ? 'btn-secondary' : 'btn-primary'}`}
                  style={{ padding: '4px 10', fontSize: 12 }}
                >
                  {saving === time ? '…' : isOpen ? 'Close' : 'Open'}
                </button>
                {row && (
                  <button
                    type="button"
                    onClick={() => deleteRow(row.id)}
                    disabled={saving === row.id}
                    className="btn btn-secondary"
                    style={{ padding: '4px 8', fontSize: 11 }}
                    title="Delete slot"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div
        style={{
          marginTop: 24,
          paddingTop: 16,
          borderTop: '1px solid var(--sb-border)',
        }}
      >
        <h3 style={{ margin: 0, fontSize: 15, fontFamily: 'var(--sb-serif)', marginBottom: 10 }}>
          Add custom slot
        </h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr auto',
            gap: 8,
            alignItems: 'end',
          }}
        >
          <input
            type="date"
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
            placeholder="Date"
            className="admin-input"
          />
          <input
            type="time"
            value={newStart}
            onChange={(e) => setNewStart(e.target.value)}
            placeholder="Start"
            className="admin-input"
          />
          <input
            type="time"
            value={newEnd}
            onChange={(e) => setNewEnd(e.target.value)}
            placeholder="End"
            className="admin-input"
          />
          <button
            type="button"
            onClick={addSlot}
            disabled={saving === 'new'}
            className="btn btn-primary"
          >
            {saving === 'new' ? (
              'Adding…'
            ) : (
              <>
                <Plus size={14} /> Add
              </>
            )}
          </button>
        </div>
        <p style={{ margin: 6, fontSize: 12, color: 'var(--sb-grey)' }}>
          Times use 24-hour format. End time must be after start time.
        </p>
      </div>
    </div>
  );
}

export default AdminAvailability;
