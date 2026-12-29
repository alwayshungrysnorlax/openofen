import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Permanent once published in a store. Final decision before the first store upload.
  appId: 'app.openofen',
  appName: 'OpenOfen',
  webDir: 'dist',
  loggingBehavior: 'debug',
  backgroundColor: '#123433',
  android: { path: 'native/android', allowMixedContent: false },
  ios: { path: 'native/ios', scheme: 'App' },
  plugins: {
    SystemBars: { insetsHandling: 'css', style: 'DARK' },
    LocalNotifications: { smallIcon: 'ic_stat_oven', iconColor: '#E3B04B' },
  },
};

export default config;
