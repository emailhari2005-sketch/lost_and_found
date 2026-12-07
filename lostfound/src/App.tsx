import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Search,
  PlusCircle,
  Map as MapIcon,
  MessageSquare,
  FolderKanban,
  UserCircle,
  ShieldAlert,
  Bell,
  LogOut,
  Menu,
  X,
  ShieldCheck,
} from 'lucide-react';
import { io, type Socket } from 'socket.io-client';

import { apiFetch, getAuthToken, setAuthToken, formatTimeShort } from './lib/api.ts';
import { AuthView } from './components/AuthView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { LostFoundView } from './components/LostFoundView.tsx';
import { ReportItemView } from './components/ReportItemView.tsx';
import { CampusMapView } from './components/CampusMapView.tsx';
import { MessagesView } from './components/MessagesView.tsx';
import { MyReportsView } from './components/MyReportsView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { AdminPanelView } from './components/AdminPanelView.tsx';
import { ItemDetailModal } from './components/ItemDetailModal.tsx';

import type {
  AppNotification,
  CampusItem,
  CampusZone,
  ConversationSummary,
  DepartmentItem,
  ItemType,
  PublicUser,
} from '../shared/types.ts';

interface PublicConfig {
  institution: string;
  campusCenter: { lat: number; lng: number };
  zones: CampusZone[];
  departments: DepartmentItem[];
  settings: {
    allowedEmailDomains: string[];
    requireAdminApprovalForPosts: boolean;
  };
  hasAdmin: boolean;
  adminPasscodeConfigured: boolean;
}

type NavTab =
  | 'dashboard'
  | 'explore'
  | 'report'
  | 'map'
  | 'messages'
  | 'my-reports'
  | 'profile'
  | 'admin';

const PAGE_TITLES: Record<NavTab, string> = {
  dashboard: 'Dashboard',
  explore: 'Lost & Found',
  report: 'Report an Item',
  map: 'Campus Map',
  messages: 'Messages',
  'my-reports': 'My Reports',
  profile: 'Profile',
  admin: 'Admin Panel',
};

