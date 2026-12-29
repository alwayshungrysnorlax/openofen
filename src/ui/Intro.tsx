import { useState } from 'preact/hooks';
import { useUi } from './context';
import { Frame } from './OvenWindow';

const Oven = ({ x, children }: { x: number; children?: preact.ComponentChildren }) => (
  <g transform={`translate(${x} 92)`}>
    <rect class="i-body" width="150" height="150" rx="16" />
    <rect class="i-glass" x="14" y="46" width="122" height="76" rx="8" />
    <path class="i-line" d="M26 134h98" />
    <rect class="i-display" x="14" y="12" width="70" height="24" rx="5" />
    {children}
  </g>
);

const Phone = ({ children }: { children?: preact.ComponentChildren }) => (
  <g transform="translate(226 84)"><rect class="i-phone" width="88" height="166" rx="15" /><rect class="i-screen" x="8" y="14" width="72" height="138" rx="6" />{children}</g>
);

const PICTURES = [
  <Oven key="1" x={95}><circle class="i-on" cx="116" cy="24" r="11" /><path class="i-mark" d="M116 14v9" /><path class="i-rays" d="M116 -6v-14M136 2l11-11M96 2L85-9" /></Oven>,
  <g key="2"><Oven x={24} /><path class="i-rays" d="M186 150a24 24 0 0 1 0 34M197 138a42 42 0 0 1 0 58" /><Phone><rect class="i-row" x="14" y="28" width="60" height="22" rx="5" /><path class="i-dim" d="M16 68h44M16 86h52M16 104h36" /></Phone></g>,
  <g key="3"><Oven x={24}><path class="i-code" d="M24 24h4M34 24h4M44 24h4M54 24h4M64 24h4M74 24h4" /></Oven><path class="i-rays" d="M184 168h28m-9-9l9 9-9 9" /><Phone><path class="i-code" d="M18 40h4M28 40h4M38 40h4M48 40h4M58 40h4M68 40h4" /><path class="i-keys" d="M24 72h.1M44 72h.1M64 72h.1M24 94h.1M44 94h.1M64 94h.1M24 116h.1M44 116h.1M64 116h.1" /></Phone></g>,
];

/** Three steps. The pairing code is explained before the system dialog can appear. */
export function Intro({ onClose }: { onClose: (() => void) | null }) {
  const { store, t } = useUi();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const n = (step + 1) as 1 | 2 | 3;
  const last = step === 2;
  return (
    <>
      <Frame><svg class="scene" viewBox="0 0 340 340" aria-hidden="true">{PICTURES[step]}</svg></Frame>
      <div class="handle" />
      <section class="info" aria-live="polite">
        <p class="quiet">{t('intro.step', { n })}</p>
        <h2>{t(`intro.${n}.title`)}</h2>
        <p>{t(`intro.${n}.body`)}</p>
      </section>
      <footer class="base stack">
        <button class="plate big" onClick={() => { if (!last) return setStep((step + 1) as 1 | 2); onClose?.(); void store.connect(); }}>
          {t(last ? 'connect' : 'next')}
        </button>
        <div class="pair">
          {(step > 0 || onClose !== null) && (
            <button class="ghost" onClick={() => (step > 0 ? setStep((step - 1) as 0 | 1) : onClose?.())}>{t('back')}</button>
          )}
          <button class="ghost" onClick={() => store.startDemo()}>{t('demo.start')}</button>
        </div>
      </footer>
    </>
  );
}
