import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  MapPin,
  Calendar,
  Wifi,
  CheckCircle2,
  CreditCard,
  Trash2,
  Download,
  Loader2
} from 'lucide-react';
import api, { SOCKET_URL } from '../api/client';
import { useAuth } from '../context/AuthContext';
import HoldCountdownBanner from '../components/HoldCountdownBanner';
import RazorpayCheckoutModal from '../components/RazorpayCheckoutModal';

export default function ConcertBookingPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, platformConfig } = useAuth();

  const [concert, setConcert] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [selectedSection, setSelectedSection] = useState('');
  const [seats, setSeats] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });
  const [selectedSeatIds, setSelectedSeatIds] = useState([]);

  const [activeHold, setActiveHold] = useState(null);
  const [razorpayOrder, setRazorpayOrder] = useState(null);
  const [showCheckout, setShowCheckout] = useState(false);
  const [confirmedData, setConfirmedData] = useState(null);

  const [socketConnected, setSocketConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const fetchConcertAndAvailability = useCallback(async () => {
    const { data } = await api.get(`/concerts/${id}`);
    setConcert(data.data.concert);
    setAvailability(data.data.availability);
    if (!selectedSection && data.data.availability?.sectionsList?.length > 0) {
      setSelectedSection(data.data.availability.sectionsList[0].section);
    }
  }, [id, selectedSection]);

  const fetchSeats = useCallback(async () => {
    if (!selectedSection) return;
    const { data } = await api.get(`/concerts/${id}/seats`, {
      params: { section: selectedSection, page, limit: 250 }
    });
    setSeats(data.data.seats || []);
    setPagination(data.data.pagination || { total: 0, totalPages: 1 });
  }, [id, selectedSection, page]);

  useEffect(() => {
    setLoading(true);
    fetchConcertAndAvailability()
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [fetchConcertAndAvailability]);

  useEffect(() => {
    fetchSeats().catch((err) => setError(err.message));
  }, [fetchSeats]);

  // Real-time Socket.IO subscription for live seat availability
  useEffect(() => {
    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] });

    socket.on('connect', () => {
      setSocketConnected(true);
      socket.emit('concert:join', id);
    });

    socket.on('disconnect', () => setSocketConnected(false));

    socket.on('seats:updated', (payload) => {
      if (payload.concertId !== id) return;
      const updateMap = new Map(payload.seats.map((s) => [s.seatId, s]));

      setSeats((prev) =>
        prev.map((seat) => {
          const upd = updateMap.get(seat._id);
          return upd
            ? { ...seat, status: upd.status, holdExpiresAt: upd.holdExpiresAt }
            : seat;
        })
      );

      // Deselect any seat that just got grabbed by someone else
      setSelectedSeatIds((prev) =>
        prev.filter((sid) => {
          const upd = updateMap.get(sid);
          return !upd || upd.status === 'AVAILABLE';
        })
      );

      // Refresh summary counts
      api.get(`/concerts/${id}/availability`).then((res) => {
        setAvailability(res.data.data.availability);
      }).catch(() => {});
    });

    return () => {
      socket.emit('concert:leave', id);
      socket.disconnect();
    };
  }, [id]);

  // Group seats by row for stadium-style rendering
  const seatsByRow = useMemo(() => {
    const map = new Map();
    for (const s of seats) {
      if (!map.has(s.row)) map.set(s.row, []);
      map.get(s.row).push(s);
    }
    return Array.from(map.entries());
  }, [seats]);

  const selectedSeatsObjects = useMemo(
    () => seats.filter((s) => selectedSeatIds.includes(s._id)),
    [seats, selectedSeatIds]
  );

  const toggleSeat = (seat) => {
    if (activeHold) return; // Lock selection while a hold is active
    if (seat.status !== 'AVAILABLE') return;

    setError('');
    setSelectedSeatIds((prev) => {
      if (prev.includes(seat._id)) {
        return prev.filter((x) => x !== seat._id);
      }
      if (prev.length >= (platformConfig?.maxSeatsPerBooking || 6)) {
        setError(`Maximum ${platformConfig?.maxSeatsPerBooking || 6} seats allowed per booking.`);
        return prev;
      }
      return [...prev, seat._id];
    });
  };

  const handleHoldSeats = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (selectedSeatIds.length === 0) return;

    setActionLoading(true);
    setError('');
    setStatusMessage('');
    try {
      const idempotencyKey = `hold-${user._id}-${id}-${selectedSeatIds.slice().sort().join(',')}-${Date.now()}`;
      const { data } = await api.post(
        '/bookings/hold',
        { concertId: id, seatIds: selectedSeatIds },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      setActiveHold(data.data.booking);
      setSelectedSeatIds([]);
      setStatusMessage('Seats locked for 5 minutes! Proceed to payment.');
      await fetchSeats();
    } catch (err) {
      setError(err.message);
      await fetchSeats();
    } finally {
      setActionLoading(false);
    }
  };

  const handleReleaseHold = async () => {
    if (!activeHold) return;
    setActionLoading(true);
    setError('');
    try {
      await api.post(`/bookings/${activeHold._id}/release`);
      setActiveHold(null);
      setRazorpayOrder(null);
      setStatusMessage('Hold released. Seats are available again.');
      await fetchSeats();
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleProceedToPayment = async () => {
    if (!activeHold) return;
    setActionLoading(true);
    setError('');
    try {
      const { data } = await api.post('/payments/create-order', {
        bookingId: activeHold._id
      });
      setRazorpayOrder(data.data.razorpayOrder);
      setShowCheckout(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleDownloadPdf = async (bookingId, reference) => {
    try {
      const response = await api.get(`/bookings/${bookingId}/tickets/download`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `SonicPass-${reference}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-500" />
      </div>
    );
  }

  if (!concert) {
    return <div className="p-8 text-center text-slate-400">Concert not found.</div>;
  }

  const subtotal = selectedSeatsObjects.reduce((s, item) => s + item.price, 0);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:flex-row lg:items-center">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-xs font-semibold text-indigo-300">
              {concert.artist}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                socketConnected
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              <Wifi className="h-3 w-3" />
              {socketConnected ? 'Live Updates On' : 'Connecting...'}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold text-white">{concert.title}</h1>
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-400">
            <span className="flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" /> {concert.venue}, {concert.city}
            </span>
            <span className="flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" /> {new Date(concert.eventDate).toLocaleString()}
            </span>
          </div>
        </div>

        {availability && (
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-2.5">
              <p className="text-xs text-slate-400">Available</p>
              <p className="text-lg font-bold text-emerald-400">{availability.available.toLocaleString()}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-2.5">
              <p className="text-xs text-slate-400">Held</p>
              <p className="text-lg font-bold text-amber-400">{availability.held.toLocaleString()}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-2.5">
              <p className="text-xs text-slate-400">Booked</p>
              <p className="text-lg font-bold text-rose-400">{availability.booked.toLocaleString()}</p>
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Banner */}
      {confirmedData && (
        <div className="mb-6 rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 text-emerald-400" />
              <div>
                <h2 className="text-lg font-bold text-white">
                  Booking Confirmed! ({confirmedData.booking.bookingReference})
                </h2>
                <p className="text-sm text-emerald-200">
                  {confirmedData.tickets.length} ticket(s) issued. Payment ID:{' '}
                  {confirmedData.payment.razorpayPaymentId}
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() =>
                  handleDownloadPdf(
                    confirmedData.booking._id,
                    confirmedData.booking.bookingReference
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
              >
                <Download className="h-4 w-4" />
                Download PDF Tickets
              </button>
              <button
                onClick={() => navigate('/bookings')}
                className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                View My Bookings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Hold Banner */}
      {activeHold && (
        <div className="mb-6">
          <HoldCountdownBanner
            holdExpiresAt={activeHold.holdExpiresAt}
            onExpired={() => {
              setActiveHold(null);
              setShowCheckout(false);
              setError('Your 5-minute seat hold expired and seats were released.');
              fetchSeats();
            }}
          />
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/50 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}
      {statusMessage && (
        <div className="mb-4 rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-3.5 text-sm text-indigo-200">
          {statusMessage}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Seat Map Area */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 lg:col-span-2">
          {/* Section Selector Tabs */}
          <div className="mb-4 flex flex-wrap gap-2">
            {availability?.sectionsList?.map((sec) => (
              <button
                key={sec.section}
                onClick={() => {
                  setSelectedSection(sec.section);
                  setPage(1);
                }}
                className={`rounded-xl border px-3.5 py-2 text-left text-xs transition ${
                  selectedSection === sec.section
                    ? 'border-indigo-500 bg-indigo-600/20 text-white'
                    : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="font-bold">{sec.section}</div>
                <div className="text-[11px] text-slate-400">
                  {sec.category} · ₹{sec.price} · {sec.available} free
                </div>
              </button>
            ))}
          </div>

          {/* Stage Indicator */}
          <div className="mb-6 rounded-xl border border-indigo-500/30 bg-gradient-to-r from-indigo-950 via-purple-950 to-indigo-950 py-2 text-center text-xs font-bold uppercase tracking-[0.3em] text-indigo-300">
            Stage / Main Arena
          </div>

          {/* Legend */}
          <div className="mb-5 flex flex-wrap items-center gap-4 text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded bg-emerald-600/30 border border-emerald-500" /> Available
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded bg-indigo-600 border border-indigo-400" /> Selected
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded bg-amber-600/40 border border-amber-500" /> Held
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded bg-slate-800 border border-slate-700" /> Booked
            </span>
          </div>

          {/* Interactive Seat Grid */}
          <div className="space-y-2 overflow-x-auto pb-2">
            {seatsByRow.map(([rowLabel, rowSeats]) => (
              <div key={rowLabel} className="flex items-center gap-2">
                <span className="w-8 shrink-0 text-right font-mono text-xs font-bold text-slate-500">
                  {rowLabel}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {rowSeats.map((seat) => {
                    const isSelected = selectedSeatIds.includes(seat._id);
                    const isMineHeld =
                      seat.status === 'HELD' &&
                      user &&
                      String(seat.heldBy) === String(user._id);

                    let cls =
                      'border-emerald-500/50 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-600 hover:text-white cursor-pointer';
                    if (isSelected) {
                      cls = 'border-indigo-400 bg-indigo-600 text-white shadow shadow-indigo-500/40 cursor-pointer';
                    } else if (seat.status === 'BOOKED') {
                      cls = 'border-slate-800 bg-slate-800/80 text-slate-600 cursor-not-allowed';
                    } else if (seat.status === 'HELD') {
                      cls = isMineHeld
                        ? 'border-amber-400 bg-amber-600 text-white cursor-not-allowed'
                        : 'border-amber-500/40 bg-amber-950/40 text-amber-400/60 cursor-not-allowed';
                    }

                    return (
                      <button
                        key={seat._id}
                        type="button"
                        disabled={seat.status !== 'AVAILABLE' || Boolean(activeHold)}
                        onClick={() => toggleSeat(seat)}
                        title={`${seat.seatNumber} (${seat.category}) - ₹${seat.price} [${seat.status}]`}
                        className={`h-7 min-w-[2.1rem] rounded border px-1 font-mono text-[10px] font-semibold transition ${cls}`}
                      >
                        {seat.column}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Pagination for large stadium sections */}
          {pagination.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-xs text-slate-400">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} seats in section)
              </span>
              <div className="flex gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded-lg border border-slate-700 px-3 py-1 disabled:opacity-40"
                >
                  Prev
                </button>
                <button
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-slate-700 px-3 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Booking Panel */}
        <div className="h-fit rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h3 className="text-lg font-bold text-white">Booking Summary</h3>

          {activeHold ? (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
                <p className="text-xs text-slate-400">Held Reference</p>
                <p className="font-mono font-bold text-indigo-300">{activeHold.bookingReference}</p>
                <div className="mt-3 space-y-1 text-xs text-slate-300">
                  {activeHold.seatSnapshot?.map((s) => (
                    <div key={s.seatId} className="flex justify-between">
                      <span>
                        {s.seatNumber} ({s.category})
                      </span>
                      <span>₹{s.price}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 border-t border-slate-800 pt-2 text-xs text-slate-400">
                  <div className="flex justify-between">
                    <span>Service Fee</span>
                    <span>₹{activeHold.serviceFee}</span>
                  </div>
                  <div className="mt-1 flex justify-between text-sm font-bold text-white">
                    <span>Total</span>
                    <span className="text-emerald-400">₹{activeHold.totalAmount}</span>
                  </div>
                </div>
              </div>

              <button
                onClick={handleProceedToPayment}
                disabled={actionLoading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <CreditCard className="h-4 w-4" />
                Proceed to Razorpay Checkout
              </button>

              <button
                onClick={handleReleaseHold}
                disabled={actionLoading}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Release Seat Hold
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {selectedSeatsObjects.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                  Click green available seats on the map to select up to{' '}
                  {platformConfig?.maxSeatsPerBooking || 6} seats.
                </p>
              ) : (
                <>
                  <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
                    {selectedSeatsObjects.map((s) => (
                      <div key={s._id} className="flex items-center justify-between text-slate-200">
                        <span>
                          {s.seatNumber} · <span className="text-indigo-400">{s.category}</span>
                        </span>
                        <span className="font-semibold">₹{s.price}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between text-sm font-bold text-white">
                    <span>Estimated Subtotal</span>
                    <span>₹{subtotal.toLocaleString()}</span>
                  </div>
                  <button
                    onClick={handleHoldSeats}
                    disabled={actionLoading}
                    className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {actionLoading
                      ? 'Acquiring Atomic Lock...'
                      : `Hold ${selectedSeatsObjects.length} Seat(s) for 5 Min`}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {showCheckout && activeHold && razorpayOrder && (
        <RazorpayCheckoutModal
          booking={activeHold}
          razorpayOrder={razorpayOrder}
          onClose={() => setShowCheckout(false)}
          onSuccess={(confirmPayload) => {
            setShowCheckout(false);
            setActiveHold(null);
            setRazorpayOrder(null);
            setConfirmedData(confirmPayload);
            fetchSeats();
            fetchConcertAndAvailability();
          }}
          onFailure={() => {
            setShowCheckout(false);
            setActiveHold(null);
            setRazorpayOrder(null);
            fetchSeats();
          }}
        />
      )}
    </div>
  );
}
