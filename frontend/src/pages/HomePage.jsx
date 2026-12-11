import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, MapPin, Search, Sparkles, Users, Zap, ShieldCheck } from 'lucide-react';
import api from '../api/client';

export default function HomePage() {
  const [concerts, setConcerts] = useState([]);
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchConcerts = async () => {
      setLoading(true);
      try {
        const params = {};
        if (search) params.search = search;
        if (city) params.city = city;
        const { data } = await api.get('/concerts', { params });
        setConcerts(data.data.concerts || []);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchConcerts();
  }, [search, city]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* Hero Banner */}
      <div className="relative mb-10 overflow-hidden rounded-3xl border border-indigo-500/20 bg-gradient-to-br from-slate-900 via-indigo-950/70 to-slate-950 p-8 sm:p-12">
        <div className="max-w-3xl">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-300">
            <Zap className="h-3.5 w-3.5" />
            Atomic Concurrency Engine · 50,000+ Stadium Seats · Real-Time Socket.IO
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
            Live Concert Tickets Without the Double-Booking Chaos.
          </h1>
          <p className="mt-4 text-base text-slate-300 sm:text-lg">
            Powered by Redis atomic seat locks, MongoDB ACID transactions, BullMQ 5-minute hold timers, and live WebSocket seat maps.
          </p>

          <div className="mt-6 flex flex-wrap gap-4 text-xs text-slate-300">
            <span className="flex items-center gap-1.5 rounded-lg bg-slate-900/80 px-3 py-2 border border-slate-800">
              <ShieldCheck className="h-4 w-4 text-emerald-400" /> Zero Double-Sell Guarantee
            </span>
            <span className="flex items-center gap-1.5 rounded-lg bg-slate-900/80 px-3 py-2 border border-slate-800">
              <Users className="h-4 w-4 text-indigo-400" /> 500K Burst-Ready Architecture
            </span>
            <span className="flex items-center gap-1.5 rounded-lg bg-slate-900/80 px-3 py-2 border border-slate-800">
              <Sparkles className="h-4 w-4 text-amber-400" /> Instant QR PDF Tickets
            </span>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-bold text-white">Upcoming Concerts</h2>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search artist, title, venue..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pl-9 pr-4 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none sm:w-64"
            />
          </div>
          <input
            type="text"
            placeholder="Filter by city..."
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none sm:w-44"
          />
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-80 animate-pulse rounded-2xl border border-slate-800 bg-slate-900" />
          ))}
        </div>
      ) : concerts.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-12 text-center text-slate-400">
          No published concerts match your filters right now.
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {concerts.map((concert) => {
            const remaining = Math.max(0, (concert.totalSeats || 0) - (concert.bookedSeatsCount || 0));
            const minPrice =
              concert.categories?.length > 0
                ? Math.min(...concert.categories.map((c) => c.price))
                : 0;

            return (
              <Link
                key={concert._id}
                to={`/concerts/${concert._id}`}
                className="group flex flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 transition hover:border-indigo-500/60 hover:shadow-xl hover:shadow-indigo-500/10"
              >
                <div className="relative h-48 overflow-hidden bg-slate-800">
                  {concert.bannerUrl ? (
                    <img
                      src={concert.bannerUrl}
                      alt={concert.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center bg-gradient-to-br from-indigo-900 to-slate-900 text-2xl font-bold text-indigo-300">
                      {concert.artist}
                    </div>
                  )}
                  <span
                    className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-xs font-semibold ${
                      concert.status === 'SOLDOUT'
                        ? 'bg-rose-600 text-white'
                        : 'bg-emerald-600/90 text-white'
                    }`}
                  >
                    {concert.status === 'SOLDOUT' ? 'SOLD OUT' : `${remaining.toLocaleString()} seats left`}
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                      {concert.artist}
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-white group-hover:text-indigo-300">
                      {concert.title}
                    </h3>
                    <div className="mt-3 space-y-1.5 text-xs text-slate-400">
                      <p className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-slate-500" />
                        {concert.venue}, {concert.city}
                      </p>
                      <p className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-slate-500" />
                        {new Date(concert.eventDate).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-800 pt-4">
                    <div>
                      <span className="text-[11px] text-slate-400">Starting from</span>
                      <p className="text-base font-bold text-white">₹{minPrice.toLocaleString()}</p>
                    </div>
                    <span className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white group-hover:bg-indigo-500">
                      Select Seats →
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
