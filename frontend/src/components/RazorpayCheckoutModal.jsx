import React, { useState } from 'react';
import { CreditCard, ShieldCheck, XCircle, Loader2, Lock } from 'lucide-react';
import api from '../api/client';
import HoldCountdownBanner from './HoldCountdownBanner';

export default function RazorpayCheckoutModal({
  booking,
  razorpayOrder,
  onClose,
  onSuccess,
  onFailure
}) {
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');

  const handleSimulatedPay = async (shouldFail = false) => {
    setProcessing(true);
    setError('');
    try {
      if (shouldFail) {
        await api.post('/payments/verify', {
          bookingId: booking._id,
          razorpayOrderId: razorpayOrder.id,
          simulateFailure: true
        });
        return;
      }

      // 1. Obtain test-mode authorization signature
      const authRes = await api.post('/payments/simulate-authorization', {
        razorpayOrderId: razorpayOrder.id
      });
      const { razorpayPaymentId, razorpaySignature } = authRes.data.data;

      // 2. Verify signature & confirm booking atomically inside MongoDB transaction
      const verifyRes = await api.post('/payments/verify', {
        bookingId: booking._id,
        razorpayOrderId: razorpayOrder.id,
        razorpayPaymentId,
        razorpaySignature
      });

      onSuccess(verifyRes.data.data);
    } catch (err) {
      setError(err.message);
      if (shouldFail && onFailure) {
        onFailure(err.message);
      }
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-indigo-950/60 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <CreditCard className="h-5 w-5 text-indigo-400" />
            <div>
              <h3 className="font-bold text-white">Razorpay Test Checkout</h3>
              <p className="text-xs text-indigo-300">Order ID: {razorpayOrder.id}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={processing}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        <div className="space-y-4 p-6">
          <HoldCountdownBanner holdExpiresAt={booking.holdExpiresAt} />

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
            <div className="flex justify-between text-slate-400">
              <span>Booking Reference</span>
              <span className="font-mono text-slate-200">{booking.bookingReference}</span>
            </div>
            <div className="mt-2 flex justify-between text-slate-400">
              <span>Seats ({booking.seatIds?.length})</span>
              <span className="text-slate-200">
                {booking.seatSnapshot?.map((s) => s.seatNumber).join(', ')}
              </span>
            </div>
            <div className="mt-2 flex justify-between text-slate-400">
              <span>Subtotal + Service Fee</span>
              <span className="text-slate-200">
                ₹{booking.subtotalAmount} + ₹{booking.serviceFee}
              </span>
            </div>
            <div className="mt-3 flex justify-between border-t border-slate-800 pt-3 text-base font-bold text-white">
              <span>Total Payable</span>
              <span className="text-emerald-400">₹{booking.totalAmount}</span>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              onClick={() => handleSimulatedPay(false)}
              disabled={processing}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {processing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Complete Payment (Razorpay Test Success)
            </button>

            <button
              onClick={() => handleSimulatedPay(true)}
              disabled={processing}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-2.5 text-xs font-medium text-rose-300 transition hover:bg-rose-950/60 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              Simulate Payment Failure (Releases Seats)
            </button>
          </div>

          <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
            <Lock className="h-3 w-3" />
            HMAC-SHA256 signature verified atomically inside MongoDB transaction
          </p>
        </div>
      </div>
    </div>
  );
}
