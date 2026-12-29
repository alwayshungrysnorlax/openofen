import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import pkg from './package.json' with { type: 'json' };

const contentSecurityPolicy = (native: boolean): Plugin => {
  // iOS serves the app from capacitor://localhost, which older WebKit versions do not match with 'self'.
  const self = native ? "'self' capacitor://localhost" : "'self'";
  const csp = [
    "default-src 'none'",
    ...['script', 'style', 'img', 'font', 'connect', 'manifest', 'worker'].map((kind) => `${kind}-src ${self}`),
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'content-security-policy',
    apply: 'build', // the dev server needs inline styles and a web socket
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
    ],
  };
};

/** Licence texts of everything that is shipped to users. */
const thirdPartyLicences = (): Plugin => ({
  name: 'third-party-licences',
  apply: 'build',
  generateBundle() {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as {
      packages: Record<string, { dev?: boolean; version?: string; license?: string }>;
    };
    const parts = Object.entries(lock.packages)
      .filter(([path, p]) => path !== '' && p.dev !== true && existsSync(path))
      .map(([path, p]) => {
        const file = readdirSync(path).find((name) => /^licen[cs]e/i.test(name));
        const text = file === undefined ? '' : readFileSync(`${path}/${file}`, 'utf8').trim();
        return `${path.replace('node_modules/', '')} ${p.version ?? ''} (${p.license ?? ''})\n\n${text}`;
      });
    parts.unshift(`OpenOfen\n\n${readFileSync('LICENSE', 'utf8').trim()}`);
    parts.push(`Barlow Semi Condensed (OFL-1.1)\n\n${readFileSync('src/ui/fonts/OFL.txt', 'utf8').trim()}`);
    this.emitFile({ type: 'asset', fileName: 'third-party.txt', source: `${parts.join(`\n\n${'-'.repeat(40)}\n\n`)}\n` });
  },
});

/** Offline copy for the installed web app. A new version is used from the next launch on. */
const serviceWorker = (): Plugin => ({
  name: 'service-worker',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const files = ['./', ...Object.keys(bundle).filter((f) => f !== 'index.html'), ...readdirSync('public')].sort();
    const hash = createHash('sha256');
    for (const file of Object.values(bundle)) hash.update(file.type === 'chunk' ? file.code : file.source);
    for (const file of readdirSync('public')) hash.update(readFileSync(`public/${file}`));
    const source = readFileSync('src/sw.js', 'utf8')
      .replace('__VERSION__', hash.digest('hex').slice(0, 12))
      .replace('[/* FILES */]', JSON.stringify(files));
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
});

export default defineConfig(({ mode }) => ({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [contentSecurityPolicy(mode === 'native'), thirdPartyLicences(), ...(mode === 'native' ? [] : [serviceWorker()])],
  build: { target: ['chrome111', 'safari16.4'], modulePreload: { polyfill: false }, assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.ts'] },
}));
