import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { REBAKE_WINDOW_MS } from '../app/store';
import { canStart, remaining } from '../core/oven';
import { programmeBySeconds, PROGRAMMES } from '../core/programs';
import type { ProgrammeId } from '../core/programs';
import type { MessageKey } from '../i18n';
import { mmss, useUi, wallClock } from './context';
import { HoldButton } from './HoldButton';
import { Intro } from './Intro';
import { OvenWindow } from './OvenWindow';
import { Settings } from './Settings';
import { StopButton } from './StopButton';

const PICKABLE = PROGRAMMES.filter((p) => p.id !== 'rebake');

const Info = ({ title, children }: { title: string; children: ComponentChildren }) => (
  <section class="info"><h2>{title}</h2>{children}</section>
);

/** Full width, for the cases where the person has to act on the oven. */
const Alarm = ({ title, body }: { title: string; body: string }) => (
  <section class="alarm" role="alert"><h2>{title}</h2><p>{body}</p></section>
);

function NoticeCard() {
  const { store, t } = useUi();
  const notice = store.notice.value;
  if (notice === null) return null;
  const alarm = notice === 'unconfirmed';
  return (
    <section class={alarm ? 'alarm' : 'notice'} role={alarm ? 'alert' : 'status'}>
      <div><h2>{t(`notice.${notice}.title`)}</h2><p>{t(`notice.${notice}.body`)}</p></div>
      {notice === 'mismatch'
        ? <button class="outline" onClick={() => store.learn(store.selected.value)}>{t('learn.start')}</button>
        : <button class="outline" onClick={() => store.dismissNotice()}>{t('ok')}</button>}
    </section>
  );
}

function Picker() {
  const { store, t } = useUi();
  const s = store.snapshot.value;
  return (
    <div class="plates" role="radiogroup" aria-label={t('programme.group')}>
      {PICKABLE.map((p) => (
        <label key={p.id} class="programme">
          <input
            type="radio" name="programme" value={p.id} checked={store.selected.value === p.id} disabled={s.starting || s.stopping}
            aria-label={t('programme.spoken', { id: p.id, time: t('time.spoken', { minutes: Math.floor(p.seconds / 60), seconds: p.seconds % 60 }) })}
            onChange={() => store.select(p.id)}
          />
          <b>{p.id}</b><span>{mmss(p.seconds)}</span>
        </label>
      ))}
      <label class="programme wide">
        <input
          type="radio" name="programme" value="rebake" checked={store.selected.value === 'rebake'} disabled={s.starting || s.stopping}
          aria-label={`${t('programme.rebake')}, ${t('time.spoken', { minutes: 1, seconds: 0 })}`} onChange={() => store.select('rebake')}
        />
        <b>{t('programme.plusMinute')}</b><span>{t('programme.rebake')}</span>
      </label>
    </div>
  );
}

function Start({ id }: { id: ProgrammeId }) {
  const { store, t } = useUi();
  const s = store.snapshot.value;
  const rebake = id === 'rebake';
  const name = rebake ? t('programme.rebake') : t('programme.name', { id });
  const left = Math.max(0, Math.ceil((s.endedAt + REBAKE_WINDOW_MS - store.now.value) / 1000));
  return (
    <footer class="base">
      {canStart(s) && (
        <HoldButton
          label={t(rebake ? 'start.holdRebake' : 'start.hold')} plus={rebake}
          detail={!rebake ? name : store.screen.value === 'done' && s.status?.phase === 'ready' ? t('start.rebakeLeft', { time: mmss(left) }) : t('start.rebakeDetail')}
          question={t('start.confirm', { programme: name })}
          onStart={() => void store.start(id)}
        />
      )}
      <StopButton small={canStart(s)} />
    </footer>
  );
}

function Baking() {
  const { store, t } = useUi();
  const s = store.snapshot.value;
  const left = remaining(s, store.now.value);
  if (s.status === null || left === null) return null;
  const programme = programmeBySeconds(s.status.totalSeconds);
  const name = programme === null ? t('programme.other')
    : programme.id === 'rebake' ? t('programme.rebake') : t('programme.name', { id: programme.id });
  const percent = s.status.totalSeconds > 0 ? Math.round(100 - (left.seconds / s.status.totalSeconds) * 100) : 0;
  return (
    <Info title={name}>
      <p>{t('baking.stay')}</p>
      <progress max={100} value={percent} aria-label={t('baking.progress')} />
      {store.demo.value && (
        <div class="pair">
          <button class="ghost" onClick={() => store.demoAction('skip')}>{t('demo.skip')}</button>
          <button class="ghost" onClick={() => store.demoAction('open-door')}>{t('demo.openDoor')}</button>
        </div>
      )}
    </Info>
  );
}

