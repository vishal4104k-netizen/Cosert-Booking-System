import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Trash2, Layers, DollarSign, Users, BarChart3, Ticket } from 'lucide-react';
import api from '../api/client';

export default function AdminDashboardPage() {
  const [tab, setTab] = useState('concerts');
  const [concerts, setConcerts] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [users, setUsers] = useState([]);
  const [reports, setReports] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create Concert Form
  const [newConcert, setNewConcert] = useState({
    title: '',
    artist: '',
    description: '',
    venue: '',
    city: '',
    eventDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 16),
    status: 'PUBLISHED'
  });

  // Seat Layout Form
  const [layoutConcertId, setLayoutConcertId] = useState('');
  const [sections, setSections] = useState([
    { name: 'VIP-A', category: 'VIP', price: 8000, rows: 3, seatsPerRow: 15 },
    { name: 'GOLD-B', category: 'GOLD', price: 4000, rows: 5, seatsPerRow: 20 }
  ]);

  // Pricing Update Form
  const [priceForm, setPriceForm] = useState({ concertId: '', category: 'VIP', price: 9000 });

  const loadAll = useCallback(async () => {
    try {
      const [cRes, bRes, uRes, rRes] = await Promise.all([
        api.get('/concerts', { params: { includeAll: 'true' } }),
        api.get('/admin/bookings'),
        api.get('/admin/users'),
        api.get('/admin/reports')
      ]);
      const concertList = cRes.data.data.concerts || [];
      setConcerts(concertList);
      setBookings(bRes.data.data.bookings || []);
      setUsers(uRes.data.data.users || []);
      setReports(rRes.data.data);
      if (concertList.length > 0 && !layoutConcertId) {
        setLayoutConcertId(concertList[0]._id);
        setPriceForm((p) => ({ ...p, concertId: concertList[0]._id }));
      }
    } catch (err) {
      setError(err.message);
    }
  }, [layoutConcertId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateConcert = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const { data } = await api.post('/concerts', newConcert);
      setNotice(`Concert "${data.data.concert.title}" created! Now configure its seat layout.`);
      setLayoutConcertId(data.data.concert._id);
      setNewConcert({
        title: '',
        artist: '',
        description: '',
        venue: '',
        city: '',
        eventDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 16),
        status: 'PUBLISHED'
      });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteConcert = async (id) => {
    if (!window.confirm('Delete this concert and all its seats?')) return;
    setError('');
    try {
      await api.delete(`/concerts/${id}`);
      setNotice('Concert deleted.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleGenerateLayout = async (e) => {
    e.preventDefault();
    if (!layoutConcertId) return;
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(`/concerts/${layoutConcertId}/layout`, { sections });
      setNotice(`Generated ${data.data.totalSeatsGenerated.toLocaleString()} seats!`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUpdatePricing = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const { data } = await api.patch(`/concerts/${priceForm.concertId}/pricing`, {
        category: priceForm.category,
        price: Number(priceForm.price)
      });
      setNotice(`Updated pricing on ${data.data.updatedAvailableSeats} available seats.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleUser = async (user) => {
    setError('');
    try {
      await api.patch(`/admin/users/${user._id}/status`, { isActive: !user.isActive });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">Admin Operations Console</h1>
        <p className="text-sm text-slate-400">
          Manage concerts, configure stadium seat layouts, monitor live occupancy, and view revenue.
        </p>
      </div>

      {/* KPI Cards */}
      {reports && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs text-slate-400">Confirmed Revenue</p>
            <p className="mt-1 text-2xl font-bold text-emerald-400">
              ₹{reports.overview.confirmedRevenue.toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs text-slate-400">Refunded Amount</p>
            <p className="mt-1 text-2xl font-bold text-rose-400">
              ₹{reports.overview.refundedAmount.toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs text-slate-400">Seat Occupancy</p>
            <p className="mt-1 text-sm font-semibold text-white">
              {reports.overview.seatStats.booked} Booked · {reports.overview.seatStats.held} Held ·{' '}
              {reports.overview.seatStats.available} Free
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs text-slate-400">Active Concerts</p>
            <p className="mt-1 text-2xl font-bold text-indigo-400">{reports.overview.totalConcerts}</p>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/50 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      {/* Tabs */}
      <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: 'concerts', label: 'Concerts & Layouts', icon: Layers },
          { id: 'bookings', label: 'All Bookings', icon: Ticket },
          { id: 'users', label: 'Customer Users', icon: Users },
          { id: 'reports', label: 'Revenue Reports', icon: BarChart3 }
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-indigo-600 text-white'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'concerts' && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Create Concert */}
          <form
            onSubmit={handleCreateConcert}
            className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5"
          >
            <h3 className="flex items-center gap-2 font-bold text-white">
              <Plus className="h-4 w-4 text-indigo-400" /> Create Concert
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                required
                placeholder="Concert Title"
                value={newConcert.title}
                onChange={(e) => setNewConcert({ ...newConcert, title: e.target.value })}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                required
                placeholder="Artist Name"
                value={newConcert.artist}
                onChange={(e) => setNewConcert({ ...newConcert, artist: e.target.value })}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                required
                placeholder="Venue"
                value={newConcert.venue}
                onChange={(e) => setNewConcert({ ...newConcert, venue: e.target.value })}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                required
                placeholder="City"
                value={newConcert.city}
                onChange={(e) => setNewConcert({ ...newConcert, city: e.target.value })}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>
            <input
              type="datetime-local"
              required
              value={newConcert.eventDate}
              onChange={(e) => setNewConcert({ ...newConcert, eventDate: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <textarea
              required
              minLength={10}
              placeholder="Event description..."
              value={newConcert.description}
              onChange={(e) => setNewConcert({ ...newConcert, description: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500">
              Create Concert
            </button>
          </form>

          {/* Configure Seat Layout & Pricing */}
          <div className="space-y-6">
            <form
              onSubmit={handleGenerateLayout}
              className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5"
            >
              <h3 className="flex items-center gap-2 font-bold text-white">
                <Layers className="h-4 w-4 text-emerald-400" /> Configure Seat Layout
              </h3>
              <select
                value={layoutConcertId}
                onChange={(e) => setLayoutConcertId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                {concerts.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.title} ({c.totalSeats} seats)
                  </option>
                ))}
              </select>

              {sections.map((sec, idx) => (
                <div key={idx} className="grid grid-cols-5 gap-2">
                  <input
                    value={sec.name}
                    onChange={(e) => {
                      const next = [...sections];
                      next[idx].name = e.target.value;
                      setSections(next);
                    }}
                    placeholder="Section"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                  />
                  <select
                    value={sec.category}
                    onChange={(e) => {
                      const next = [...sections];
                      next[idx].category = e.target.value;
                      setSections(next);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                  >
                    {['VIP', 'PLATINUM', 'GOLD', 'SILVER', 'GENERAL'].map((cat) => (
                      <option key={cat}>{cat}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={sec.price}
                    onChange={(e) => {
                      const next = [...sections];
                      next[idx].price = Number(e.target.value);
                      setSections(next);
                    }}
                    placeholder="Price"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                  />
                  <input
                    type="number"
                    value={sec.rows}
                    onChange={(e) => {
                      const next = [...sections];
                      next[idx].rows = Number(e.target.value);
                      setSections(next);
                    }}
                    placeholder="Rows"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                  />
                  <input
                    type="number"
                    value={sec.seatsPerRow}
                    onChange={(e) => {
                      const next = [...sections];
                      next[idx].seatsPerRow = Number(e.target.value);
                      setSections(next);
                    }}
                    placeholder="Cols"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                  />
                </div>
              ))}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSections([
                      ...sections,
                      { name: `SEC-${sections.length + 1}`, category: 'SILVER', price: 2000, rows: 5, seatsPerRow: 20 }
                    ])
                  }
                  className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300"
                >
                  + Add Section
                </button>
                <button className="flex-1 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-500">
                  Generate Seats
                </button>
              </div>
            </form>

            {/* Update Pricing */}
            <form
              onSubmit={handleUpdatePricing}
              className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5"
            >
              <h3 className="flex items-center gap-2 font-bold text-white">
                <DollarSign className="h-4 w-4 text-amber-400" /> Update Category Ticket Price
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={priceForm.concertId}
                  onChange={(e) => setPriceForm({ ...priceForm, concertId: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                >
                  {concerts.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.title}
                    </option>
                  ))}
                </select>
                <select
                  value={priceForm.category}
                  onChange={(e) => setPriceForm({ ...priceForm, category: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                >
                  {['VIP', 'PLATINUM', 'GOLD', 'SILVER', 'GENERAL'].map((cat) => (
                    <option key={cat}>{cat}</option>
                  ))}
                </select>
                <input
                  type="number"
                  value={priceForm.price}
                  onChange={(e) => setPriceForm({ ...priceForm, price: Number(e.target.value) })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                />
              </div>
              <button className="w-full rounded-xl bg-amber-600 py-2 text-xs font-semibold text-white hover:bg-amber-500">
                Apply Price to Available Seats
              </button>
            </form>
          </div>

          {/* Concert List */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 lg:col-span-2">
            <h3 className="mb-4 font-bold text-white">All Concerts ({concerts.length})</h3>
            <div className="space-y-2">
              {concerts.map((c) => (
                <div
                  key={c._id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-white">{c.title}</p>
                    <p className="text-slate-400">
                      {c.venue}, {c.city} · {c.bookedSeatsCount}/{c.totalSeats} booked · Status:{' '}
                      <span className="text-indigo-400">{c.status}</span>
                    </p>
                  </div>
                  <button
                    onClick={() => handleDeleteConcert(c._id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-rose-300 hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'bookings' && (
        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2">Reference</th>
                <th className="py-2">Customer</th>
                <th className="py-2">Concert</th>
                <th className="py-2">Seats</th>
                <th className="py-2">Amount</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {bookings.map((b) => (
                <tr key={b._id}>
                  <td className="py-2.5 font-mono text-indigo-300">{b.bookingReference}</td>
                  <td className="py-2.5">{b.userId?.email}</td>
                  <td className="py-2.5">{b.concertId?.title}</td>
                  <td className="py-2.5">{b.seatIds?.length}</td>
                  <td className="py-2.5">₹{b.totalAmount}</td>
                  <td className="py-2.5 font-semibold">{b.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          {users.map((u) => (
            <div
              key={u._id}
              className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-xs"
            >
              <div>
                <p className="font-semibold text-white">{u.name}</p>
                <p className="text-slate-400">
                  {u.email} · {u.role}
                </p>
              </div>
              <button
                onClick={() => handleToggleUser(u)}
                className={`rounded-lg px-3 py-1.5 font-semibold ${
                  u.isActive
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {u.isActive ? 'Active (Click to Suspend)' : 'Suspended (Click to Activate)'}
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'reports' && reports && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h3 className="mb-4 font-bold text-white">Revenue by Concert</h3>
          <div className="space-y-2">
            {reports.revenueByConcert.map((r) => (
              <div
                key={r.concertId}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-bold text-white">{r.title}</p>
                  <p className="text-slate-400">
                    {r.city} · {r.ticketsSold} tickets sold across {r.bookingsCount} confirmed bookings
                  </p>
                </div>
                <span className="text-base font-bold text-emerald-400">
                  ₹{r.revenue.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
