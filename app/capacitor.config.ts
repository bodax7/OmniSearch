import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.omnisearch.app',
  appName: 'OmniSearch',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: {
    // The app calls CapacitorHttp itself for search sources; normal fetch stays untouched.
    CapacitorHttp: { enabled: false },
  },
}
export default config
