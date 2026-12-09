import React from 'react';
import { Cpu, LogOut, User as UserIcon, Shield, Layers, CheckSquare, BookOpen, PackageCheck, Receipt } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export type StudentSection = 'requests' | 'loans' | 'fines';

interface NavbarProps {
  currentTab: 'catalogue' | 'student-dashboard' | 'staff-dashboard' | 'admin-dashboard';
  setCurrentTab: (tab: 'catalogue' | 'student-dashboard' | 'staff-dashboard' | 'admin-dashboard', section?: StudentSection) => void;
  studentSection?: StudentSection;
  onOpenAuth: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentTab, setCurrentTab, studentSection = 'requests', onOpenAuth }) => {
  const { user, isAuthenticated, logout } = useAuth();

  return (
    <header style={{
      background: 'var(--dp-color-surface)',
      borderBottom: 'var(--dp-border-hairline) solid var(--dp-color-line)',
      position: 'sticky',
      top: 0,
      zIndex: 50,
      boxShadow: 'var(--shadow-sm)',
    }}>
      <div style={{
        maxWidth: '1320px',
        margin: '0 auto',
        padding: '0.85rem 1.5rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1.5rem',
      }}>
        {/* Brand */}
        <div 
          onClick={() => setCurrentTab(user?.role === 'ADMIN' ? 'admin-dashboard' : 'catalogue')}
          style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }}
        >
          <div style={{
            background: 'var(--dp-color-ink)',
            border: 'var(--dp-border-hairline) solid var(--dp-color-accent)',
            width: '36px',
            height: '36px',
            borderRadius: 'var(--dp-radius-corner)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <Cpu size={20} color="var(--dp-color-accent)" />
          </div>
          <div>
            <div style={{ fontFamily: 'var(--dp-typography-display)', fontSize: '1.25rem', fontWeight: 500, letterSpacing: '-0.01em', color: 'var(--dp-color-ink)' }}>
              SmartLab <span style={{ color: 'var(--dp-color-accent-ink)', fontStyle: 'italic' }}>RMS</span>
            </div>
            <div style={{ fontFamily: 'var(--dp-typography-reading)', fontSize: '11px', color: 'var(--dp-color-ink-muted)', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              ELECTRONICS RESOURCE MANAGEMENT
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {/* Catalogue: shown for guests, students, and faculty; hidden for admins */}
          {(!isAuthenticated || user?.role === 'STUDENT' || user?.role === 'FACULTY') && (
            <button
              id="nav-catalogue"
              onClick={() => setCurrentTab('catalogue')}
              className={`btn ${currentTab === 'catalogue' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
            >
              <Layers size={16} />
              Catalogue
            </button>
          )}

          {/* Student Navigation: shown only for authenticated students */}
          {isAuthenticated && user?.role === 'STUDENT' && (
            <>
              <button
                id="nav-my-requests"
                onClick={() => setCurrentTab('student-dashboard', 'requests')}
                className={`btn ${currentTab === 'student-dashboard' && studentSection === 'requests' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
              >
                <BookOpen size={16} />
                My Requests
              </button>

              <button
                id="nav-my-loans"
                onClick={() => setCurrentTab('student-dashboard', 'loans')}
                className={`btn ${currentTab === 'student-dashboard' && studentSection === 'loans' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
              >
                <PackageCheck size={16} />
                My Loans & Returns
              </button>

              <button
                id="nav-my-fines"
                onClick={() => setCurrentTab('student-dashboard', 'fines')}
                className={`btn ${currentTab === 'student-dashboard' && studentSection === 'fines' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
              >
                <Receipt size={16} />
                My Fines & Disputes
              </button>
            </>
          )}

          {/* Staff Review: shown only for faculty */}
          {isAuthenticated && user?.role === 'FACULTY' && (
            <button
              id="nav-staff-review"
              onClick={() => setCurrentTab('staff-dashboard')}
              className={`btn ${currentTab === 'staff-dashboard' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
            >
              <CheckSquare size={16} />
              Staff Review
            </button>
          )}

          {/* Admin Dashboard: shown only for admin */}
          {isAuthenticated && user?.role === 'ADMIN' && (
            <button
              id="nav-admin-dashboard"
              onClick={() => setCurrentTab('admin-dashboard')}
              className={`btn ${currentTab === 'admin-dashboard' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
            >
              <Shield size={16} />
              Admin Dashboard
            </button>
          )}
        </nav>

        {/* User Identity & Auth Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          {isAuthenticated && user ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
              <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-main)' }}>
                    {user.first_name ? `${user.first_name} ${user.last_name || ''}` : user.username}
                  </span>
                  <span className={`badge ${
                    user.role === 'ADMIN' ? 'badge-admin' : user.role === 'FACULTY' ? 'badge-faculty' : 'badge-student'
                  }`}>
                    {user.role === 'ADMIN' && <Shield size={10} />}
                    {user.role}
                  </span>
                </div>
                {user.institutional_id && (
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                    ID: {user.institutional_id}
                  </span>
                )}
              </div>

              <button
                onClick={logout}
                className="btn btn-ghost"
                title="Sign out"
                style={{ padding: '0.5rem', borderRadius: 'var(--radius-sm)' }}
              >
                <LogOut size={18} />
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="btn btn-primary"
              style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem' }}
            >
              <UserIcon size={16} />
              Sign In / Register
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
