import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ProviderId } from '../mail/types';
import { PROVIDER_INFO } from './providers';

type Props = {
  provider: ProviderId;
  email: string | null;
  busy: boolean;
  error?: string;
  /** Why this provider can't be connected yet, if it can't. */
  unavailableReason?: string;
  onConnect: () => void;
  onDisconnect: () => void;
};

export function AccountRow({
  provider,
  email,
  busy,
  error,
  unavailableReason,
  onConnect,
  onDisconnect,
}: Props) {
  const info = PROVIDER_INFO[provider];
  const connected = email !== null;
  const disabled = busy || (!connected && unavailableReason !== undefined);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={[styles.badge, { backgroundColor: info.color }]}>
          <Text style={styles.badgeText}>{info.letter}</Text>
        </View>
        <View style={styles.body}>
          <Text style={styles.label}>{info.label}</Text>
          <Text style={styles.status} numberOfLines={1}>
            {email ?? unavailableReason ?? 'Not connected'}
          </Text>
        </View>
        {busy ? (
          <ActivityIndicator />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${connected ? 'Disconnect' : 'Connect'} ${info.label}`}
            disabled={disabled}
            onPress={connected ? onDisconnect : onConnect}
            style={({ pressed }) => [
              styles.button,
              connected ? styles.buttonQuiet : { backgroundColor: info.color },
              disabled && styles.buttonDisabled,
              pressed && styles.buttonPressed,
            ]}
          >
            <Text style={[styles.buttonText, connected && styles.buttonTextQuiet]}>
              {connected ? 'Disconnect' : 'Connect'}
            </Text>
          </Pressable>
        )}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#F6F7F9',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#fff',
    fontWeight: '700',
  },
  body: {
    flex: 1,
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111',
  },
  status: {
    fontSize: 13,
    color: '#555',
  },
  button: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  buttonQuiet: {
    backgroundColor: '#E4E6EA',
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  buttonPressed: {
    opacity: 0.7,
  },
  buttonText: {
    color: '#fff',
    fontWeight: '600',
  },
  buttonTextQuiet: {
    color: '#222',
  },
  error: {
    fontSize: 13,
    color: '#B3261E',
  },
});
