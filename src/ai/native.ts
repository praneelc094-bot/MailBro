import { requireOptionalNativeModule } from 'expo';
import { TurboModuleRegistry } from 'react-native';

/**
 * True when this app build has the native code summaries need (llama.rn and
 * expo-file-system). An older development build running newer JavaScript from
 * Metro doesn't; summaries then stay off instead of crashing the app.
 */
export const summariesSupported: boolean =
  TurboModuleRegistry.get('RNLlama') != null && requireOptionalNativeModule('FileSystem') != null;
