import React, { useState } from 'react';
import {
  User,
  Users,
  Bell,
  Download,
  Upload,
  RotateCcw,
  Check,
  Shield,
  Home,
  UtensilsCrossed,
  X
} from 'lucide-react';
import { AppUser } from '../types';
import { DEMO_PROFILES } from '../data/mockData';

interface UserProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: AppUser;
  onUpdateUser: (user: AppUser) => void;
  onResetData: () => void;
  onExportData: () => void;
  onImportData: (jsonStr: string) => boolean;
  onLogout?: () => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  onUpdateUser,
  onResetData,
  onExportData,
  onImportData,
  onLogout
}) => {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [householdSize, setHouseholdSize] = useState(user.householdSize);
  const [role, setRole] = useState(user.role);
  const [currency, setCurrency] = useState(user.currency);
  const [warningDays, setWarningDays] = useState(user.expiryWarningDays);
  const [notifyOnDay, setNotifyOnDay] = useState(user.notifyOnDayOfExpiry);
  const [importStatus, setImportStatus] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateUser({
      ...user,
      name,
      email,
      householdSize,
      role,
      currency,
      expiryWarningDays: warningDays,
      notifyOnDayOfExpiry: notifyOnDay
    });
    onClose();
  };

  const handleSelectDemoProfile = (profile: AppUser) => {
    setName(profile.name);
    setEmail(profile.email);
    setHouseholdSize(profile.householdSize);
    setRole(profile.role);
    setCurrency(profile.currency);
    setWarningDays(profile.expiryWarningDays);
    setNotifyOnDay(profile.notifyOnDayOfExpiry);
    onUpdateUser(profile);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = event => {
      const text = event.target?.result as string;
      const success = onImportData(text);
      if (success) {
        setImportStatus('Backup data successfully restored!');
        setTimeout(() => setImportStatus(null), 3000);
      } else {
        alert('Invalid JSON backup file format.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl p-6 sm:p-7 border border-slate-200 animate-in fade-in zoom-in-95 my-8">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <User className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 text-base">
                User Profile &amp; Settings
              </h3>
              <p className="text-xs text-slate-500">
                Module 1: User management &amp; notification preferences
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Demo Persona Quick Switcher */}
        <div className="py-3 border-b border-slate-100">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
            Switch Demo Account / Persona:
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {DEMO_PROFILES.map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectDemoProfile(p)}
                className={`p-2 rounded-xl text-left border text-xs transition-all ${
                  user.email === p.email
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-bold ring-1 ring-emerald-500'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <p className="truncate font-semibold">{p.name.split(' ')[0]}</p>
                <p className="text-[10px] text-slate-500 font-normal capitalize">
                  {p.role}
                </p>
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSave} className="py-4 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Business Type</label>
              <select
                value={role}
                onChange={e => setRole(e.target.value as AppUser['role'])}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-hidden bg-white"
              >
                <option value="Shop">Shop / Retail Store</option>
                <option value="Supermarket">Supermarket</option>
                <option value="Hotel">Hotel</option>
                <option value="Restaurant">Restaurant / Cafe</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Staff Seat Limit</label>
              <input
                type="number"
                min="1"
                value={householdSize}
                onChange={e => setHouseholdSize(parseInt(e.target.value) || 1)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Currency</label>
              <select
                value={currency}
                onChange={e => setCurrency(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-hidden bg-white"
              >
                <option value="₹">₹ (INR Rupee)</option>
                <option value="$">$ (USD Dollar)</option>
                <option value="€">€ (Euro)</option>
                <option value="£">£ (Pound)</option>
              </select>
            </div>
          </div>

          {/* Notification Threshold Configuration */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
            <span className="font-bold text-slate-800 flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-emerald-600" />
              <span>Expiry Alert Trigger Settings</span>
            </span>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Send &quot;Expiring Soon&quot; warning:</span>
              <div className="flex items-center gap-1">
                {[1, 7, 15, 30].map(d => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setWarningDays(d)}
                    className={`px-2.5 py-1 rounded-lg font-bold text-xs ${
                      warningDays === d
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {d}d before
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Backup / Export / Reset Controls */}
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onExportData}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold flex items-center gap-1"
                title="Download JSON state backup"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Backup JSON</span>
              </button>

              <label className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold flex items-center gap-1 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Restore</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => {
                if (confirm('Reset all business inventory items and stock records to packaged defaults?')) {
                  onResetData();
                  onClose();
                }
              }}
              className="text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Data</span>
            </button>
          </div>

          {importStatus && (
            <p className="text-xs text-emerald-700 font-bold bg-emerald-50 p-2 rounded-lg text-center">
              {importStatus}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
            {onLogout ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
                className="text-xs text-rose-600 hover:text-rose-700 font-semibold px-2 py-1 rounded hover:bg-rose-50 cursor-pointer"
              >
                Log Out
              </button>
            ) : <div />}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-medium text-xs sm:text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 shadow-md shadow-emerald-600/20 text-xs sm:text-sm cursor-pointer"
              >
                Save Preferences
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