/** Everything below the oven window. */
function Controls({ onHelp }: { onHelp: () => void }) {
  const { store, support, t } = useUi();
  const s = store.snapshot.value;
  const screen = store.screen.value;

  if (screen === 'offline') {
    const usable = support === 'yes';
    return (
      <>
        <NoticeCard />
        {store.notice.value === null && (usable
          ? <section class="info"><p>{t('connect.help')}</p></section>
          : <Info title={t(`support.${support}.title` as MessageKey)}><p>{t(`support.${support}.body` as MessageKey)}</p></Info>)}
        <footer class="base stack">
          {usable && <button class="plate big" onClick={() => void store.connect()}>{t('connect')}</button>}
          <div class="pair">
            {usable && <button class="ghost" onClick={onHelp}>{t('connect.how')}</button>}
            <button class={usable ? 'ghost' : 'plate big'} onClick={() => store.startDemo()}>{t('demo.start')}</button>
          </div>
        </footer>
      </>
    );
  }
  if (screen === 'connecting') {
    return (
      <>
        <section class="info"><p>{t('connect.busy')}</p></section>
        <footer class="base stack"><button class="plate big" onClick={() => store.disconnect()}>{t('cancel')}</button></footer>
      </>
    );
  }
  if (s.link !== 'connected') {
    return (
      <>
        {s.stopUnconfirmed ? <Alarm title={t('stopUnconfirmed.title')} body={t('stopUnconfirmed.body')} />
          : s.startPending ? <Alarm title={t('startPending.title')} body={t('startPending.body')} />
            : <Alarm title={t('lost.title')} body={t('lost.body')} />}
        <footer class="base">
          <button class="plate big" disabled={s.link === 'connecting'} onClick={() => void store.connect()}>
            {t(s.link === 'connecting' ? 'state.connecting' : 'lost.reconnect')}
          </button>
        </footer>
      </>
    );
  }
  if (s.stopUnconfirmed) {
    return (
      <>
        <Alarm title={t('stopUnconfirmed.title')} body={t('stopUnconfirmed.body')} />
        <footer class="base"><StopButton /></footer>
      </>
    );
  }
  if (s.startPending && !s.starting) {
    return (
      <>
        <Alarm title={t('startPending.title')} body={t('startPending.body')} />
        <footer class="base"><StopButton /></footer>
      </>
    );
  }
  if (screen === 'done') {
    return (
      <>
        <NoticeCard />
        <Info title={t('done.title')}>
          <p>{t('done.body')}</p>
          <button class="ghost" onClick={() => store.dismissDone()}>{t('done.new')}</button>
        </Info>
        <Start id="rebake" />
      </>
    );
  }
  if (screen === 'ready') {
    if (!s.recognised) {
      return (
        <>
          <Info title={t('unrecognised.title')}><p>{t('unrecognised.body')}</p></Info>
          <footer class="base"><StopButton /></footer>
        </>
      );
    }
    if (s.learning !== null) {
      const p = PROGRAMMES.find((x) => x.id === s.learning);
      return (
        <>
          <Info title={t('learn.title', { id: s.learning })}>
            <p>{t('learn.body', { time: mmss(p?.seconds ?? 0) })}</p>
            <button class="ghost" onClick={() => store.learn(null)}>{t('cancel')}</button>
          </Info>
          <footer class="base"><StopButton /></footer>
        </>
      );
    }
    return <><NoticeCard /><Picker /><Start id={store.selected.value} /></>;
  }
  return (
    <>
      {screen === 'baking' && <Baking />}
      {screen === 'paused' && (
        <Info title={t('paused.title')}>
          <p>{t('paused.body')}</p>
          {store.demo.value && <button class="ghost" onClick={() => store.demoAction('close-door')}>{t('demo.closeDoor')}</button>}
        </Info>
      )}
      {screen === 'unknown' && (
        <Info title={t('unknown.title', { code: `0x${(s.status?.stateByte ?? 0).toString(16).padStart(2, '0')}` })}>
          <p>{t('unknown.body')}</p>
        </Info>
      )}
      <footer class="base"><StopButton /></footer>
    </>
  );
}

export function App({ sheet }: { sheet: { value: boolean } }) {
  const { store, support, t, language } = useUi();
  const s = store.snapshot.value;
  const screen = store.screen.value;
  const [help, setHelp] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // When the focused button disappears with the old screen, keep keyboard and screen reader here.
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [screen]);

  const active = screen === 'baking' || screen === 'paused' || screen === 'unknown';
  const state: MessageKey = s.stopping ? 'state.stopping' : s.starting ? 'state.starting'
    : active && s.link !== 'connected' ? 'state.lost' : `state.${screen}`;
  const end = s.status === null ? 0 : s.receivedAt + s.status.remainingSeconds * 1000;
  const spoken = screen === 'baking' && s.link === 'connected' && !s.starting && !s.stopping
    ? `${t(state)}, ${t('time.doneAt', { time: wallClock(end, language.value) })}` : t(state);
  const intro = screen === 'offline' && support === 'yes' && store.notice.value === null && (help || !store.settings.value.introduced);

  return (
    <div class="oven" data-screen={screen} data-linked={s.link === 'connected'}>
      <header class="top">
        <h1 ref={heading} tabIndex={-1}><i class="lamp" />{t(state)}</h1>
        {store.demo.value && <span class="badge">{t('demo')}</span>}
        <button class="gear" aria-label={t('settings.title')} onClick={() => (sheet.value = true)}>
          <svg viewBox="0 0 28 28" aria-hidden="true"><path d="M3 8h12.6M22.4 8H25M3 20h2.6M12.4 20H25" /><circle cx="19" cy="8" r="3.4" /><circle cx="9" cy="20" r="3.4" /></svg>
        </button>
      </header>
      <p class="hidden" role="status">{spoken}</p>
      <main>
        {intro
          ? <Intro onClose={help ? () => setHelp(false) : null} />
          : <><OvenWindow /><div class="handle" /><Controls onHelp={() => setHelp(true)} /></>}
      </main>
      <Settings open={sheet.value} onClose={() => (sheet.value = false)} />
    </div>
  );
}
