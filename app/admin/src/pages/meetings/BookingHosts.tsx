import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  bookingHostApi,
  type BookingHost,
  type BookingHostInput,
} from '@/services/adminApi';
import PageHeader from '@/components/ui/PageHeader';
import ContentLoader from '@/components/ui/ContentLoader';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ImageUpload from '@/components/ui/ImageUpload';
import BookableSchedule from './BookableSchedule';
import Tooltip from '@/components/ui/Tooltip';
import {
  CalendarDaysIcon, PencilSquareIcon, PlusIcon, StarIcon, TrashIcon, UserGroupIcon,
} from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';

/**
 * The people visitors can book a 15-minute discovery call with.
 *
 * Who is bookable is decided per day: the Bookable schedule below (specific
 * dates, months, weekdays) first; days it doesn't cover go to the everyday
 * host — the one Bookable switch that is on (switching a host on switches the
 * others off) — or, if none is on, to the default host. The website books
 * whoever is bookable on the chosen date, and they get the booking emails. Each host keeps their own
 * schedule (Booking Availability → pick the host) and their own meetings. The
 * default host — the founder — owns every meeting booked before multiple hosts
 * existed, so it can be edited but never deleted. A host who has been booked
 * can't be deleted either, so no meeting loses the person it was booked with.
 */

const EMPTY_FORM: Required<BookingHostInput> = {
  name: '', slug: '', title: '', email: '', photo: '', bio: '', active: false, sortOrder: 0,
};

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

function Avatar({ host }: { host: Pick<BookingHost, 'name' | 'photo'> }) {
  return host.photo ? (
    <img src={host.photo} alt="" className="w-10 h-10 rounded-full object-cover border border-gray-200" />
  ) : (
    <span className="w-10 h-10 rounded-full bg-yellow-300 text-gray-900 text-sm font-bold flex items-center justify-center">
      {initials(host.name) || '?'}
    </span>
  );
}

