import { useEffect, useRef, useState } from 'preact/hooks';
import { thump, tick, unlockSound } from '../app/effects';
import { useUi } from './context';

export const HOLD_MS = 700;
/** The stop button was in this place a moment ago. Hurried taps meant for it must not reach a start. */
const LOCK_MS = 1500;
/** Every press during the lock prolongs it, so it outlasts someone who keeps tapping. */
const LOCK_AGAIN_MS = 1000;
/** A key that is still held down, or a double tap, must not answer the question it has just opened. */
const ANSWER_AFTER_MS = 700;
const SWALLOW_MS = 5000;

const ignoreRepeat = (event: KeyboardEvent): void => {
  if (event.repeat) event.preventDefault();
};

/** Lifting the finger after the hold must not press the stop button that has just appeared under it. */
function swallowRelease(): void {
  const done = (): void => {
    clearTimeout(timer);
    window.removeEventListener('click', swallow, true);
    window.removeEventListener('pointerdown', done, true);
  };
  const swallow = (event: MouseEvent): void => {
    // Keyboard and most screen readers report 0. A real tap begins with a new pointerdown.
    if (event.detail !== 0) {
      event.stopPropagation();
      event.preventDefault();
    }
    done();
  };
  const timer = setTimeout(done, SWALLOW_MS);
  window.addEventListener('click', swallow, true);
  window.addEventListener('pointerdown', done, true);
}

/**
 * Starting always needs a deliberate action. Pointer: hold for 0.7 s, taps never start anything.
 * Keyboard and screen reader: a normal confirmation step.
 */
export function HoldButton(props: { label: string; detail: string; question: string; plus?: boolean; onStart: () => void }) {
  const { t } = useUi();
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [locked, setLocked] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lockTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pointerDown = useRef(false);
  const askedAt = useRef(0);
  const yes = useRef<HTMLButtonElement>(null);

  const release = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  };
  const lock = (ms: number) => {
    clearTimeout(lockTimer.current);
    setLocked(true);
    lockTimer.current = setTimeout(() => setLocked(false), ms);
  };
  useEffect(() => {
    lock(LOCK_MS);
    return () => {
      release();
      clearTimeout(lockTimer.current);
    };
  }, []);
  // Another programme needs a new decision.
  useEffect(() => {
    release();
    setConfirming(false);
  }, [props.question]);
  useEffect(() => {
    if (confirming) yes.current?.focus();
  }, [confirming]);
  // An incomplete hold must not survive a system dialog or switching apps.
  useEffect(() => {
    document.addEventListener('visibilitychange', release);
    window.addEventListener('blur', release);
    return () => {
      document.removeEventListener('visibilitychange', release);
      window.removeEventListener('blur', release);
    };
  }, []);

  const press = (event: PointerEvent) => {
    pointerDown.current = true;
    if (!event.isPrimary || event.button !== 0) return;
    if (locked) return lock(LOCK_AGAIN_MS);
    unlockSound();
    tick();
    clearTimeout(timer.current);
    setHolding(true);
    timer.current = setTimeout(() => {
      release();
      thump();
      setHint(false);
      swallowRelease();
      props.onStart();
    }, HOLD_MS);
  };

  const ask = () => {
    if (locked) return;
    askedAt.current = performance.now();
    setHint(false);
    setConfirming(true);
  };

  const click = (event: MouseEvent) => {
    const byPointer = pointerDown.current && event.detail !== 0;
    pointerDown.current = false;
    if (timer.current !== undefined) release();
    if (byPointer) setHint(!locked);
    else ask();
  };

  const answer = () => {
    if (performance.now() - askedAt.current < ANSWER_AFTER_MS) return;
    unlockSound();
    setConfirming(false);
    props.onStart();
  };

  if (confirming) {
    return (
      <div class="confirm" role="group" aria-label={props.question}>
        <p>{props.question}</p>
        <button ref={yes} class="plate" onKeyDown={ignoreRepeat} onClick={answer}>{t('start.yes')}</button>
        <button class="ghost" onClick={() => setConfirming(false)}>{t('start.no')}</button>
      </div>
    );
  }
  return (
    <>
      <button
        class="hold" data-holding={holding} data-locked={locked}
        onPointerDown={press} onPointerUp={release} onPointerCancel={release} onPointerLeave={release}
        onClick={click} onKeyDown={ignoreRepeat} onContextMenu={(e) => e.preventDefault()}
      >
        <svg class="knob" viewBox="0 0 126 126" aria-hidden="true">
          <circle class="knob-base" cx="63" cy="63" r="60" />
          <circle class="ring" cx="63" cy="63" r="55" />
          <circle class="ring fill" cx="63" cy="63" r="55" pathLength={1} />
          <circle class="knob-side" cx="63" cy="65" r="44" />
          <circle class="knob-face" cx="63" cy="61" r="44" />
          {props.plus === true
            ? <path class="knob-sign" d="M38 61h22M49 50v22M74 50l8-6v34" />
            : <path class="knob-play" d="M52 42v38l32-19z" />}
        </svg>
        <span class="say">
          <strong>{props.label}</strong>
          <span aria-live="polite">{hint ? t('start.hint') : props.detail}</span>
        </span>
      </button>
      {/* Some screen readers imitate a finger, which looks like a tap above. Out of reach for a real one. */}
      <button class="hidden" tabIndex={-1} onClick={ask}>{t('start.ask')}</button>
    </>
  );
}
