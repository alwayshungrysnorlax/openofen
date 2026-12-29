import { App as Native } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { effect, signal } from '@preact/signals';
import { render } from 'preact';
import { attachEffects } from '../app/effects';
import { loadSettings } from '../app/settings';
import { Store } from '../app/store';
import { bluetoothSupport } from '../app/support';
import { Diagnostics } from '../core/diagnostics';
import { BleTransport } from '../transport/ble';
import { systemClock } from '../transport/clock';
import { App } from './App';
import { createUi, UiContext } from './context';
import './tokens.css';
import './app.css';

const TICK_MS = 250;

function launch(root: HTMLElement): void {
  const native = Capacitor.isNativePlatform();
  const diagnostics = new Diagnostics(() => new Date());
  // The id is written through the store, so that settings have a single owner.
  const real = new BleTransport({
    get: () => store.settings.value.deviceId,
    set: (deviceId) => store.updateSettings({ deviceId }),
  }, (word) => diagnostics.event(word));
  const store: Store = new Store({
    clock: systemClock, storage: localStorage, real, diagnostics, settings: loadSettings(localStorage),
  });
  const support = bluetoothSupport({
    native, secure: window.isSecureContext, hasBluetooth: 'bluetooth' in navigator,
    userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints,
  });
  const ui = createUi(store, support);
  const sheet = signal(false);

  // A malicious page could place this app invisibly under its own buttons.
  if (window.top !== window.self) {
    root.textContent = ui.t('framed');
    return;
  }

  effect(() => {
    document.documentElement.lang = ui.language.value;
    document.documentElement.dataset.theme = store.settings.value.theme;
    document.title = ui.t('title');
  });
  attachEffects(store, () => ui.t);
  setInterval(() => {
    if (!document.hidden) store.tick();
  }, TICK_MS);
  document.addEventListener('visibilitychange', () => store.setVisible(!document.hidden));

  if (native) {
    void Native.addListener('backButton', () => {
      if (sheet.value) sheet.value = false;
      else void Native.minimizeApp();
    });
  } else if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }

  render(<UiContext.Provider value={ui}><App sheet={sheet} /></UiContext.Provider>, root);
  if (native) void store.resume();
}

const root = document.getElementById('app');
if (root !== null) launch(root);
