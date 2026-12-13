import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.horus.opencode',
  appName: 'Horus',
  webDir: 'dist',
  // Load the deployed Horus/OpenCode backend so relative API calls and WebSocket streaming use HTTPS.
  server: {
    url: 'https://horus-1.ai.studio',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#F8F9FA',
    },
  },
};

export default config;
