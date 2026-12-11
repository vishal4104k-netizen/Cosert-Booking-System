import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Ticket, Shield, Crown, LogOut, User, Calendar } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const navLinkClass = (path) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium transition ${
      location.pathname === path
        ? 'bg-indigo-600 text-white'
        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
    }`;

  return (
    <nav className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 shadow-lg shadow-indigo-500/20">
            <Ticket className="h-5 w-5 text-white" />
          </div>
          <div>
            <span className="text-lg font-bold tracking-tight text-white">SonicPass</span>
            <span className="ml-2 hidden rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-300 sm:inline">
              Live Seat Engine
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link to="/" className={navLinkClass('/')}>
            Concerts
          </Link>

          {user && (
            <Link to="/bookings" className={navLinkClass('/bookings')}>
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4" />
                <span className="hidden sm:inline">My Bookings</span>
              </span>
            </Link>
          )}

          {user && (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') && (
            <Link to="/admin" className={navLinkClass('/admin')}>
              <span className="inline-flex items-center gap-1.5">
                <Shield className="h-4 w-4" />
                <span>Admin</span>
              </span>
            </Link>
          )}

          {user && user.role === 'SUPER_ADMIN' && (
            <Link to="/super-admin" className={navLinkClass('/super-admin')}>
              <span className="inline-flex items-center gap-1.5">
                <Crown className="h-4 w-4 text-amber-400" />
                <span>Super Admin</span>
              </span>
            </Link>
          )}

          {user ? (
            <div className="ml-2 flex items-center gap-3 border-l border-slate-800 pl-3">
              <div className="hidden text-right md:block">
                <p className="text-xs font-semibold text-white">{user.name}</p>
                <p className="text-[11px] text-indigo-400">{user.role}</p>
              </div>
              <button
                onClick={handleLogout}
                title="Sign out"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-600 hover:bg-slate-800 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          ) : (
            <div className="ml-2 flex items-center gap-2">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-sm font-medium text-slate-200 hover:bg-slate-800"
              >
                <User className="h-4 w-4" />
                Login
              </Link>
              <Link
                to="/register"
                className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-indigo-500"
              >
                Sign Up
              </Link>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
