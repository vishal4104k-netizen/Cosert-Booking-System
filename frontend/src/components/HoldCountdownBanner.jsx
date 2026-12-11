import React, { useEffect, useState } from 'react';
import { Clock, AlertTriangle } from 'lucide-react';

export default function HoldCountdownBanner({ holdExpiresAt, onExpired }) {
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.floor((new Date(holdExpiresAt).getTime() - Date.now()) / 1000))
  );

  useEffect(() => {
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(holdExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
      if (diff === 0 && onExpired) {
        onExpired();
      }
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [holdExpiresAt, onExpired]);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const urgent = secondsLeft <= 60;

  return (
    <div
      className={`flex items-center justify-between rounded-xl border px-4 py-3 ${
        urgent
          ? 'border-rose-500/50 bg-rose-950/50 text-rose-200'
          : 'border-amber-500/40 bg-amber-950/40 text-amber-200'
      }`}
    >
      <div className="flex items-center gap-2.5">
        {urgent ? <AlertTriangle className="h-5 w-5 text-rose-400" /> : <Clock className="h-5 w-5 text-amber-400" />}
        <div>
          <p className="text-sm font-semibold">
            {secondsLeft > 0 ? 'Seats Temporarily Held for You' : 'Seat Hold Expired'}
          </p>
          <p className="text-xs opacity-80">
            Complete Razorpay checkout before the timer expires or seats release automatically.
          </p>
        </div>
      </div>
      <div className="rounded-lg bg-slate-950/80 px-3 py-1.5 font-mono text-lg font-bold tracking-wider">
        {mins}:{secs}
      </div>
    </div>
  );
}
