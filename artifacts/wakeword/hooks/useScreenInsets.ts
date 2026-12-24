import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Room to leave for the status bar and the navigation bar, with stand-ins for the web preview. */
export function useScreenInsets() {
  const insets = useSafeAreaInsets();
  return Platform.OS === 'web'
    ? { top: Math.max(insets.top, 67), bottom: 34 }
    : { top: insets.top, bottom: insets.bottom };
}