export default function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [reportInitialType, setReportInitialType] = useState<ItemType>('lost');
  const [editingItem, setEditingItem] = useState<CampusItem | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const socketRef = useRef<Socket | null>(null);
  const [socketState, setSocketState] = useState<Socket | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await apiFetch<PublicConfig>('/api/config/public');
      setConfig(cfg);
    } catch {
      // ignore transient
    }
  }, []);

  const loadNotificationsAndUnread = useCallback(async () => {
    try {
      const [notifRes, convRes] = await Promise.all([
        apiFetch<{ notifications: AppNotification[] }>('/api/notifications'),
        apiFetch<{ conversations: ConversationSummary[] }>('/api/conversations'),
      ]);
      setNotifications(Array.isArray(notifRes.notifications) ? notifRes.notifications : []);
      const totalUnread = (convRes.conversations || []).reduce(
        (acc, c) => acc + (c.unreadCount || 0),
        0
      );
      setUnreadMessagesCount(totalUnread);
    } catch {
      // ignore if unauthenticated
    }
  }, []);

  // Initial app boot: load config and check existing session cookie
  useEffect(() => {
    let mounted = true;
    async function boot() {
      await loadConfig();
      try {
        const me = await apiFetch<{ user: PublicUser }>('/api/auth/me');
        if (mounted) {
          setUser(me.user);
        }
      } catch {
        // Not signed in yet
      } finally {
        if (mounted) setBootstrapping(false);
      }
    }
    boot();
    return () => {
      mounted = false;
    };
  }, [loadConfig]);

  // Connect Socket.IO when authenticated
  useEffect(() => {
    if (!user) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      setSocketState(null);
      return;
    }

    loadNotificationsAndUnread();

    const token = getAuthToken();
    const sock = io({
      path: '/socket.io',
      withCredentials: true,
      auth: token ? { token } : undefined,
    });

    sock.on('notification:new', (notif: AppNotification) => {
      setNotifications((prev) => {
        if (prev.some((n) => n.id === notif.id)) return prev;
        return [notif, ...prev].slice(0, 40);
      });
      setRefreshSignal((s) => s + 1);
    });

    sock.on('conversation:updated', () => {
      loadNotificationsAndUnread();
    });

    socketRef.current = sock;
    setSocketState(sock);

    return () => {
      sock.disconnect();
      socketRef.current = null;
      setSocketState(null);
    };
  }, [user, loadNotificationsAndUnread]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setNotifications([]);
    setUnreadMessagesCount(0);
    setActiveTab('dashboard');
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await apiFetch('/api/notifications/read', { method: 'PATCH', body: JSON.stringify({}) });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore
    }
  };

  const navigateTo = (tab: string, options?: { reportType?: ItemType }) => {
    const validTabs: NavTab[] = [
      'dashboard',
      'explore',
      'report',
      'map',
      'messages',
      'my-reports',
      'profile',
      'admin',
    ];
    if (validTabs.includes(tab as NavTab)) {
      if (tab === 'report') {
        setEditingItem(null);
        if (options?.reportType) setReportInitialType(options.reportType);
      }
      setActiveTab(tab as NavTab);
      setMobileMenuOpen(false);
    }
  };

  if (bootstrapping || !config) {
    return (
      <div className="min-h-screen bg-[#080B12] flex items-center justify-center text-sm text-[#94A3B8]">
        Loading Sathyabama CampusRecover...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        config={config}
        onAuthenticated={(u) => setUser(u)}
        onConfigReload={loadConfig}
      />
    );
  }

  const unreadNotifs = notifications.filter((n) => !n.read).length;

  // Clean Sidebar with ONLY the 7 requested main options (+ Admin Panel for admins)
  const navItems: { id: NavTab; label: string; icon: typeof LayoutDashboard; badge?: number }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'explore', label: 'Lost & Found', icon: Search },
    { id: 'report', label: 'Report an Item', icon: PlusCircle },
    { id: 'map', label: 'Campus Map', icon: MapIcon },
    { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadMessagesCount },
    { id: 'my-reports', label: 'My Reports', icon: FolderKanban },
    { id: 'profile', label: 'Profile', icon: UserCircle },
  ];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between bg-[#101622] border-r border-white/8 px-4 py-5">
      <div className="space-y-6">
        {/* Institutional Brand */}
        <div className="px-2 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#00D4FF]/12 border border-[#00D4FF]/30 text-[#00D4FF] shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-[#F5F7FA] truncate">
              CampusRecover
            </div>
            <div className="text-[11px] text-[#94A3B8] truncate">
              Sathyabama Institute
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="space-y-1" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#121B2A] text-[#00D4FF] border border-white/10'
                    : 'text-[#94A3B8] hover:text-[#F5F7FA] hover:bg-white/4 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="font-mono text-xs font-semibold text-[#00D4FF] tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}

          {user.role === 'admin' && (
            <div className="pt-3 mt-3 border-t border-white/8">
              <button
                type="button"
                onClick={() => navigateTo('admin')}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'admin'
                    ? 'bg-[#121B2A] text-[#00D4FF] border border-white/10'
                    : 'text-[#94A3B8] hover:text-[#F5F7FA] hover:bg-white/4 border border-transparent'
                }`}
              >
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>Admin Panel</span>
              </button>
            </div>
          )}
        </nav>
      </div>

      {/* Bottom User & Logout */}
      <div className="border-t border-white/8 pt-4 space-y-3">
        <div className="px-2">
          <div className="text-xs font-semibold text-[#F5F7FA] truncate">{user.name}</div>
          <div className="text-[11px] text-[#94A3B8] truncate">{user.department}</div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-[#FF3B5C] hover:bg-[#FF3B5C]/10 transition-colors cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#080B12] text-[#F5F7FA] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 h-full">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Top Header */}
        <header className="sticky top-0 z-30 h-16 bg-[#101622]/95 backdrop-blur border-b border-white/8 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="lg:hidden rounded-lg p-2 text-[#94A3B8] hover:text-[#F5F7FA] hover:bg-white/6 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-[#F5F7FA] truncate">
              {PAGE_TITLES[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Notification Bell + Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative rounded-lg border border-white/10 bg-[#121B2A] p-2 text-[#94A3B8] hover:text-[#F5F7FA] hover:border-[#00D4FF]/40 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF3B5C] px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                    {unreadNotifs}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setNotifOpen(false)}
                  />
                  <div className="absolute right-0 mt-2 w-80 max-w-[90vw] z-40 rounded-xl border border-white/12 bg-[#121B2A] shadow-2xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#F5F7FA]">
                        Notifications
                      </span>
                      {unreadNotifs > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllNotificationsRead}
                          className="text-[11px] text-[#00D4FF] hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-white/6">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[#94A3B8]">
                          No notifications yet.
                        </div>
                      ) : (
                        notifications.slice(0, 12).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              if (n.linkTab === 'messages' && n.linkEntityId) {
                                setActiveConversationId(n.linkEntityId);
                              }
                              navigateTo(n.linkTab);
                            }}
                            className={`w-full text-left px-4 py-3 hover:bg-white/4 cursor-pointer ${
                              n.read ? 'opacity-70' : 'bg-[#00D4FF]/5'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#F5F7FA] truncate">
                                {n.title}
                              </span>
                              <span className="font-mono text-[10px] text-[#94A3B8] tabular-nums shrink-0">
                                {formatTimeShort(n.createdAt)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-[#94A3B8] line-clamp-2">
                              {n.message}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#121B2A] px-3 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#FF3B5C] hover:border-[#FF3B5C]/40 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        {/* Active Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1320px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              onNavigate={navigateTo}
              onOpenItem={(item) => setSelectedItemId(item.id)}
              refreshSignal={refreshSignal}
            />
          )}

          {activeTab === 'explore' && (
            <LostFoundView
              zones={config.zones}
              onOpenItem={(item) => setSelectedItemId(item.id)}
              onReportClick={(type) => navigateTo('report', { reportType: type })}
              refreshSignal={refreshSignal}
            />
          )}

          {activeTab === 'report' && (
            <ReportItemView
              key={editingItem?.id || `new-${reportInitialType}`}
              initialType={reportInitialType}
              zones={config.zones}
              campusCenter={config.campusCenter}
              editingItem={editingItem}
              onCancelEdit={() => {
                setEditingItem(null);
                setActiveTab('my-reports');
              }}
              onSuccess={() => {
                setRefreshSignal((s) => s + 1);
                if (editingItem) {
                  setEditingItem(null);
                  setActiveTab('my-reports');
                }
              }}
              onViewMyReports={() => navigateTo('my-reports')}
            />
          )}

          {activeTab === 'map' && (
            <CampusMapView
              zones={config.zones}
              campusCenter={config.campusCenter}
              onOpenItem={(item) => setSelectedItemId(item.id)}
              refreshSignal={refreshSignal}
            />
          )}

          {activeTab === 'messages' && (
            <MessagesView
              currentUser={user}
              socket={socketState}
              initialConversationId={activeConversationId}
              onUnreadCountChange={loadNotificationsAndUnread}
              onOpenItem={(itemId) => setSelectedItemId(itemId)}
            />
          )}

          {activeTab === 'my-reports' && (
            <MyReportsView
              onOpenItem={(item) => setSelectedItemId(item.id)}
              onEditItem={(item) => {
                setEditingItem(item);
                setActiveTab('report');
              }}
              onReportNew={(type) => navigateTo('report', { reportType: type })}
              onMutated={() => setRefreshSignal((s) => s + 1)}
              refreshSignal={refreshSignal}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              user={user}
              departments={config.departments}
              onUpdated={(updated) => setUser(updated)}
            />
          )}

          {activeTab === 'admin' && user.role === 'admin' && (
            <AdminPanelView
              campusCenter={config.campusCenter}
              onConfigChanged={loadConfig}
              onDataMutated={() => setRefreshSignal((s) => s + 1)}
            />
          )}
        </main>
      </div>

      {/* Item Detail Modal */}
      {selectedItemId && (
        <ItemDetailModal
          itemId={selectedItemId}
          currentUser={user}
          onClose={() => setSelectedItemId(null)}
          onOpenChat={(convId) => {
            setActiveConversationId(convId);
            setActiveTab('messages');
          }}
          onEditItem={(item) => {
            setEditingItem(item);
            setActiveTab('report');
          }}
          onMutated={() => {
            setRefreshSignal((s) => s + 1);
            loadNotificationsAndUnread();
          }}
          onOpenOtherItem={(other) => setSelectedItemId(other.id)}
        />
      )}
    </div>
  );
}
