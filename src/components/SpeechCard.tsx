import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { EngineStatus } from '../voice/listen';

type Props = {
  status: EngineStatus;
  /** While downloading, in percent. */
  progress: number | null;
  message: string | null;
  onDownload: (language: string) => void;
};

const LANGUAGES: Record<string, string> = { 'en-IN': 'English (India)', 'en-US': 'English (US)', 'en-GB': 'English (UK)' };
const nameOf = (language: string | null) => (language ? (LANGUAGES[language] ?? language) : 'English');

function describe({ state, language }: EngineStatus): string {
  switch (state) {
    case 'ready':
      return `Uses your phone's own offline speech engine, in ${nameOf(language)}. You can talk freely.`;
    case 'downloading':
      return 'Your phone is downloading its speech language. Until then, use short commands.';
    case 'downloadable':
      return 'To understand free speech, your phone has to download its speech language once. Until then, use short commands.';
    case 'missing':
      return "This phone has no offline speech engine I can use, so I only understand short commands, like “sort my mail”.";
  }
}

/** How Hey Mail hears speech, and the button for the phone's speech language. */
export function SpeechCard({ status, progress, message, onDownload }: Props) {
  const { downloadable } = status;
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Hearing you</Text>
      <Text style={styles.status}>{describe(status)}</Text>
      {progress !== null ? (
        <Text style={styles.status}>Downloading… {progress}%</Text>
      ) : downloadable ? (
        <Pressable
          onPress={() => onDownload(downloadable)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.buttonText}>Download {nameOf(downloadable)}</Text>
        </Pressable>
      ) : null}
      {message ? (
        <Text style={styles.status} accessibilityLiveRegion="polite">
          {message}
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
});
