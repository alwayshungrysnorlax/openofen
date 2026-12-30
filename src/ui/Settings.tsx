import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { requestNotifications } from '../app/effects';
import type { Settings as SettingsData } from '../app/settings';
import type { MessageKey } from '../i18n';
import { useUi } from './context';
import { privacyPolicy, SUPPORT_EMAIL } from './publisher';
import { StopButton } from './StopButton';

function Choice<K extends 'language' | 'theme'>({ name, options }: { name: K; options: readonly (readonly [SettingsData[K], string])[] }) {
  const { store, t } = useUi();
  return (
    <fieldset class="choice">
      <legend>{t(`settings.${name}` as MessageKey)}</legend>
      <div>
        {options.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name={name} checked={store.settings.value[name] === value} onChange={() => store.updateSettings({ [name]: value })} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const Switch = ({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <label class="switch"><span>{label}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.currentTarget.checked)} /></label>
);

const More = ({ title, children, onOpen }: { title: string; children: ComponentChildren; onOpen?: () => void }) => (
  <details onToggle={(e) => { if (e.currentTarget.open) onOpen?.(); }}><summary>{title}</summary>{children}</details>
);

export function Settings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { store, t } = useUi();
  const dialog = useRef<HTMLDialogElement>(null);
  const [blocked, setBlocked] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  const [copy, setCopy] = useState<MessageKey>('diagnostics.copy');
  const [log, setLog] = useState('');
  const [licences, setLicences] = useState<string | null>(null);
  const settings = store.settings.value;
  const connected = store.snapshot.value.link === 'connected';

  useEffect(() => {
    if (open) {
      dialog.current?.showModal();
      setForgetting(false);
      setCopy('diagnostics.copy');
    } else dialog.current?.close();
  }, [open]);

  const setNotify = async (notify: boolean) => {
    store.updateSettings({ notify });
    setBlocked(notify && !(await requestNotifications()));
  };
  const copyLog = async () => {
    try {
      await navigator.clipboard.writeText(log);
      setCopy('diagnostics.copied');
    } catch {
      setCopy('diagnostics.copyFailed');
    }
  };
  const loadLicences = async () => {
    try {
      setLicences(await (await fetch('./third-party.txt')).text());
    } catch {
      setLicences('MIT, OFL-1.1');
    }
  };

  return (
    <dialog ref={dialog} class="sheet" aria-labelledby="settings-title" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose(); }}>
      <div class="sheet-body">
        <header><h2 id="settings-title">{t('settings.title')}</h2><button class="outline" onClick={onClose}>{t('close')}</button></header>
        <Choice name="language" options={[['de', 'Deutsch'], ['en', 'English']]} />
        <Choice name="theme" options={[['auto', t('settings.auto')], ['light', t('settings.light')], ['dark', t('settings.dark')]]} />
        <Switch label={t('settings.sound')} on={settings.sound} onChange={(sound) => store.updateSettings({ sound })} />
        <Switch label={t('settings.notify')} on={settings.notify} onChange={(on) => void setNotify(on)} />
        {blocked && <p role="alert">{t('settings.notifyBlocked')}</p>}
        {store.demo.value && <button class="outline" onClick={() => { store.leaveDemo(); onClose(); }}>{t('demo.leave')}</button>}
        {!store.demo.value && connected && <button class="outline" onClick={() => { store.disconnect(); onClose(); }}>{t('settings.disconnect')}</button>}
        {!store.demo.value && settings.introduced && (
          <More title={t('settings.forget')}>
            <p>{t('settings.forgetBody')}</p>
            {forgetting
              ? <button class="outline danger" onClick={() => { store.forgetOven(); onClose(); }}>{t('settings.forgetYes')}</button>
              : <button class="outline" onClick={() => setForgetting(true)}>{t('settings.forget')}</button>}
          </More>
        )}
        <More title={t('diagnostics.title')} onOpen={() => { setLog(store.diagnosticsText); setCopy('diagnostics.copy'); }}>
          <p>{t('diagnostics.body')}</p>
          <pre tabIndex={0} aria-label={t('diagnostics.title')}>{log === '' ? t('diagnostics.empty') : log}</pre>
          <button class="outline" disabled={log === ''} onClick={() => void copyLog()}>{t(copy)}</button>
        </More>
        <More title={t('about.title')}>
          <p>{t('disclaimer')}</p><p>{t('about.risk')}</p><p>{t('about.privacy')}</p>
          <p><a href={privacyPolicy(settings.language)} target="_blank" rel="noopener noreferrer">{t('about.privacyLink')}</a></p>
          <p>{t('about.support', { email: SUPPORT_EMAIL })}</p>
          <p>{t('about.version', { version: __APP_VERSION__ })}</p>
        </More>
        <More title={t('about.imprint')}><p>{t('about.imprintText', { email: SUPPORT_EMAIL })}</p></More>
        <More title={t('about.licences')} onOpen={() => { if (licences === null) void loadLicences(); }}>
          <pre tabIndex={0} aria-label={t('about.licences')}>{licences ?? t('about.licencesLoading')}</pre>
        </More>
      </div>
      {connected && <div class="sheet-stop"><StopButton /></div>}
    </dialog>
  );
}