export default function BookingHosts() {
  const [hosts, setHosts] = useState<BookingHost[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<BookingHost | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<Required<BookingHostInput>>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<BookingHost | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  // Bumped on every reload so the bookable schedule's preview follows host changes.
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(() => {
    setLoading(true);
    setReloadKey((k) => k + 1);
    bookingHostApi.getAll()
      .then(({ data: res }: any) => setHosts(res.data || []))
      .catch(() => toast.error('Failed to load booking hosts'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, sortOrder: hosts.length });
    setFormOpen(true);
  };

  const openEdit = (host: BookingHost) => {
    setEditing(host);
    setForm({
      name: host.name, slug: host.slug, title: host.title || '', email: host.email,
      photo: host.photo || '', bio: host.bio || '', active: host.active, sortOrder: host.sortOrder ?? 0,
    });
    setFormOpen(true);
  };

  const set = <K extends keyof BookingHostInput>(key: K, value: BookingHostInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!form.name.trim()) { toast.error('Name is required'); return; }
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) { toast.error('A valid email is required'); return; }
    setSaving(true);
    try {
      const payload: BookingHostInput = {
        ...form,
        // An empty slug lets the API build one from the name.
        slug: form.slug.trim() || undefined,
      };
      if (editing) {
        const { data: res }: any = await bookingHostApi.update(editing._id, payload);
        toast.success(res?.message || 'Host updated');
      } else {
        const { data: res }: any = await bookingHostApi.create(payload);
        toast.success(res?.message || 'Host added — their hours start as a copy of the default host’s');
      }
      setFormOpen(false);
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save host');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (host: BookingHost) => {
    setToggling(host._id);
    try {
      const { data: res }: any = await bookingHostApi.setActive(host._id, !host.active);
      toast.success(res.message || 'Updated', { duration: 5000 });
      // Switching one host on switches the others off — reload to show it.
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update status');
    } finally {
      setToggling(null);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await bookingHostApi.delete(toDelete._id);
      toast.success('Host deleted');
      setToDelete(null);
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete host');
    } finally {
      setDeleting(false);
    }
  };

  if (loading && !hosts.length) return <ContentLoader />;

  /* The everyday host: the one Bookable switch that is on (lowest display
     order if, from older data, more than one is). */
  const bookableHost = hosts.find((h) => h.active) || null;
  const defaultHostName = hosts.find((h) => h.isDefault)?.name || 'the default host';

  return (
    <div>
      <PageHeader
        title="Booking Hosts"
        breadcrumbs={[{ label: 'Contact' }, { label: 'Booking Hosts' }]}
        actions={
          <button onClick={openCreate} className="btn-primary inline-flex items-center gap-1.5">
            <PlusIcon className="w-4 h-4" /> Add host
          </button>
        }
      />

      <div className="card p-4 mb-5 flex items-start gap-3 text-sm text-gray-600">
        <UserGroupIcon className="w-5 h-5 text-gray-400 flex-shrink-0 mt-0.5" />
        <p>
          Who takes calls is set <strong className="text-gray-900">day by day</strong> in the Bookable schedule
          below — by specific date, by month or by weekday. Any day it doesn&apos;t cover goes to the
          everyday host:{' '}
          {bookableHost ? (
            <strong className="text-gray-900">{bookableHost.name}</strong>
          ) : (
            <><strong className="text-gray-900">{defaultHostName}</strong> (nobody is switched on, so the default host)</>
          )}
          . Only one host can be the everyday host; switching another on switches the current one off.
          Whoever is bookable on a date gets that day&apos;s booking emails (new request, confirmed,
          rescheduled, cancelled, reminder) and the calendar invite.
        </p>
      </div>

      <div className="card p-0 overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-4 py-3">Host</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3 text-center">Upcoming</th>
              <th className="px-4 py-3 text-center">All meetings</th>
              <th className="px-4 py-3 text-center">Order</th>
              <th className="px-4 py-3">Everyday bookable</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {hosts.map((host) => (
              <tr key={host._id} className={host.active ? '' : 'bg-gray-50 text-gray-400'}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Avatar host={host} />
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900 flex items-center gap-1.5">
                        {host.name}
                        {host.isDefault && (
                          <Tooltip content="Default host — owns every booking made before multiple hosts existed, and any booking that names no host (e.g. the WhatsApp agent). Cannot be deleted.">
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wide bg-yellow-100 text-yellow-800 px-1.5 py-0.5 rounded">
                              <StarIcon className="w-3 h-3" /> Default
                            </span>
                          </Tooltip>
                        )}
                      </p>
                      <p className="text-xs text-gray-500">
                        {host.title || '—'} · <span className="font-mono">/{host.slug}</span>
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-gray-600">{host.email}</td>
                <td className="px-4 py-3 text-center">
                  <Link
                    to={`/contact/meetings?hostId=${host._id}`}
                    className="text-blue-600 hover:underline"
                    title="View this host's meetings"
                  >
                    {host.upcomingMeetingCount ?? 0}
                  </Link>
                </td>
                <td className="px-4 py-3 text-center text-gray-600">{host.meetingCount ?? 0}</td>
                <td className="px-4 py-3 text-center text-gray-600">{host.sortOrder}</td>
                <td className="px-4 py-3">
                  <Tooltip content={host.active
                    ? `Bookable on every day the schedule doesn't cover. Switch off to give those days to ${defaultHostName}.`
                    : `Make ${host.name} the everyday host (switches the current one off)`}>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={host.active}
                      aria-label={`${host.name} bookable`}
                      disabled={toggling === host._id}
                      onClick={() => toggleActive(host)}
                      className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full transition-colors disabled:opacity-60 ${
                        host.active ? 'bg-green-500' : 'bg-gray-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                          host.active ? 'translate-x-[22px]' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </Tooltip>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-1">
                    <Tooltip content="Block host">
                      <Link
                        to={`/contact/host-unavailability?host=${host._id}`}
                        className="p-1.5 rounded-lg text-gray-500 hover:bg-blue-50 hover:text-blue-600"
                        aria-label={`Block ${host.name}: dates, times and weekdays they can't take calls`}
                      >
                        <CalendarDaysIcon className="w-5 h-5" />
                      </Link>
                    </Tooltip>
                    <Tooltip content="Edit details">
                      <button
                        type="button"
                        onClick={() => openEdit(host)}
                        className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                        aria-label={`Edit ${host.name}`}
                      >
                        <PencilSquareIcon className="w-5 h-5" />
                      </button>
                    </Tooltip>
                    <Tooltip
                      content={host.isDefault
                        ? 'The default host cannot be deleted'
                        : (host.meetingCount ?? 0) > 0
                          ? 'Has meetings on record — it can’t be deleted'
                          : 'Delete host'}
                    >
                      <button
                        type="button"
                        onClick={() => setToDelete(host)}
                        disabled={host.isDefault || (host.meetingCount ?? 0) > 0}
                        className="p-1.5 rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-500"
                        aria-label={`Delete ${host.name}`}
                      >
                        <TrashIcon className="w-5 h-5" />
                      </button>
                    </Tooltip>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <BookableSchedule hosts={hosts} reloadKey={reloadKey} />

      <Modal
        isOpen={formOpen}
        onClose={() => !saving && setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add booking host'}
        size="lg"
      >
        <form onSubmit={save} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="form-label" htmlFor="bh-name">Name *</label>
              <input id="bh-name" className="form-input" value={form.name}
                onChange={(e) => set('name', e.target.value)} maxLength={120} autoFocus />
            </div>
            <div>
              <label className="form-label" htmlFor="bh-title">Title</label>
              <input id="bh-title" className="form-input" value={form.title} placeholder="e.g. Head of Growth"
                onChange={(e) => set('title', e.target.value)} maxLength={120} />
            </div>
            <div>
              <label className="form-label" htmlFor="bh-email">Email *</label>
              <input id="bh-email" type="email" className="form-input" value={form.email}
                onChange={(e) => set('email', e.target.value)} />
              <p className="text-xs text-gray-400 mt-1">
                {editing?.isDefault
                  ? 'Gets the booking emails and calendar invites for calls on the days this host is bookable (the owner address, OWNER_EMAIL, always gets them too).'
                  : 'Gets the booking emails and calendar invites for calls on the days this host is bookable (the owner is copied).'}
              </p>
            </div>
            <div>
              <label className="form-label" htmlFor="bh-slug">URL slug</label>
              <input id="bh-slug" className="form-input font-mono" value={form.slug} placeholder="built from the name"
                onChange={(e) => set('slug', e.target.value)} />
            </div>
          </div>

          <div>
            <label className="form-label" htmlFor="bh-bio">Short bio</label>
            <textarea id="bh-bio" className="form-textarea" rows={2} maxLength={600} value={form.bio}
              placeholder="Optional — a line about this person, for your reference."
              onChange={(e) => set('bio', e.target.value)} />
          </div>

          <ImageUpload
            name="photo"
            label="Photo"
            uploadType="image"
            folder="book-a-call"
            value={form.photo}
            onChange={(url) => set('photo', url)}
            recommended={{ width: 400, height: 400, ratio: '1:1', formats: 'JPG, PNG, WebP', maxSizeMB: 1, note: 'shown in a circle' }}
          />

          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
              Everyday bookable host
              {form.active && !(editing?.active) && bookableHost && bookableHost._id !== editing?._id && (
                <span className="text-xs text-amber-600">(switches {bookableHost.name} off)</span>
              )}
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-gray-700">
              Display order
              <input type="number" className="form-input w-24" value={form.sortOrder}
                onChange={(e) => set('sortOrder', Number(e.target.value) || 0)} />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add host'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={!!toDelete}
        onClose={() => !deleting && setToDelete(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="Delete booking host"
        message={toDelete
          ? `Delete ${toDelete.name} and their availability? They have never been booked, so no meeting is affected. This cannot be undone.`
          : ''}
      />
    </div>
  );
}
