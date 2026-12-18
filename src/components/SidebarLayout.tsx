import React, { useState } from 'react';
import {
  LayoutDashboard,
  ClipboardList,
  PlusCircle,
  Boxes,
  Clock,
  SlidersHorizontal,
  Bell,
  Receipt,
  History,
  ShoppingCart,
  UserCircle,
  LogOut,
  Menu,
  X,
  Building2,
  Calendar,
  Mic,
  Mail,
  ShieldCheck,
  BarChart3,
  LogIn,
  UserPlus,
  Copy,
  Check,
  Link2
} from 'lucide-react';
import { AppUser, EmailSystemStatus, HouseholdInfo } from '../types';
import { buildMemberInviteLink } from '../utils/shareLink';
import { getRoleDisplayLabel, isBusinessOwner } from '../utils/roles';
import managerAvatarFallback from '../assets/images/business_manager_avatar_1797605563828.jpg';

export interface SidebarLayoutProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  user: AppUser;
  household?: HouseholdInfo | null;
  unreadNotificationsCount: number;
  currentDate: string;
  onChangeDate: (date: string) => void;
  onOpenVoiceAssistant: () => void;
  onLogout: () => void;
  emailSystemStatus?: EmailSystemStatus;
  children: React.ReactNode;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  badge?: number;
  iconBg: string;
  iconColor: string;
}

