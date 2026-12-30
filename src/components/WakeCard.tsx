import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

type Props = {
  on: boolean;
  error: string | null;
  /** It may open its popup over other apps and the lock screen. */
  popupAllowed: boolean;
  onToggle: (on: boolean) => void;
  onAllowPopup: () => void;
};

/** The switch for starting a conversation by saying "Hey Mail". */
export function WakeCard({ on, error, popupAllowed, onToggle, onAllowPopup }: Props) {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.body}>
          <Text style={styles.title}>Say “Hey Mail”</Text>
          <Text style={styles.status}>
            {on
              ? popupAllowed
                ? 'Listening, also with the screen off. A locked phone asks you to unlock before I listen for a command.'
                : 'Listening, but I can only answer while this app is open.'
              : 'Start talking without touching the phone. It listens in the background, only on this phone.'}
          </Text>
        </View>
        <Switch value={on} onValueChange={onToggle} accessibilityLabel="Listen for Hey Mail" />
      </View>
      {on && !popupAllowed ? (
        <Pressable
          onPress={onAllowPopup}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.buttonText}>Allow the popup over other apps</Text>
        </Pressable>
      ) : null}
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#F3F0FA',
    borderRadius: 12,
    padding: 12,
    gap: 8,
    marginTop: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  body: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111',
  },
  status: {
    fontSize: 13,
    color: '#444',
  },
  button: {
    alignSelf: 'flex-start',
    backgroundColor: '#5B3FA8',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  pressed: {
    opacity: 0.7,
  },
  buttonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  error: {
    fontSize: 13,
    color: '#B3261E',
  },
});
