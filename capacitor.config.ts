import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.folio.photobook',
  appName: 'Folio',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // Keep all storage local to a single stable origin inside the Android WebView
    hostname: 'localhost',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#F7F8FA',
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#FFFFFF',
      overlaysWebView: false,
    },
  },
};

export default config;
