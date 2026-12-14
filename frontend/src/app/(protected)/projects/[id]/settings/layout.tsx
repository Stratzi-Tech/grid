'use client';

import React from 'react';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { Settings2, GitBranch, Plug, BarChart3, ChevronRight, ArrowLeft } from 'lucide-react';
import { tokens } from '@/design-system/tokens';
import { useProjectContext } from '@/hooks/useProjectContext';
import styles from '@/components/projectSettings/settings.module.css';

const sections = [
  { id: 'general', label: 'General', icon: Settings2, description: 'Manage your project’s identity and lifecycle.' },
  { id: 'workflow', label: 'Workflow', icon: GitBranch, description: 'Define the stages your team moves work through.' },
  { id: 'integrations', label: 'Integrations', icon: Plug, description: 'Connect your project to the tools your team uses.' },
  { id: 'reports', label: 'Reports', icon: BarChart3, description: 'Review project activity and delivery at a glance.' },
];

export default function ProjectSettingsLayout({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const pathname = usePathname();
  const projectId = Number(params.id);
  const { projects, loading } = useProjectContext();
  const project = projects.find(p => p.id === projectId);
  const section = sections.find(item => pathname?.endsWith(`/${item.id}`)) || sections[0];
  // Keep the existing project-admin gate across all settings routes.
  if (loading || !project || project.my_role !== 'admin') {
    return <div className={styles.shell}><div className={styles.empty} role="status">{loading ? 'Loading project settings…' : !project ? 'Project not found, or you do not have access to it.' : 'Project admin access is required to manage settings.'}</div></div>;
  }
  return <div className={styles.shell} style={{ fontFamily: tokens.fontFamily.sans }}>
    <div className={styles.breadcrumb}><Link href={`/projects/${projectId}/board`}>{project.name}</Link><ChevronRight size={12} /><span>Settings</span></div>
    <header className={styles.masthead}>
      <div><h1>Project settings</h1><p>Make this space work for your team.</p></div>
      <div className={styles.projectBadge}><strong>{project.key.slice(0, 4)}</strong><span>{project.name}</span></div>
    </header>
    <div className={styles.workspace}>
      <nav className={styles.navigation} aria-label="Project settings">
        <span className={styles.navLabel}>Configuration</span>
        {sections.map(({ id, label, icon: Icon }) => <Link key={id} href={`/projects/${projectId}/settings/${id}`} className={styles.navLink} aria-current={section.id === id ? 'page' : undefined}><Icon size={16} />{label}</Link>)}
        <Link href={`/projects/${projectId}/board`} className={styles.navLink} style={{ marginTop: 16 }}><ArrowLeft size={15} />Back to project</Link>
      </nav>
      <div className={styles.content}>
        <header className={styles.sectionHeader}><h2>{section.label}</h2><p>{section.description}</p></header>
        {children}
      </div>
    </div>
  </div>;
}
