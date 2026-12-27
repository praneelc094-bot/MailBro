import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ActionKind } from '../mail/types';

const DONE_TEXT: Partial<Record<ActionKind, string>> = {
  trash: 'Moved to Trash',
  archive: 'Archived',
  markRead: 'Marked as read',
};

/** How long the undo offer stays on screen. Undo stays possible later via the log. */
const VISIBLE_MS = 8000;

type Props = {
  kind: ActionKind;
  count: number;
  /** Changes for each new action, restarting the timer. */
  actionKey: string;
  onUndo: () => void;
  onTimeout: () => void;
};

export function UndoBar({ kind, count, actionKey, onUndo, onTimeout }: Props) {
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const timer = setTimeout(onTimeout, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [actionKey, onTimeout]);

  const what = DONE_TEXT[kind] ?? 'Done';
  return (
    <View
      style={[styles.bar, { bottom: insets.bottom + 16 }]}
      accessibilityLiveRegion="polite"
    >
      <Text style={styles.text}>
        {count > 1 ? `${what}: ${count} mails` : what}
      </Text>
      <Pressable
        onPress={onUndo}
        accessibilityRole="button"
        accessibilityLabel={`Undo ${what.toLowerCase()}`}
        hitSlop={12}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Text style={styles.undo}>Undo</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#202124',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    elevation: 6,
  },
  text: {
    color: '#fff',
    fontSize: 15,
  },
  undo: {
    color: '#8AB4F8',
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.6,
  },
});
