import React, { useState } from 'react';
import {
  Package,
  LayoutDashboard,
  Boxes,
  BellRing,
  BarChart3,
  ShoppingCart,
  Calendar,
  RotateCcw,
  ChevronDown,
  X,
  ExternalLink,
  Mic,
  LogOut
} from 'lucide-react';
import { AppUser, AppNotification } from '../types';
import { formatDate } from '../utils/expiryCalculator';
import managerAvatarFallback from '../assets/images/business_manager_avatar_1797605563828.jpg';

interface NavbarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  user: AppUser;
  onOpenProfile: () => void;
  notifications: AppNotification[];
  currentDate: string;
  onChangeDate: (date: string) => void;
  onResetData: () => void;
  onOpenVoiceAssistant?: () => void;
  onLogout?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  setCurrentTab,
  user,
  onOpenProfile,
  notifications,
  currentDate,
  onChangeDate,
  onResetData,
  onOpenVoiceAssistant,
  onLogout
}) => {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showDateModal, setShowDateModal] = useState(false);
  const [tempDate, setTempDate] = useState(currentDate);

  const urgentCount = notifications.filter(n => n.type === 'danger' || n.type === 'warning').length;

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'inventory', label: 'Inventory', icon: Boxes },
    {
      id: 'alerts',
      label: 'Alerts',
      icon: BellRing,
      badge: urgentCount > 0 ? urgentCount : undefined
    },
    { id: 'shopping', label: 'Reorder', icon: ShoppingCart },
    { id: 'analytics', label: 'Reports', icon: BarChart3 }
  ];

  const handleAdvanceDays = (days: number) => {
    const d = new Date(currentDate);
    d.setDate(d.getDate() + days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    onChangeDate(`${y}-${m}-${day}`);
    setShowDateModal(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-6">
          {/* Brand */}
          <div
            onClick={() => setCurrentTab('dashboard')}
            className="flex items-center gap-2.5 cursor-pointer select-none shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white shadow-xs">
              <Package className="w-4 h-4" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-bold text-lg tracking-tight text-slate-900">
                Fresh<span className="text-emerald-600">Keep</span>
              </span>
              <span className="text-xs text-slate-400 hidden sm:inline">· Business</span>
            </div>
          </div>

          {/* Desktop Nav Items */}
          <nav className="hidden md:flex items-center gap-1">
            {navItems.map(item => {
              const Icon = item.icon;
              const isActive = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setCurrentTab(item.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-slate-900 text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={`ml-1 text-[10px] font-semibold px-1.5 py-0.2 rounded-full tabular-nums ${
                        isActive ? 'bg-white/20 text-white' : 'bg-rose-500 text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Action Zone */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Simulation Date Selector */}
            <button
              onClick={() => {
                setTempDate(currentDate);
                setShowDateModal(true);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors border border-slate-200/60"
              title="Click to change check date"
            >
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline text-slate-500">Date:</span>
              <span className="font-semibold tabular-nums text-slate-800">{formatDate(currentDate)}</span>
            </button>

            {/* Voice Assistant Trigger */}
            {onOpenVoiceAssistant && (
              <button
                onClick={onOpenVoiceAssistant}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors cursor-pointer"
                title="Open Voice Entry"
              >
                <Mic className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden sm:inline">Voice</span>
              </button>
            )}

            {/* Notifications Popover */}
            <div className="relative">
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                className="relative p-1.5 rounded-md text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Notifications"
              >
                <BellRing className="w-4 h-4" />
                {urgentCount > 0 && (
                  <span className="absolute top-1 right-1 flex h-2 w-2 rounded-full bg-rose-500" />
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 bg-white rounded-xl shadow-lg border border-slate-200 z-50 overflow-hidden">
                  <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="font-semibold text-xs text-slate-800">
                      Alerts & Reminders
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {notifications.length} active
                    </span>
                  </div>

                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-5 text-center text-slate-500 text-xs">
                        No pending packaged product expiry alerts.
                      </div>
                    ) : (
                      notifications.map(n => (
                        <div
                          key={n.id}
                          className="p-3 text-xs hover:bg-slate-50 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`font-semibold ${
                                n.type === 'danger'
                                  ? 'text-rose-700'
                                  : n.type === 'warning'
                                  ? 'text-amber-700'
                                  : 'text-slate-800'
                              }`}
                            >
                              {n.title}
                            </span>
                            <span className="text-[10px] text-slate-400 tabular-nums">
                              {n.date}
                            </span>
                          </div>
                          <p className="text-slate-600 mt-1 leading-relaxed">
                            {n.message}
                          </p>
                          {n.actionLabel && (
                            <button
                              onClick={() => {
                                setShowNotifications(false);
                                if (n.actionView) setCurrentTab(n.actionView);
                              }}
                              className="mt-1.5 text-xs font-medium text-emerald-600 hover:text-emerald-700 flex items-center gap-1 cursor-pointer"
                            >
                              <span>{n.actionLabel}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="p-2 bg-slate-50 border-t border-slate-200 text-center">
                    <button
                      onClick={() => {
                        setShowNotifications(false);
                        setCurrentTab('alerts');
                      }}
                      className="text-xs font-medium text-emerald-600 hover:text-emerald-700 cursor-pointer"
                    >
                      View all alerts →
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* User Profile */}
            <button
              onClick={onOpenProfile}
              className="flex items-center gap-2 p-1 rounded-md hover:bg-slate-100 transition-colors text-left cursor-pointer"
              title="Profile settings"
            >
              <img
                src={user.avatar || managerAvatarFallback}
                alt={user.name}
                className="w-7 h-7 rounded-full object-cover border border-slate-200"
              />
              <span className="text-xs font-medium text-slate-700 hidden sm:inline">
                {user.name.split(' ')[0]}
              </span>
              <ChevronDown className="w-3 h-3 text-slate-400 hidden sm:inline" />
            </button>

            {/* Logout Action */}
            {onLogout && (
              <button
                onClick={onLogout}
                className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-md border border-slate-200/80 hover:border-rose-200 transition-colors cursor-pointer"
                title="Log out back to Sign In"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Log Out</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Horizontal Navigation Tabs */}
        <div className="md:hidden flex items-center gap-1 overflow-x-auto py-2 border-t border-slate-100 scrollbar-none">
          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setCurrentTab(item.id)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span className="text-[10px] bg-rose-500 text-white px-1 rounded-full tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Date Simulation Modal */}
      {showDateModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-xl p-5 border border-slate-200 animate-in fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-600" />
                <h3 className="font-semibold text-slate-900 text-sm">
                  Simulate Calendar Date
                </h3>
              </div>
              <button
                onClick={() => setShowDateModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Simulation Date
                </label>
                <input
                  type="date"
                  value={tempDate}
                  onChange={e => setTempDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-1 focus:ring-emerald-500 focus:outline-hidden"
                />
              </div>

              <div>
                <span className="text-xs text-slate-500 block mb-1.5">
                  Advance by days:
                </span>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => handleAdvanceDays(1)}
                    className="py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-xs font-medium transition-colors cursor-pointer"
                  >
                    +1 Day
                  </button>
                  <button
                    onClick={() => handleAdvanceDays(3)}
                    className="py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-xs font-medium transition-colors cursor-pointer"
                  >
                    +3 Days
                  </button>
                  <button
                    onClick={() => handleAdvanceDays(7)}
                    className="py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-xs font-medium transition-colors cursor-pointer"
                  >
                    +1 Week
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                <button
                  onClick={() => {
                    onChangeDate('2026-10-04');
                    setShowDateModal(false);
                  }}
                  className="text-xs text-emerald-600 hover:underline cursor-pointer"
                >
                  Reset to demo (04 Oct 2026)
                </button>
                <button
                  onClick={onResetData}
                  className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Reset sample items"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Data</span>
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setShowDateModal(false)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onChangeDate(tempDate);
                  setShowDateModal(false);
                }}
                className="px-3 py-1.5 bg-emerald-600 text-white rounded-md text-xs font-medium hover:bg-emerald-700 transition-colors cursor-pointer"
              >
                Apply Date
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
