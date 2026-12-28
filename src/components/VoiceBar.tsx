import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { VoicePhase } from '../hooks/useVoice';

const LABEL: Record<VoicePhase, string> = {
  idle: 'Talk to Hey Mail',
  preparing: 'Cancel',
  listening: 'Done speaking',
  speaking: 'Stop talking',
};

type Props = {
  phase: VoicePhase;
  caption: string | null;
  /** Waiting for a yes or no. */
  asking: boolean;
  /** Leave room for the undo bar below. */
  raised: boolean;
  onPress: () => void;
};

/** The mic button, with what is being heard or said above it. */
export function VoiceBar({ phase, caption, asking, raised, onPress }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.box, { bottom: insets.bottom + (raised ? 84 : 16) }]} pointerEvents="box-none">
      {caption ? (
        <View style={styles.bubble}>
          <Text style={styles.text} numberOfLines={6}>
            {caption}
          </Text>
        </View>
      ) : null}
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={asking && phase === 'listening' ? 'Cancel, change nothing' : LABEL[phase]}
        style={({ pressed }) => [
          styles.button,
          phase === 'listening' && styles.listening,
          phase === 'speaking' && styles.speaking,
          pressed && styles.pressed,
        ]}
      >
        {phase === 'preparing' ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.icon}>{phase === 'speaking' ? '■' : '🎤'}</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'flex-end',
    gap: 10,
  },
  bubble: {
    maxWidth: '90%',
    backgroundColor: '#202124',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    elevation: 6,
  },
  text: {
    color: '#fff',
    fontSize: 15,
  },
  button: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#6A4BC4',
    elevation: 6,
  },
  listening: {
    backgroundColor: '#C5221F',
  },
  speaking: {
    backgroundColor: '#202124',
  },
  icon: {
    fontSize: 26,
    color: '#fff',
  },
  pressed: {
    opacity: 0.7,
  },
});
