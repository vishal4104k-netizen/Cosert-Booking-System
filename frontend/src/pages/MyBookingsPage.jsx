import React, { useEffect, useState, useCallback } from 'react';
import { Download, XCircle, Ticket, CreditCard, RefreshCw } from 'lucide-react';
import api from '../api/client';
import RazorpayCheckoutModal from '../components/RazorpayCheckoutModal';

const STATUS_BADGES = {
  CONFIRMED: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  PENDING: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  EXPIRED: 'bg-slate-700/40 text-slate-400 border-slate-700',
  CANCELLED: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
  PAYMENT_FAILED: 'bg-rose-500/20 text-rose-300 border-rose-500/30'
};

export default function MyBookingsPage() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTickets, setActiveTickets] = useState(null);
  const [checkoutState, setCheckoutState] = useState(null);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/bookings/my');
      setBookings(data.data.bookings || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  const handleDownloadPdf = async (booking) => {
    try {
      const response = await api.get(`/bookings/${booking._id}/tickets/download`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `SonicPass-${booking.bookingReference}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleViewTickets = async (booking) => {
    try {
      const { data } = await api.get(`/bookings/${booking._id}/tickets`);
      setActiveTickets({ booking, tickets: data.data.tickets || [] });
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCancel = async (booking) => {
    if (!window.confirm(`Cancel booking ${booking.bookingReference} and initiate refund?`)) return;
    setError('');
    try {
      await api.post(`/bookings/${booking._id}/cancel`, {
        reason: 'Cancelled by customer from booking history'
      });
      await loadBookings();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleResumePayment = async (booking) => {
    setError('');
    try {
      const { data } = await api.post('/payments/create-order', { bookingId: booking._id });
      setCheckoutState({ booking, razorpayOrder: data.data.razorpayOrder });
    } catch (err) {
      setError(err.message);
      loadBookings();
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">My Bookings & E-Tickets</h1>
          <p className="text-sm text-slate-400">
            Download verified QR passes, resume pending holds, or cancel eligible tickets.
          </p>
        </div>
        <button
          onClick={loadBookings}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/50 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-36 animate-pulse rounded-2xl border border-slate-800 bg-slate-900" />
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-12 text-center text-slate-400">
          You have not booked any concert seats yet.
        </div>
      ) : (
        <div className="space-y-4">
          {bookings.map((b) => (
            <div
              key={b._id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 md:flex-row md:items-center"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-sm font-bold text-indigo-300">
                    {b.bookingReference}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      STATUS_BADGES[b.status] || ''
                    }`}
                  >
                    {b.status}
                  </span>
                  {b.paymentId?.status === 'REFUNDED' && (
                    <span className="rounded-full bg-cyan-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                      REFUNDED ({b.paymentId.refundId})
                    </span>
                  )}
                </div>

                <h3 className="mt-2 text-lg font-bold text-white">
                  {b.concertId?.title || 'Concert'}
                </h3>
                <p className="text-xs text-slate-400">
                  {b.concertId?.venue}, {b.concertId?.city} ·{' '}
                  {b.concertId?.eventDate && new Date(b.concertId.eventDate).toLocaleString()}
                </p>

                <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-300">
                  {b.seatSnapshot?.map((s) => (
                    <span
                      key={s.seatId}
                      className="rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 font-mono"
                    >
                      {s.seatNumber} ({s.category})
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col items-start gap-3 md:items-end">
                <div className="text-right">
                  <span className="text-xs text-slate-400">Total Amount</span>
                  <p className="text-xl font-bold text-white">₹{b.totalAmount}</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {b.status === 'PENDING' && new Date(b.holdExpiresAt) > new Date() && (
                    <button
                      onClick={() => handleResumePayment(b)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      <CreditCard className="h-3.5 w-3.5" /> Pay Now
                    </button>
                  )}

                  {b.status === 'CONFIRMED' && (
                    <>
                      <button
                        onClick={() => handleViewTickets(b)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        <Ticket className="h-3.5 w-3.5" /> View Tickets
                      </button>
                      <button
                        onClick={() => handleDownloadPdf(b)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                      >
                        <Download className="h-3.5 w-3.5" /> Download PDF
                      </button>
                      <button
                        onClick={() => handleCancel(b)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-950/60"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Ticket Viewer Modal */}
      {activeTickets && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
          <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">
                Tickets · {activeTickets.booking.bookingReference}
              </h3>
              <button
                onClick={() => setActiveTickets(null)}
                className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800"
              >
                ✕
              </button>
            </div>
            <div className="space-y-3">
              {activeTickets.tickets.map((t) => (
                <div
                  key={t._id}
                  className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-indigo-300">{t.ticketCode}</span>
                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                      {t.status}
                    </span>
                  </div>
                  <p className="mt-2 text-slate-200">
                    Seat: <span className="font-bold">{t.seatNumber}</span> ({t.category}) · Section{' '}
                    {t.section}, Row {t.row}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Price: ₹{t.price}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {checkoutState && (
        <RazorpayCheckoutModal
          booking={checkoutState.booking}
          razorpayOrder={checkoutState.razorpayOrder}
          onClose={() => setCheckoutState(null)}
          onSuccess={() => {
            setCheckoutState(null);
            loadBookings();
          }}
          onFailure={() => {
            setCheckoutState(null);
            loadBookings();
          }}
        />
      )}
    </div>
  );
}
