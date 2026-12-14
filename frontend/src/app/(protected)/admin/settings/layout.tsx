'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PanelLeft, ChevronRight, ArrowLeft, Globe } from 'lucide-react';
import { tokens } from '@/design-system/tokens';
import styles from '@/components/projectSettings/settings.module.css';

// Only settings that are genuinely install-wide belong here. Anything that differs
// per project lives under /projects/{id}/settings, and anything per-user under
// /profile.
//
// Permissions used to sit here too, but it only ever rendered a fixed, read-only
// matrix nobody could change, so it has been dropped.
const sections = [
  { id: 'navigation', label: 'Navigation', icon: PanelLeft, description: 'Choose which sections appear in everyone’s sidebar.' },
];

/**
 * Shell for the install-wide settings, laid out like a project's settings.
 *
 * The global-admin gate is the /admin layout one level up, which redirects anyone
 * whose role is not "admin" — so every route under /admin is covered, not just an
 * index page.
 */
export default function GlobalSettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const section = sections.find((item) => pathname?.endsWith(`/${item.id}`)) ?? sections[0];

  return <div className={styles.shell} style={{ fontFamily: tokens.fontFamily.sans }}>
    <div className={styles.breadcrumb}><Link href="/dashboard">Dashboard</Link><ChevronRight size={12} /><span>Global settings</span></div>
    <header className={styles.masthead}>
      <div><h1>Global settings</h1><p>Settings that apply to every project in Grid.</p></div>
      <div className={styles.projectBadge}><strong><Globe size={14} /></strong><span>All projects</span></div>
    </header>
    <div className={styles.workspace}>
      <nav className={styles.navigation} aria-label="Global settings">
        <span className={styles.navLabel}>Configuration</span>
        {sections.map(({ id, label, icon: Icon }) => <Link key={id} href={`/admin/settings/${id}`} className={styles.navLink} aria-current={section.id === id ? 'page' : undefined}><Icon size={15} />{label}</Link>)}
        <Link href="/dashboard" className={styles.navLink} style={{ marginTop: 16 }}><ArrowLeft size={15} />Back to dashboard</Link>
      </nav>
      <div className={styles.content}>
        <header className={styles.sectionHeader}><h2>{section.label}</h2><p>{section.description}</p></header>
        {children}
      </div>
    </div>
  </div>;
}
