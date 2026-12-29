// Reads `aapt2 dump permissions` from stdin. Fails if the finished APK asks for anything unexpected,
// for example because a plugin update brought a new permission along.
import { readFileSync } from 'node:fs';

const ALLOWED = new Set([
  'android.permission.BLUETOOTH', // up to Android 11
  'android.permission.BLUETOOTH_ADMIN', // up to Android 11
  'android.permission.ACCESS_COARSE_LOCATION', // up to Android 11
  'android.permission.ACCESS_FINE_LOCATION', // up to Android 11
  'android.permission.BLUETOOTH_SCAN',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.VIBRATE',
  'app.openofen.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION', // added by AndroidX, internal
]);
const LEGACY_ONLY = /BLUETOOTH'|BLUETOOTH_ADMIN|LOCATION/;

const lines = readFileSync(0, 'utf8').split('\n').filter((l) => l.startsWith('uses-permission'));
const problems = lines.filter((line) => {
  const name = /name='([^']+)'/.exec(line)?.[1];
  if (!ALLOWED.has(name)) return true;
  return LEGACY_ONLY.test(line) && !/maxSdkVersion='30'/.test(line);
});
if (lines.length === 0 || problems.length > 0) {
  console.error(`Unexpected permissions:\n${problems.join('\n') || 'none found, is this an APK?'}`);
  process.exit(1);
}
console.log(`${lines.length} permissions, all expected.`);
