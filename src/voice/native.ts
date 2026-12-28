import { requireOptionalNativeModule } from 'expo';
import { TurboModuleRegistry } from 'react-native';

/**
 * True when this app build has the native code voice needs (Vosk and expo-speech).
 * An older development build doesn't; the mic button is then left out.
 */
export const voiceSupported: boolean =
  TurboModuleRegistry.get('Vosk') != null && requireOptionalNativeModule('ExpoSpeech') != null;
