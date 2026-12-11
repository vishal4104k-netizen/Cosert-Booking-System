import React, { useEffect, useState, useCallback } from 'react';
import { Crown, Settings, ScrollText, ShieldAlert, Activity, UserPlus } from 'lucide-react';
import api from '../api/client';

export default function SuperAdminDashboardPage() {
  const [tab, setTab] = useState('settings');
  const [settings, setSettings] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [users, setUsers] = useState([]);
  const [sysReport, setSysReport] = useState(null);
  const [newAdmin, setNewAdmin] = useState({ name: '', email: '', password: '', role: 'ADMIN' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [sRes, aRes, uRes, rRes] = await Promise.all([
        api.get('/super-admin/settings'),
        api.get('/super-admin/audit-logs'),
        api.get('/admin/users'),
        api.get('/super-admin/reports/system')
      ]);
      setSettings(sRes.data.data.settings);
      setAuditLogs(aRes.data.data.logs || []);
      setUsers(uRes.data.data.users || []);
      setSysReport(rRes.data.data);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const { data } = await api.patch('/super-admin/settings', {
        seatHoldDurationSeconds: Number(settings.seatHoldDurationSeconds),
        maxSeatsPerBooking: Number(settings.maxSeatsPerBooking),
        cancellationCutoffHours: Number(settings.cancellationCutoffHours),
        serviceFeePercent: Number(settings.serviceFeePercent),
        maintenanceMode: Boolean(settings.maintenanceMode)
      });
      setSettings(data.data.settings);
      setNotice('Platform settings saved and applied immediately.');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateAdmin = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await api.post('/super-admin/admins', newAdmin);
      setNotice(`Admin account created for ${newAdmin.email}`);
      setNewAdmin({ name: '', email: '', password: '', role: 'ADMIN' });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRoleChange = async (userId, role) => {
    setError('');
    try {
      await api.patch(`/super-admin/users/${userId}/role`, { role });
      setNotice('User role updated.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <Crown className="h-7 w-7 text-amber-400" />
        <div>
          <h1 className="text-2xl font-bold text-white">Super Admin Governance & Control</h1>
          <p className="text-sm text-slate-400">
            Manage administrators, role permissions, platform settings, audit trails, and system health.
          </p>
        </div>
      </div>

      {sysReport && (
        <div className="mb-6 grid gap-4 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs text-slate-400">MongoDB Replica Set</p>
            <p className="mt-1 text-lg font-bold text-emerald-400">
              {sysReport.infrastructure.mongoConnected ? 'CONNECTED' : 'DOWN'}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs text-slate-400">Redis Lock Cluster</p>
            <p className="mt-1 text-lg font-bold text-indigo-400">
              {sysReport.infrastructure.redisConnected ? 'CONNECTED' : 'DEGRADED FALLBACK'}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs text-slate-400">Total Bookings</p>
            <p className="mt-1 text-lg font-bold text-white">{sysReport.metrics.totalBookings}</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs text-slate-400">Audit Failures</p>
            <p className="mt-1 text-lg font-bold text-amber-400">{sysReport.metrics.auditFailures}</p>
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

      <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: 'settings', label: 'Platform Settings & RBAC', icon: Settings },
          { id: 'admins', label: 'Manage Admins & Roles', icon: UserPlus },
          { id: 'audit', label: 'Audit Logs', icon: ScrollText },
          { id: 'system', label: 'System Metrics', icon: Activity }
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === t.id
                  ? 'bg-amber-600 text-white'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'settings' && settings && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveSettings}
            className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 text-xs"
          >
            <h3 className="text-base font-bold text-white">Platform Configuration</h3>
            <div>
              <label className="mb-1 block text-slate-400">Seat Hold Duration (seconds)</label>
              <input
                type="number"
                value={settings.seatHoldDurationSeconds}
                onChange={(e) =>
                  setSettings({ ...settings, seatHoldDurationSeconds: e.target.value })
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Max Seats Per Booking</label>
              <input
                type="number"
                value={settings.maxSeatsPerBooking}
                onChange={(e) => setSettings({ ...settings, maxSeatsPerBooking: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Cancellation Cutoff (hours before event)</label>
              <input
                type="number"
                value={settings.cancellationCutoffHours}
                onChange={(e) =>
                  setSettings({ ...settings, cancellationCutoffHours: e.target.value })
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Service Fee (%)</label>
              <input
                type="number"
                step="0.5"
                value={settings.serviceFeePercent}
                onChange={(e) => setSettings({ ...settings, serviceFeePercent: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={settings.maintenanceMode}
                onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })}
              />
              Enable Maintenance Mode (Pause New Holds)
            </label>
            <button className="w-full rounded-xl bg-amber-600 py-2.5 font-semibold text-white hover:bg-amber-500">
              Save Platform Settings
            </button>
          </form>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-xs">
            <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-white">
              <ShieldAlert className="h-4 w-4 text-indigo-400" /> Role Permission Matrix
            </h3>
            <div className="space-y-4">
              {Object.entries(settings.rolePermissions || {}).map(([role, perms]) => (
                <div key={role} className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <p className="font-bold text-indigo-300">{role}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {perms.map((p) => (
                      <span
                        key={p}
                        className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'admins' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleCreateAdmin}
            className="h-fit space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5 text-xs"
          >
            <h3 className="text-base font-bold text-white">Create Administrator</h3>
            <input
              required
              placeholder="Full Name"
              value={newAdmin.name}
              onChange={(e) => setNewAdmin({ ...newAdmin, name: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            />
            <input
              required
              type="email"
              placeholder="Email"
              value={newAdmin.email}
              onChange={(e) => setNewAdmin({ ...newAdmin, email: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            />
            <input
              required
              type="password"
              minLength={6}
              placeholder="Password"
              value={newAdmin.password}
              onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            />
            <select
              value={newAdmin.role}
              onChange={(e) => setNewAdmin({ ...newAdmin, role: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            >
              <option value="ADMIN">ADMIN</option>
              <option value="SUPER_ADMIN">SUPER_ADMIN</option>
            </select>
            <button className="w-full rounded-xl bg-indigo-600 py-2.5 font-semibold text-white">
              Create Admin Account
            </button>
          </form>

          <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900 p-5 text-xs">
            <h3 className="mb-3 text-base font-bold text-white">All Users & Roles</h3>
            {users.map((u) => (
              <div
                key={u._id}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5"
              >
                <div>
                  <p className="font-semibold text-white">{u.name}</p>
                  <p className="text-slate-400">{u.email}</p>
                </div>
                <select
                  value={u.role}
                  onChange={(e) => handleRoleChange(u._id, e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-white"
                >
                  <option value="CUSTOMER">CUSTOMER</option>
                  <option value="ADMIN">ADMIN</option>
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2">Timestamp</th>
                <th className="py-2">Actor</th>
                <th className="py-2">Action</th>
                <th className="py-2">Resource</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {auditLogs.map((log) => (
                <tr key={log._id}>
                  <td className="py-2 text-slate-400">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="py-2">
                    {log.actorEmail} ({log.actorRole})
                  </td>
                  <td className="py-2 font-mono text-indigo-300">{log.action}</td>
                  <td className="py-2">{log.resourceType}</td>
                  <td
                    className={`py-2 font-semibold ${
                      log.status === 'SUCCESS' ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {log.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'system' && sysReport && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-xs">
          <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 text-slate-300">
            {JSON.stringify(sysReport, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
