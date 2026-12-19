import React, { useState } from 'react';
import { LogOut } from 'lucide-react';

const NAV = [
  { id: 'overview', label: 'Overview', icon: '📊' },
  { id: 'analytics', label: 'Analytics', icon: '📈' },
  { id: 'bookings', label: 'Bookings', icon: '📅' },
  { id: 'services', label: 'Services', icon: '✨' },
  { id: 'customers', label: 'Customers', icon: '👥' },
  { id: 'images', label: 'Website Images', icon: '🖼️' },
  { id: 'payments', label: 'Payments', icon: '💳' },
  { id: 'availability', label: 'Availability', icon: '🕒' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
];

export function AdminLayout({
  children,
  activeSection,
  onNavigate,
  user,
  onLogout,
}: {
  children: React.ReactNode;
  activeSection: string;
  onNavigate: (s: string) => void;
  user: { email: string } | null;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="admin-shell" style={{ fontFamily: 'var(--sb-sans)' }}>
      <header className="admin-mobile-header">
        <div className="admin-mobile-brand">StyledByC</div>
        <button
          className="admin-menu-btn"
          aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={open}
          onClick={() => setOpen((p) => !p)}
        >
          ≡
        </button>
      </header>
      <aside className="admin-sidebar">
        <nav className="admin-sidebar-nav">
          {NAV.map((n) => (
            <button
              key={n.id}
              className={`admin-nav-item ${activeSection === n.id ? 'active' : ''}`}
              onClick={() => onNavigate(n.id)}
            >
              <span className="admin-nav-icon">{n.icon}</span>
              <span>{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="admin-sidebar-footer">
          <span style={{ fontSize: 13, color: 'var(--sb-grey)' }}>{user?.email}</span>
          <button onClick={onLogout} className="admin-signout-btn">
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>

      <main id="content" className="admin-content">
        {children}
      </main>

      {open && (
        <div className="admin-drawer-overlay" onClick={() => setOpen(false)}>
          <div className="admin-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="admin-drawer-brand">StyledByC</div>
            {NAV.map((n) => (
              <button
                key={n.id}
                className={`admin-nav-item ${activeSection === n.id ? 'active' : ''}`}
                onClick={() => {
                  onNavigate(n.id);
                  setOpen(false);
                }}
              >
                <span className="admin-nav-icon">{n.icon}</span>
                <span>{n.label}</span>
              </button>
            ))}
            <div style={{ marginTop: 'auto', padding: 16 }}>
              <button
                onClick={onLogout}
                className="btn btn-secondary admin-close"
                style={{ width: '100%' }}
              >
                <LogOut size={14} /> Sign out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminLayout;
