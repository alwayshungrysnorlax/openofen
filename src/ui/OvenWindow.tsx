import type { ComponentChildren } from 'preact';
import { remaining } from '../core/oven';
import { PROGRAMMES } from '../core/programs';
import { mmss, useUi, wallClock } from './context';

const ROLL = 'M2 50C2 18 28 2 62 2s60 16 60 48c0 13-13 17-60 17S2 63 2 50z';

const Roll = ({ x }: { x: number }) => (
  <svg x={x} y={234} width={106} height={62} viewBox="0 0 124 70">
    <g class="roll">
      <path class="crust" d={ROLL} />
      <g clip-path="url(#roll-shape)">
        <path class="shade" d="M0 52c30 12 86 14 124-14v34H0z" />
        <path class="shine" d="M12 34C18 16 34 8 52 7" />
      </g>
      <path class="cuts" d="M34 40c3-12 10-20 19-24M60 42c0-12 4-21 11-27M86 41c-1-10 1-17 6-22" />
    </g>
  </svg>
);

const TOP_ROD = 'M40 12h240a7 7 0 0 1 0 14H60';
const BOTTOM_ROD = 'M34 330h272';

/** The inside of the oven. All motion is opacity and transform only. */
const Scene = ({ rolls }: { rolls: boolean }) => (
  <>
  <svg class="scene upper" viewBox="0 0 340 36" aria-hidden="true">
    <path class="rods" d={TOP_ROD} /><path class="rods glow" d={TOP_ROD} />
  </svg>
  <svg class="scene" viewBox="0 0 340 348" aria-hidden="true">
    <defs><clipPath id="roll-shape"><path d={ROLL} /></clipPath></defs>
    <path class="walls" d="M0-80h38v338L0 348zM340-80h-38v338l38 90zM38 258h264l38 90H0z" />
    <path class="rods" d={BOTTOM_ROD} />
    <path class="rods glow" d={BOTTOM_ROD} />
    {rolls && [12, 117, 222].map((x) => <Roll key={x} x={x} />)}
    <path class="rack" d="M8 296h324M20 296v10M66 296v10M112 296v10M158 296v10M204 296v10M250 296v10M296 296v10" />
    <g class="steam"><path d="M62 222c-12-14 12-24 0-42" /><path d="M172 222c-12-14 12-24 0-42" /><path d="M278 222c-12-14 12-24 0-42" /></g>
  </svg>
  </>
);

export const Frame = ({ children }: { children: ComponentChildren }) => (
  <div class="window"><div class="door"><div class="heat" /><div class="light" />{children}</div></div>
);

/** The only status display. Never shows more certainty than there is. */
export function OvenWindow() {
  const { store, t, language } = useUi();
  const s = store.snapshot.value;
  const now = store.now.value;
  const screen = store.screen.value;
  const left = remaining(s, now);

  if (s.status === null || left === null || screen === 'offline' || screen === 'connecting') {
    return <Frame><Scene rolls={false} /></Frame>;
  }

  let big: string;
  let small = '';
  let seconds: number | null = left.seconds;
  let progress = s.status.totalSeconds > 0 ? 1 - left.seconds / s.status.totalSeconds : 0;
  if (screen === 'done') {
    big = t('time.done');
    if (s.endWatched) small = t('time.since', { time: wallClock(s.endedAt, language.value) });
    seconds = null;
    progress = 1;
  } else if (screen === 'ready') {
    seconds = PROGRAMMES.find((p) => p.id === store.selected.value)?.seconds ?? 0;
    big = mmss(seconds);
    small = t('time.doneAt', { time: wallClock(now + seconds * 1000, language.value) });
    progress = 0;
  } else if (s.status.phase === 'ready' || s.status.phase === 'finished') {
    // Start or stop was sent and never confirmed. Any time shown here would be made up.
    big = t('time.unclear');
    seconds = null;
    progress = 0;
  } else {
    big = mmss(left.seconds);
    const time = wallClock(s.receivedAt + s.status.remainingSeconds * 1000, language.value);
    if (screen === 'baking' && left.estimated) small = left.seconds > 0 ? t('time.estimated', { time }) : t('time.shouldBeDone');
    else if (screen === 'baking') small = t('time.doneAt', { time });
    else if (screen === 'paused') small = t(left.estimated ? 'time.pausedLastKnown' : 'time.paused');
  }
  const spoken = seconds === null ? big : t('time.spoken', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });

  return (
    <div class="window" data-estimated={left.estimated} data-steam={progress > 0.85} style={{ '--p': `${Math.round(progress * 100)}%` }}>
      <div class="door">
        <div class="heat" /><div class="light" />
        <Scene rolls />
        <div class="read">
          <div class={seconds === null ? 'time word' : 'time'} role="timer" aria-label={spoken}>{big}</div>
          <p>{small}</p>
        </div>
      </div>
    </div>
  );
}
