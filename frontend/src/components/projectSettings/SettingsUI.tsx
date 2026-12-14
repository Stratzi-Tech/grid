import React from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import styles from './settings.module.css';
export { default as settingsStyles } from './settings.module.css';

export function SettingsPanel({ title, description, icon, action, children, footer, danger = false, padded = false }: {
  title: string; description?: string; icon?: React.ReactNode; action?: React.ReactNode;
  children: React.ReactNode; footer?: React.ReactNode; danger?: boolean; padded?: boolean;
}) {
  return <section className={`${styles.panel} ${danger ? styles.danger : ''}`}>
    <div className={styles.panelHead}>
      <div><div className={styles.panelTitle}>{icon}<h3>{title}</h3></div>{description && <p>{description}</p>}</div>
      {action}
    </div>
    <div className={padded ? styles.panelPadded : styles.panelBody}>{children}</div>
    {footer && <div className={styles.footer}>{footer}</div>}
  </section>;
}

export function SettingsField({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return <div className={styles.field}>
    <div><label htmlFor={id} className={styles.fieldLabel}>{label}</label>{hint && <p className={styles.fieldHint}>{hint}</p>}</div>
    <div className={styles.fieldControl}>{children}</div>
  </div>;
}

export function SettingsNotice({ children, kind = 'info' }: { children: React.ReactNode; kind?: 'info' | 'error' | 'success' }) {
  const Icon = kind === 'error' ? AlertCircle : kind === 'success' ? CheckCircle2 : Info;
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`${styles.notice} ${kind === 'error' ? styles.noticeError : kind === 'success' ? styles.noticeSuccess : ''}`}><Icon size={15} /><div>{children}</div></div>;
}
