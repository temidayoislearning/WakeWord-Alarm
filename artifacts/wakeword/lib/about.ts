import Constants from 'expo-constants';

/** With the build number, so that testers can tell one version from the next. The build sets it. */
const BUILD = process.env.EXPO_PUBLIC_BUILD;
export const APP_VERSION = `${Constants.expoConfig?.version ?? ''}${BUILD ? ` (${BUILD})` : ''}`;

/** Google Play needs this link in the app as well as in the store. It works once PRIVACY.md is on main. */
export const PRIVACY_URL = 'https://github.com/temidayoislearning/WakeWord-Alarm/blob/main/PRIVACY.md';

/** Everyone who has the app can see this, so it stays empty until the owner picks an address to publish. */
export const SUPPORT_EMAIL = '';
