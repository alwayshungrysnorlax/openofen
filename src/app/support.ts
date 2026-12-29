/** Can this browser or app talk to an oven at all? */
export type Support = 'yes' | 'ios-browser' | 'insecure' | 'no-bluetooth';

export function bluetoothSupport(env: {
  native: boolean; secure: boolean; hasBluetooth: boolean; userAgent: string; touchPoints: number;
}): Support {
  if (env.native || (env.secure && env.hasBluetooth)) return 'yes';
  // iPads pretend to be Macs, but Macs have no touch screen.
  if (/iPhone|iPad|iPod/.test(env.userAgent) || (/Macintosh/.test(env.userAgent) && env.touchPoints > 1)) return 'ios-browser';
  return env.secure ? 'no-bluetooth' : 'insecure';
}
