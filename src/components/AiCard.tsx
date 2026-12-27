import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ModelInfo } from '../ai/modelFile';

type Props = {
  /** False when this app build lacks the native code (an older development build). */
  supported: boolean;
  model: ModelInfo | null;
  importing: boolean;
  working: boolean;
  error: string | null;
  done: number;
  total: number;
  onImport: () => void;
  onRemove: () => void;
  onRetry: () => void;
};

function megabytes(bytes: number) {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

/** Status and controls for the on-phone summary model. */
export function AiCard({ supported, model, importing, working, error, done, total, onImport, onRemove, onRetry }: Props) {
  if (!supported) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>On-phone summaries</Text>
        <Text style={styles.status}>Install the latest Hey Mail build to use summaries.</Text>
      </View>
    );
  }

  let status: string;
  if (importing) status = 'Copying the model into the app… this can take a minute.';
  else if (!model) status = 'Copy gemma-3-1b-it-Q4_K_M.gguf to this phone, then import it. It never leaves the phone.';
  else if (working) status = `Summarising… ${done} of ${total} done`;
  else if (total === 0) status = 'Ready';
  else status = `${done} of ${total} summarised`;

  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <View style={styles.row}>
        <View style={styles.body}>
          <Text style={styles.title}>On-phone summaries</Text>
          {model ? (
            <Text style={styles.model} numberOfLines={1}>
              {model.name} · {megabytes(model.sizeBytes)}
            </Text>
          ) : null}
          <Text style={styles.status}>{status}</Text>
        </View>
        {importing || working ? <ActivityIndicator /> : null}
        {!model && !importing ? (
          <Pressable
            onPress={onImport}
            accessibilityRole="button"
            style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          >
            <Text style={styles.buttonText}>Import model</Text>
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <View style={styles.errorRow}>
          <Text style={styles.error}>{error}</Text>
          {model ? (
            <Pressable onPress={onRetry} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.link}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {model && !importing ? (
        <Pressable onPress={onRemove} accessibilityRole="button" hitSlop={8} style={styles.remove}>
          <Text style={styles.removeText}>Remove model ({megabytes(model.sizeBytes)})</Text>
        </Pressable>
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
  model: {
    fontSize: 12,
    color: '#5F6368',
  },
  status: {
    fontSize: 13,
    color: '#444',
  },
  button: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#6A4BC4',
  },
  buttonText: {
    color: '#fff',
    fontWeight: '600',
  },
  errorRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  error: {
    flex: 1,
    fontSize: 13,
    color: '#B3261E',
  },
  link: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0B57D0',
  },
  remove: {
    alignSelf: 'flex-start',
  },
  removeText: {
    fontSize: 13,
    color: '#5F6368',
    textDecorationLine: 'underline',
  },
  pressed: {
    opacity: 0.7,
  },
});