export const SidebarLayout: React.FC<SidebarLayoutProps> = ({
  currentTab,
  setCurrentTab,
  user,
  household,
  unreadNotificationsCount,
  currentDate,
  onChangeDate,
  onOpenVoiceAssistant,
  onLogout,
  emailSystemStatus,
  children
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const businessName = household?.name || user.householdName || 'Business Workspace';
  const businessType = household?.businessType || user.businessType || 'Shop';
  const roleLabel = getRoleDisplayLabel(user.memberRole);

  const handleCopyInvite = async () => {
    if (!user.inviteCode) return;
    try {
      await navigator.clipboard.writeText(user.inviteCode);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyPhoneLink = async () => {
    if (!user.inviteCode) return;
    const link = buildMemberInviteLink(user.inviteCode);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const primaryNav: NavItem[] = [
    {
      id: 'dashboard',
      label: 'Business Dashboard',
      icon: LayoutDashboard,
      iconBg: 'bg-emerald-100',
      iconColor: 'text-emerald-700'
    },
    {
      id: 'master',
      label: 'Product Catalog',
      icon: ClipboardList,
      iconBg: 'bg-teal-100',
      iconColor: 'text-teal-700'
    },
    {
      id: 'add_grocery',
      label: 'Add Packaged Product',
      icon: PlusCircle,
      iconBg: 'bg-lime-100',
      iconColor: 'text-lime-700'
    },
    {
      id: 'inventory',
      label: 'Inventory Management',
      icon: Boxes,
      iconBg: 'bg-sky-100',
      iconColor: 'text-sky-700'
    },
    {
      id: 'expiry',
      label: 'Expiry Management',
      icon: Clock,
      iconBg: 'bg-amber-100',
      iconColor: 'text-amber-700'
    },
    {
      id: 'quantity',
      label: 'Stock & Quantity',
      icon: SlidersHorizontal,
      iconBg: 'bg-indigo-100',
      iconColor: 'text-indigo-700'
    },
    {
      id: 'notifications',
      label: 'Alerts & Emails',
      icon: Bell,
      badge: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
      iconBg: 'bg-rose-100',
      iconColor: 'text-rose-700'
    }
  ];

  const secondaryNav: NavItem[] = [
    {
      id: 'purchase_history',
      label: 'Purchase & Suppliers',
      icon: Receipt,
      iconBg: 'bg-cyan-100',
      iconColor: 'text-cyan-700'
    },
    {
      id: 'consumption_history',
      label: 'Stock Movement Log',
      icon: History,
      iconBg: 'bg-emerald-100',
      iconColor: 'text-emerald-700'
    },
    {
      id: 'waste',
      label: 'Business Reports',
      icon: BarChart3,
      iconBg: 'bg-violet-100',
      iconColor: 'text-violet-700'
    },
    {
      id: 'shopping',
      label: 'Procurement / Reorder',
      icon: ShoppingCart,
      iconBg: 'bg-fuchsia-100',
      iconColor: 'text-fuchsia-700'
    },
    {
      id: 'profile',
      label: 'Business & Staff',
      icon: UserCircle,
      iconBg: 'bg-sky-100',
      iconColor: 'text-sky-700'
    },
    {
      id: 'login_page',
      label: 'Switch Account',
      icon: LogIn,
      iconBg: 'bg-amber-100',
      iconColor: 'text-amber-700'
    },
    {
      id: 'register_page',
      label: 'Register Staff',
      icon: UserPlus,
      iconBg: 'bg-teal-100',
      iconColor: 'text-teal-700'
    }
  ];

  const handleNavClick = (id: string) => {
    setCurrentTab(id);
    setMobileOpen(false);
  };

  const renderNavSection = (title: string, items: NavItem[]) => (
    <div className="space-y-1">
      <div className="px-3 pt-2 pb-1 text-[11px] font-bold tracking-wide text-slate-500">
        {title}
      </div>
      {items.map(item => {
        const Icon = item.icon;
        const active = currentTab === item.id;
        return (
          <button
            key={item.id}
            onClick={() => handleNavClick(item.id)}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium transition-all duration-150 cursor-pointer ${
              active
                ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-600 text-white font-semibold shadow-sm'
                : 'text-slate-700 hover:bg-emerald-50/80 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                  active ? 'bg-white/20 text-white' : `${item.iconBg} ${item.iconColor}`
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </span>
              <span className="truncate">{item.label}</span>
            </span>
            {item.badge !== undefined && (
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                  active ? 'bg-amber-300 text-slate-950' : 'bg-rose-600 text-white'
                }`}
              >
                {item.badge > 99 ? '99+' : item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white/95 backdrop-blur-md border-r border-emerald-200/70">
      <div className="h-1 w-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 shrink-0" />

      {/* Business Brand Header */}
      <div className="px-4 py-3.5 border-b border-emerald-100 bg-gradient-to-r from-emerald-50/70 via-teal-50/50 to-amber-50/40 flex items-center justify-between">
        <button
          onClick={() => handleNavClick('dashboard')}
          className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-600 via-teal-600 to-sky-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-slate-900 leading-tight truncate">
              FreshKeep
            </div>
            <div className="text-[11px] font-semibold text-teal-700 leading-tight truncate">
              {businessName} · {businessType}
            </div>
          </div>
        </button>

        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Staff Invite Code Quick-Share Bar */}
      {user.inviteCode && isBusinessOwner(user.memberRole) && (
        <div className="mx-3 mt-3 px-3 py-2 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold text-emerald-700 uppercase tracking-wide">
                Staff Invite Code
              </div>
              <div className="font-mono text-xs font-bold text-slate-900 truncate">
                {user.inviteCode}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-200 text-[10px] font-semibold text-emerald-800 cursor-pointer shrink-0"
              title="Copy staff invitation code"
            >
              {copiedInvite ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedInvite ? 'Copied' : 'Code'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={handleCopyPhoneLink}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-semibold cursor-pointer transition-colors"
            title="Copy shareable invite link for staff devices"
          >
            {copiedLink ? <Check className="w-3 h-3" /> : <Link2 className="w-3 h-3" />}
            <span>{copiedLink ? 'Staff Link Copied!' : 'Copy Staff Invite Link'}</span>
          </button>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {renderNavSection('Inventory Operations', primaryNav)}
        {renderNavSection('Reports & Administration', secondaryNav)}
      </nav>

      {/* Bottom User Card */}
      <div className="p-3 border-t border-emerald-100 bg-gradient-to-br from-emerald-50/70 via-teal-50/40 to-amber-50/50 space-y-2">
        <button
          onClick={() => handleNavClick('profile')}
          className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-white/80 transition-colors text-left cursor-pointer"
        >
          <img
            src={user.avatar || managerAvatarFallback}
            alt={user.name}
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-full object-cover border-2 border-emerald-300 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-900 truncate">{user.name}</span>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 shrink-0">
                {roleLabel}
              </span>
            </div>
            <div className="text-[10px] text-slate-500 truncate">{user.email}</div>
          </div>
        </button>

        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 text-rose-500" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  const backendEmailReady = Boolean(emailSystemStatus?.configured);

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50/75 via-sky-50/30 to-amber-50/55 flex text-slate-800 font-sans">
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen z-30">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-68 max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white/85 backdrop-blur-md border-b border-emerald-200/70">
          <div className="h-1 w-full bg-gradient-to-r from-emerald-500 via-teal-400 via-amber-400 to-rose-500 lg:hidden" />
          <div className="px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                aria-label="Open navigation menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-600 truncate">
                <span className="font-bold text-emerald-800 truncate">{businessName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-slate-700">{businessType}</span>
                <span aria-hidden="true">·</span>
                <span className="text-teal-700 font-semibold">{roleLabel}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <button
                onClick={() => setCurrentTab('notifications')}
                className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 border text-xs font-semibold rounded-xl cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  backendEmailReady
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
                }`}
                title="View alert preferences & backend notification sender status"
              >
                {backendEmailReady ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Mail className="w-3.5 h-3.5 text-amber-700" />
                )}
                <span>
                  {user.emailNotificationsEnabled === false
                    ? 'Email Alerts Paused'
                    : backendEmailReady
                    ? 'Alerts Active'
                    : 'Mail Not Connected'}
                </span>
              </button>

              <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-sky-50/80 border border-sky-200 rounded-xl text-xs">
                <Calendar className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                <span className="text-[11px] text-sky-900 font-semibold hidden md:inline whitespace-nowrap">
                  Audit Date:
                </span>
                <input
                  type="date"
                  value={currentDate}
                  onChange={e => e.target.value && onChangeDate(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer tabular-nums"
                  title="Active reference date used for expiry calculations"
                />
              </div>

              <button
                onClick={() => setCurrentTab('add_grocery')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-semibold rounded-xl shadow-xs transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>Add Product</span>
              </button>

              <button
                onClick={() => setCurrentTab('notifications')}
                className="relative p-2 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700 transition-colors cursor-pointer"
                title="Notifications & Email Preferences"
              >
                <Bell className="w-4 h-4" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums shadow-xs">
                    {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                  </span>
                )}
              </button>

              <button
                onClick={onOpenVoiceAssistant}
                className="p-2 rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50 hover:from-amber-100 hover:to-orange-100 text-orange-700 transition-colors cursor-pointer"
                title="Voice Assistant"
              >
                <Mic className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6">
          {children}
        </main>

        <footer className="border-t border-emerald-200/70 bg-white/80 backdrop-blur-xs py-3.5 px-6 text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span className="font-semibold text-emerald-900">
            FreshKeep · Packaged Products Inventory &amp; Expiry Management
          </span>
          <span className="text-slate-500">
            {businessName} ({businessType}) · Multi-Staff Workspace
          </span>
        </footer>
      </div>
    </div>
  );
};
