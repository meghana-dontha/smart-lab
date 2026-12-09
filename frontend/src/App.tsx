import React, { useEffect, useState } from 'react';
import { Shield, Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { CatalogueView } from './components/CatalogueView';
import { StudentDashboard } from './components/StudentDashboard';
import { StaffDashboard } from './components/StaffDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { BorrowRequestModal } from './components/BorrowRequestModal';
import { catalogueApi } from './api/client';
import type { ComponentItem, Lab } from './api/types';
import type { StudentSection } from './components/Navbar';

const MainApp: React.FC = () => {
  const { user, isAuthenticated, isLoading } = useAuth();

  const getInitialTab = (): 'catalogue' | 'student-dashboard' | 'staff-dashboard' | 'admin-dashboard' => {
    let savedRole: string | null = null;
    try {
      const savedUser = localStorage.getItem('smart_lab_user');
      if (savedUser) {
        savedRole = JSON.parse(savedUser)?.role || null;
      }
    } catch {
      // ignore JSON parse errors
    }

    const params = new URLSearchParams(window.location.search);
    const tabParam = (params.get('tab') || window.location.hash.replace('#', '')).toLowerCase();

    // For ADMIN users, prevent landing on or flashing catalogue/staff
    if (savedRole === 'ADMIN') {
      return 'admin-dashboard';
    }

    // For STUDENT users, prevent landing on staff-dashboard or admin-dashboard
    if (savedRole === 'STUDENT') {
      if (tabParam === 'admin' || tabParam === 'admin-dashboard' || tabParam === 'staff' || tabParam === 'staff-dashboard') {
        return 'catalogue';
      }
    }

    // For FACULTY users, prevent landing on admin-dashboard or student-dashboard
    if (savedRole === 'FACULTY') {
      if (tabParam === 'admin' || tabParam === 'admin-dashboard' || tabParam === 'student' || tabParam === 'student-dashboard') {
        return 'staff-dashboard';
      }
    }

    if (tabParam === 'admin' || tabParam === 'admin-dashboard') return 'admin-dashboard';
    if (tabParam === 'staff' || tabParam === 'staff-dashboard') return 'staff-dashboard';
    if (
      tabParam === 'student' ||
      tabParam === 'student-dashboard' ||
      tabParam === 'requests' ||
      tabParam === 'my-requests' ||
      tabParam === 'loans' ||
      tabParam === 'my-loans' ||
      tabParam === 'fines' ||
      tabParam === 'my-fines'
    ) {
      return 'student-dashboard';
    }
    return 'catalogue';
  };

  const getInitialStudentSection = (): StudentSection => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = (params.get('tab') || window.location.hash.replace('#', '')).toLowerCase();
    const sectionParam = params.get('section')?.toLowerCase();

    if (tabParam === 'loans' || tabParam === 'my-loans' || sectionParam === 'loans') return 'loans';
    if (tabParam === 'fines' || tabParam === 'my-fines' || sectionParam === 'fines') return 'fines';
    return 'requests';
  };

  const [currentTab, setCurrentTab] = useState<'catalogue' | 'student-dashboard' | 'staff-dashboard' | 'admin-dashboard'>(getInitialTab);
  const [studentSection, setStudentSection] = useState<StudentSection>(getInitialStudentSection);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [borrowModalOpen, setBorrowModalOpen] = useState(false);

  const [selectedComponent, setSelectedComponent] = useState<ComponentItem | null>(null);
  const [selectedLabId, setSelectedLabId] = useState<number | null>(null);

  const [labs, setLabs] = useState<Lab[]>([]);
  const [allComponents, setAllComponents] = useState<ComponentItem[]>([]);

  // Tab switch with URL sync
  const switchTab = (
    tab: 'catalogue' | 'student-dashboard' | 'staff-dashboard' | 'admin-dashboard',
    section?: StudentSection
  ) => {
    setCurrentTab(tab);
    if (tab === 'student-dashboard' && section) {
      setStudentSection(section);
    }
    const url = new URL(window.location.href);
    if (tab === 'catalogue') {
      url.searchParams.delete('tab');
      url.searchParams.delete('section');
    } else if (tab === 'student-dashboard') {
      const activeSec = section || studentSection;
      url.searchParams.set('tab', activeSec);
      url.searchParams.delete('section');
    } else {
      url.searchParams.set('tab', tab);
      url.searchParams.delete('section');
    }
    window.history.replaceState({}, '', url.toString());
  };

  // Synchronize tab with browser history (back/forward navigation)
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const tabParam = (params.get('tab') || window.location.hash.replace('#', '')).toLowerCase();
      const sectionParam = params.get('section')?.toLowerCase();

      let nextTab: 'catalogue' | 'student-dashboard' | 'staff-dashboard' | 'admin-dashboard' = 'catalogue';
      if (tabParam === 'admin' || tabParam === 'admin-dashboard') {
        nextTab = 'admin-dashboard';
      } else if (tabParam === 'staff' || tabParam === 'staff-dashboard') {
        nextTab = 'staff-dashboard';
      } else if (
        tabParam === 'student' ||
        tabParam === 'student-dashboard' ||
        tabParam === 'requests' ||
        tabParam === 'my-requests' ||
        tabParam === 'loans' ||
        tabParam === 'my-loans' ||
        tabParam === 'fines' ||
        tabParam === 'my-fines'
      ) {
        nextTab = 'student-dashboard';
        if (tabParam === 'loans' || tabParam === 'my-loans' || sectionParam === 'loans') {
          setStudentSection('loans');
        } else if (tabParam === 'fines' || tabParam === 'my-fines' || sectionParam === 'fines') {
          setStudentSection('fines');
        } else {
          setStudentSection('requests');
        }
      } else {
        nextTab = 'catalogue';
      }
      setCurrentTab(nextTab);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Load labs & components on mount for modals (only for non-admin)
  const loadMasterData = async () => {
    try {
      const [labsRes, compRes] = await Promise.all([
        catalogueApi.getLabs(),
        catalogueApi.getComponents(),
      ]);
      setLabs(Array.isArray(labsRes) ? labsRes : labsRes.results);
      setAllComponents(Array.isArray(compRes) ? compRes : compRes.results);
    } catch (err) {
      console.error('Failed to load master data:', err);
    }
  };

  useEffect(() => {
    if (isAuthenticated && user?.role !== 'ADMIN') {
      loadMasterData();
    } else {
      setLabs([]);
      setAllComponents([]);
    }
  }, [isAuthenticated, user?.role]);

  // Ensure role tab validity and synchronize URL without redirect loops
  useEffect(() => {
    if (isLoading) return;

    if (!isAuthenticated) {
      if (currentTab === 'student-dashboard' || currentTab === 'staff-dashboard') {
        switchTab('catalogue');
      }
      // For 'admin-dashboard', keep currentTab so the Admin Access Gate is displayed
      return;
    }

    // Role-based route enforcement
    if (user?.role === 'ADMIN') {
      if (currentTab !== 'admin-dashboard') {
        switchTab('admin-dashboard');
      }
    } else if (user?.role === 'STUDENT') {
      if (currentTab === 'staff-dashboard' || currentTab === 'admin-dashboard') {
        switchTab('catalogue');
      }
    } else if (user?.role === 'FACULTY') {
      if (currentTab === 'admin-dashboard' || currentTab === 'student-dashboard') {
        switchTab('staff-dashboard');
      }
    }
  }, [user, isAuthenticated, isLoading, currentTab]);

  const handleOpenBorrowModal = (component: ComponentItem, labId: number) => {
    if (user?.role === 'ADMIN') return;
    setSelectedComponent(component);
    setSelectedLabId(labId);
    setBorrowModalOpen(true);
  };

  const handleOpenNewBlankRequest = () => {
    if (user?.role === 'ADMIN') return;
    setSelectedComponent(null);
    setSelectedLabId(labs[0]?.id || null);
    setBorrowModalOpen(true);
  };

  return (
    <div className="app-container">
      <Navbar
        currentTab={currentTab}
        setCurrentTab={switchTab}
        studentSection={studentSection}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <main className="main-content">
        {/* Catalogue: Allowed for Guests, Students, and Faculty; forbidden for Admins */}
        {currentTab === 'catalogue' && user?.role !== 'ADMIN' && (
          <CatalogueView
            onRequestItem={handleOpenBorrowModal}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {/* Student Dashboard: Restricted to Students */}
        {currentTab === 'student-dashboard' && isAuthenticated && user?.role === 'STUDENT' && (
          <StudentDashboard
            onOpenNewRequest={handleOpenNewBlankRequest}
            activeSection={studentSection}
            onSectionChange={(section) => switchTab('student-dashboard', section)}
            onNavigateToCatalogue={() => switchTab('catalogue')}
          />
        )}

        {/* Staff Review Dashboard: Restricted to Faculty */}
        {currentTab === 'staff-dashboard' && isAuthenticated && user?.role === 'FACULTY' && (
          <StaffDashboard />
        )}

        {/* Admin Dashboard: Authenticated & Role ADMIN */}
        {currentTab === 'admin-dashboard' && !isLoading && isAuthenticated && user?.role === 'ADMIN' && (
          <AdminDashboard />
        )}

        {/* Admin Dashboard: Auth Loading State */}
        {currentTab === 'admin-dashboard' && isLoading && (
          <div style={{ textAlign: 'center', padding: '6rem 1rem' }}>
            <Loader2 size={36} className="spin" color="var(--accent-cyan)" style={{ margin: '0 auto' }} />
            <p style={{ marginTop: '1rem', color: 'var(--text-muted)', fontSize: '0.925rem' }}>
              Verifying administrative credentials...
            </p>
          </div>
        )}

        {/* Admin Dashboard: Unauthenticated Access Gate */}
        {currentTab === 'admin-dashboard' && !isLoading && !isAuthenticated && (
          <div
            className="glass-panel"
            style={{
              textAlign: 'center',
              padding: '3.5rem 2.5rem',
              maxWidth: '580px',
              margin: '3rem auto',
              borderColor: 'var(--dp-color-line)',
              background: 'var(--dp-color-surface)',
              borderRadius: 'var(--dp-radius-corner)',
            }}
          >
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: 'var(--dp-radius-corner)',
                background: 'rgba(139, 113, 58, 0.08)',
                border: 'var(--dp-border-hairline) solid var(--dp-color-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 1.5rem',
                color: 'var(--dp-color-accent-ink)',
              }}
            >
              <Shield size={28} />
            </div>
            <h2 style={{ fontFamily: 'var(--dp-typography-display)', fontSize: '1.85rem', fontWeight: 400, color: 'var(--dp-color-ink)', marginBottom: '0.75rem' }}>
              Administrator Access Required
            </h2>
            <p style={{ color: 'var(--dp-color-ink-muted)', fontSize: 'var(--dp-typography-supporting)', lineHeight: 'var(--dp-typography-body-leading)', marginBottom: '2rem' }}>
              You have navigated to the Smart Lab Administrative Control Hub. Please sign in with verified laboratory administrator credentials to access inventory and role controls.
            </p>
            <button
              onClick={() => setAuthModalOpen(true)}
              className="btn btn-primary"
              style={{ padding: '0.65rem 2rem' }}
            >
              Sign In as Administrator
            </button>
          </div>
        )}
      </main>

      {/* Light Professional Footer with Centered Closing Statement */}
      <footer style={{
        borderTop: 'var(--dp-border-hairline) solid var(--dp-color-line)',
        background: 'var(--dp-color-surface)',
        padding: '2.5rem 1.5rem',
        marginTop: 'auto',
      }}>
        <div style={{
          maxWidth: '1320px',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '1rem',
          textAlign: 'center',
        }}>
          <div style={{
            fontFamily: 'var(--dp-typography-display)',
            fontSize: '1.15rem',
            fontStyle: 'italic',
            color: 'var(--dp-color-accent-ink)',
            letterSpacing: '-0.01em',
          }}>
            Smart Laboratory Resource Management System • Academic Precision & Custody Oversight
          </div>
          <div style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1.5rem',
            fontSize: 'var(--dp-typography-metadata)',
            color: 'var(--dp-color-ink-muted)',
            fontFamily: 'var(--dp-typography-reading)',
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
          }}>
            <span>Phase 1 Academic Interface</span>
            <span>•</span>
            <span>API: <code style={{ color: 'var(--dp-color-accent-ink)', fontFamily: 'var(--font-mono)' }}>127.0.0.1:8000/api/v1/</code></span>
            <span>•</span>
            <span>Auth: <code style={{ color: 'var(--dp-color-ink)', fontFamily: 'var(--font-mono)' }}>SimpleJWT Session</code></span>
          </div>
        </div>
      </footer>

      {/* Auth Modal */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
      />

      {/* Borrow Request Modal */}
      {user?.role !== 'ADMIN' && (
        <BorrowRequestModal
          isOpen={borrowModalOpen}
          onClose={() => setBorrowModalOpen(false)}
          onSuccess={() => {
            if (user?.role === 'STUDENT') {
              setCurrentTab('student-dashboard');
            }
          }}
          initialComponent={selectedComponent}
          initialLabId={selectedLabId}
          labs={labs}
          allComponents={allComponents}
        />
      )}
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}
