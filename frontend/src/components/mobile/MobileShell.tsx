'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CalendarCheck, ChevronDown, LayoutGrid, LogOut, Monitor, Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api/client';
import { boardPath, isMobileAllowedPath, isMobileLandingPath } from '@/lib/mobileRoutes';
import { useProjectContext } from '@/hooks/useProjectContext';
import { GridLogo } from '@/components/GridLogo';
import { Select } from '@/components/ui';

interface Props {
  user?: { name: string; email: string };
  onCreate: () => void;
  children: React.ReactNode;
}

const BLUE = '#0052CC';
const INK = '#172B4D';
const MUTED = '#6B778C';
const LINE = '#DFE1E6';

/**
 * The phone layout of the signed-in app: a slim header, one screen, and a bottom tab bar.
 * There is deliberately no sidebar and no link to a desktop-only page. A desktop-only URL
 * reached some other way renders <DesktopOnlyScreen/> instead of the page.
 */
export function MobileShell({ user, onCreate, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const { projects, projectId, selectedProject, loading } = useProjectContext();
  const [menuOpen, setMenuOpen] = useState(false);

  const targetProjectId = projectId ?? projects[0]?.id ?? null;
  const allowed = isMobileAllowedPath(pathname);
  const landing = isMobileLandingPath(pathname);
  const onBoard = /\/board\/?$/.test(pathname ?? '');
  const onStandup = pathname?.startsWith('/standup') ?? false;

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  // The desktop landing pages have no mobile version: skip them and open the board.
  useEffect(() => {
    if (landing && targetProjectId) router.replace(boardPath(targetProjectId));
  }, [landing, targetProjectId, router]);

  const logout = async () => {
    try {
      // credentials: 'include' is what lets the server clear the session cookie: the API is on another origin.
      await apiFetch('/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // The global toast has already said why. Stay signed in: opening /login now would just bounce back.
      return;
    }
    // Same clean-up as the desktop menu so one person's state never leaks into the next login.
    try {
      window.localStorage.clear();
      window.sessionStorage.clear();
    } catch {
      /* storage blocked: nothing to clear */
    }
    window.location.href = '/login';
  };

  let content: React.ReactNode;
  if (allowed) content = children;
  else if (landing && (loading || targetProjectId)) content = <Centered>Opening your board…</Centered>;
  else if (landing) content = <Centered>You don&apos;t have any projects yet. Ask an admin to add you to one.</Centered>;
  else content = <DesktopOnlyScreen boardHref={targetProjectId ? boardPath(targetProjectId) : null} />;

  return (
    <div className="m-shell" style={{ display: 'flex', flexDirection: 'column', height: '100dvh', overflow: 'hidden', background: '#F4F5F7' }}>
      <style>{`.m-shell button:not(:disabled), .m-shell select { cursor: pointer; }`}</style>
      <header style={{ height: 52, flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '0 14px', background: '#fff', borderBottom: `1px solid ${LINE}` }}>
        {onBoard && projects.length > 0 ? (
          <div style={{ flex: 1, minWidth: 0 }}>
            <Select<number>
              variant="ghost"
              size="md"
              fullWidth
              ariaLabel="Switch project"
              searchable={projects.length > 8}
              value={selectedProject?.id ?? null}
              onChange={(value) => value !== null && router.push(boardPath(value))}
              options={projects.map((project) => ({ value: project.id, label: project.name, hint: project.key }))}
              style={{ fontSize: 16, fontWeight: 600, color: INK }}
              // A caret right after the name, always visible (touch has no hover), says it can be changed.
              hideChevron
              renderTrigger={(option) => (
                <>
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{option?.label ?? 'Select project'}</span>
                  <ChevronDown size={18} aria-hidden style={{ flexShrink: 0, marginLeft: 4, color: '#626F86' }} />
                </>
              )}
            />
          </div>
        ) : onStandup ? (
          <h1 style={{ flex: 1, margin: 0, fontSize: 16, fontWeight: 600, color: INK }}>Daily Standup</h1>
        ) : (
          <div style={{ flex: 1 }}><GridLogo variant="full" size={24} theme="light" /></div>
        )}
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            aria-label="Account menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            style={{ width: 36, height: 36, borderRadius: '50%', border: `1px solid ${LINE}`, background: '#EBECF0', color: INK, fontSize: 12, fontWeight: 700, fontFamily: 'inherit' }}
          >
            {(user?.name ?? '?').split(' ').map((part) => part[0]).join('').toUpperCase().slice(0, 2)}
          </button>
          {menuOpen && (
            <>
              <div onClick={() => setMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
              <div role="menu" style={{ position: 'absolute', right: 0, top: 44, zIndex: 41, minWidth: 220, background: '#fff', border: `1px solid ${LINE}`, borderRadius: 8, boxShadow: '0 8px 24px rgba(9,30,66,.2)', padding: 6 }}>
                <div style={{ padding: '8px 10px', borderBottom: `1px solid ${LINE}`, marginBottom: 4 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: INK }}>{user?.name}</div>
                  <div style={{ fontSize: 12, color: MUTED, overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.email}</div>
                </div>
                <button type="button" role="menuitem" onClick={logout} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 44, padding: '0 10px', border: 'none', background: 'none', fontSize: 14, color: INK, fontFamily: 'inherit', textAlign: 'left' }}>
                  <LogOut size={16} aria-hidden /> Log out
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <main style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>{content}</main>

      <nav aria-label="Main" style={{ flex: 'none', display: 'flex', background: '#fff', borderTop: `1px solid ${LINE}`, paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <Tab label="Board" icon={<LayoutGrid size={20} />} active={onBoard} disabled={!targetProjectId} onClick={() => targetProjectId && router.push(boardPath(targetProjectId))} />
        <Tab label="Create" icon={<Plus size={20} />} onClick={onCreate} disabled={!targetProjectId} />
        <Tab label="Standup" icon={<CalendarCheck size={20} />} active={onStandup} onClick={() => router.push('/standup')} />
      </nav>
    </div>
  );
}

function Tab({ label, icon, active, disabled, onClick }: { label: string; icon: React.ReactNode; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={active ? 'page' : undefined}
      style={{ flex: 1, minHeight: 56, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, border: 'none', background: 'none', fontSize: 11, fontWeight: active ? 600 : 500, fontFamily: 'inherit', color: active ? BLUE : MUTED, opacity: disabled ? 0.45 : 1 }}
    >
      {icon}
      {label}
    </button>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: 32, textAlign: 'center', color: MUTED, fontSize: 14, lineHeight: 1.5 }}>{children}</div>;
}

/** Shown when a desktop-only URL is opened on a phone. */
function DesktopOnlyScreen({ boardHref }: { boardHref: string | null }) {
  const router = useRouter();
  const goBack = () => {
    // No history (opened from an email or bookmark): there is nowhere to go back to, so use the board.
    if (window.history.length > 1) router.back();
    else router.replace(boardHref ?? '/standup');
  };
  const button = { width: '100%', height: 48, borderRadius: 6, fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' } as const;
  return (
    <div style={{ minHeight: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28, textAlign: 'center' }}>
      <Monitor size={48} color={MUTED} aria-hidden />
      <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: INK }}>This page is desktop only</h1>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: MUTED, maxWidth: 300 }}>
        Reports, settings and admin tools need a larger screen. Open GRID on your computer to use them.
      </p>
      <div style={{ width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
        {boardHref && (
          <button type="button" onClick={() => router.replace(boardHref)} style={{ ...button, background: BLUE, color: '#fff', border: 'none' }}>Go to Board</button>
        )}
        <button type="button" onClick={goBack} style={{ ...button, background: '#fff', color: INK, border: '1.5px solid #B3BAC5' }}>Go back</button>
      </div>
    </div>
  );
}
