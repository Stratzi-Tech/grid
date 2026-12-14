'use client';

import React, { useEffect, useState } from 'react';
import { Archive, Check, FolderOpen, Info, ShieldAlert, UserCog } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useProjectContext, useProjectIdParam } from '@/hooks/useProjectContext';
import { ButtonCore, ConfirmDialog, Tooltip } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import { Switch } from '@/design-system/components';
import { useAuth } from '@/hooks/useAuth';
import { MemberAccessHelp } from '@/components/projectSettings/MemberAccessHelp';
import { SettingsField, SettingsNotice, SettingsPanel, settingsStyles as s } from '@/components/projectSettings/SettingsUI';
import { apiErrorMessage } from '@/lib/api/client';
import { settingsAPI, ProjectSettings } from '@/lib/api/settings';

type Details = { name: string; description: string; status: 'active' | 'archived' };
export default function GeneralSettings() {
  const projectId = useProjectIdParam();
  const { refresh } = useProjectContext();
  const router = useRouter();
  const [settings, setSettings] = useState<ProjectSettings | null>(null);
  const [draft, setDraft] = useState<Details>({ name: '', description: '', status: 'active' });
  const [baseline, setBaseline] = useState<Details>(draft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [togglingAccess, setTogglingAccess] = useState(false);
  const { isAdmin } = useAuth();
  const toast = useToast();
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    setLoading(true); setError(''); setSaved(false);
    settingsAPI.getProjectSettings(projectId).then(data => {
      if (!active) return;
      const details: Details = { name: data.name, description: data.description || '', status: data.status === 'archived' ? 'archived' : 'active' };
      setSettings(data); setDraft(details); setBaseline(details);
    }).catch((e: unknown) => { if (active) setError(apiErrorMessage(e, 'Could not load project settings')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [projectId]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function change(patch: Partial<Details>) { setDraft(prev => ({ ...prev, ...patch })); setSaved(false); }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!projectId || !settings) return;
    setSaving(true); setError(''); setSaved(false);
    try {
      const submitted = { ...draft, name: draft.name.trim() };
      await settingsAPI.updateProjectSettings(projectId, { ...submitted, visibility: settings.visibility });
      setDraft(submitted); setBaseline(submitted); setSaved(true);
      await refresh();
    } catch (e: unknown) { setError(apiErrorMessage(e, 'Could not save settings')); }
    finally { setSaving(false); }
  }
  async function archive() {
    if (!projectId) return;
    setArchiving(true); setError('');
    try {
      await settingsAPI.archiveProject(projectId);
      setConfirmArchive(false);
      await refresh(); router.push('/projects');
    } catch (e: unknown) { setError(apiErrorMessage(e, 'Could not archive project')); setConfirmArchive(false); }
    finally { setArchiving(false); }
  }
  async function setMemberAccess(next: boolean) {
    if (!projectId || togglingAccess) return;
    setTogglingAccess(true);
    try {
      const updated = await settingsAPI.updateProjectSettings(projectId, { member_access_enabled: next });
      setSettings(prev => prev ? { ...prev, member_access_enabled: updated.member_access_enabled } : prev);
      toast.success(next ? 'Project admins can now manage access' : 'Access is managed by global admins only');
      await refresh();
    } catch {
      // The global API error toast already reports the failure.
    } finally { setTogglingAccess(false); }
  }
  if (loading) return <div className={s.empty} role="status">Loading project details…</div>;
  if (!settings) return <SettingsNotice kind="error">{error || 'Project settings could not be loaded.'}</SettingsNotice>;
  return <div className={s.stack}>
    {error && <SettingsNotice kind="error">{error}</SettingsNotice>}
    <form onSubmit={save}>
      <SettingsPanel title="Project details" description="The basics that help your team identify this project." icon={<FolderOpen size={17} />} footer={<>
        <span className={s.footerText}>{dirty ? 'You have unsaved changes' : saved ? <><Check size={14} />Changes saved</> : 'Your changes apply to everyone in this project.'}</span>
        <div className={s.actions}>{dirty && <ButtonCore disabled={saving} onClick={() => { setDraft(baseline); setError(''); }}>Discard</ButtonCore>}<ButtonCore type="submit" variant="primary" loading={saving} disabled={!dirty || !draft.name.trim()}>Save changes</ButtonCore></div>
      </>}>
        <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <SettingsField id="project-name" label="Project name" hint="A clear name for your team’s work."><input id="project-name" className={s.control} required value={draft.name} onChange={e => change({ name: e.target.value })} /></SettingsField>
          <SettingsField id="project-key" label="Project key" hint="Used as the prefix for issue identifiers."><input id="project-key" className={s.control} value={settings.key} readOnly /><p className={s.controlHelp}>Project keys can’t be changed after creation.</p></SettingsField>
          <SettingsField id="project-description" label="Description" hint="Give your team a little context."><textarea id="project-description" className={s.control} value={draft.description} onChange={e => change({ description: e.target.value })} placeholder="What is this project about?" rows={4} /></SettingsField>
          <SettingsField id="project-status" label="Status" hint="The current lifecycle status of this project."><select id="project-status" className={s.control} value={draft.status} onChange={e => change({ status: e.target.value as Details['status'] })}><option value="active">Active</option><option value="archived">Archived</option></select></SettingsField>
        </fieldset>
      </SettingsPanel>
    </form>
    {isAdmin && <SettingsPanel title="Member access" description="Who can change ticket permissions in this project." icon={<UserCog size={17} />}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '14px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className={s.fieldLabel}>Project admins manage access</span>
          <Tooltip content={<MemberAccessHelp />} maxWidth={280}>
            <span tabIndex={0} aria-label="How member access works" style={{ display: 'inline-flex', color: '#6B778C', cursor: 'help' }}><Info size={14} /></span>
          </Tooltip>
        </div>
        <Switch checked={!!settings.member_access_enabled} onChange={setMemberAccess} disabled={togglingAccess} ariaLabel="Project admins manage access" />
      </div>
    </SettingsPanel>}
    <SettingsPanel title="Archive project" description="Move this project out of your active workspace." icon={<ShieldAlert size={17} />} danger>
      <div className={s.dangerRow} style={{ paddingInline: 0 }}><div><h4>Finished working on this project?</h4><p>Archiving affects everyone in the project. Review any unsaved changes first.</p></div><ButtonCore variant="danger" leftIcon={<Archive size={14} />} onClick={() => setConfirmArchive(true)} disabled={dirty || saving || archiving}>Archive project</ButtonCore></div>
    </SettingsPanel>
    <ConfirmDialog isOpen={confirmArchive} title="Archive this project?" confirmLabel="Archive project" destructive busy={archiving} onCancel={() => setConfirmArchive(false)} onConfirm={archive}><p>Archive “{settings.name}” for everyone in your team? You’ll return to the projects list.</p></ConfirmDialog>
  </div>;
}
