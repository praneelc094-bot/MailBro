import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ActionRecord } from '../actions/types';

type Props = {
  pending: ActionRecord[];
  failures: ActionRecord[];
  onDismissFailures: () => void;
};

function changes(n: number) {
  return n === 1 ? '1 change' : `${n} changes`;
}

/** One line on queued changes: waiting to sync, and any the server refused. */
export function SyncStatus({ pending, failures, onDismissFailures }: Props) {
  if (pending.length === 0 && failures.length === 0) return null;

  // The oldest waiting change says why the queue is stuck, if it is.
  const reason = pending.find((a) => a.lastError)?.lastError;

  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      {pending.length > 0 ? (
        <Text style={styles.pending}>
          {changes(pending.length)} waiting to sync
          {reason ? ` · ${/network request failed/i.test(reason) ? 'offline, will retry' : reason}` : '…'}
        </Text>
      ) : null}
      {failures.length > 0 ? (
        <View style={styles.failureRow}>
          <Text style={styles.failure}>
            {changes(failures.length)} couldn&apos;t be saved: {failures[0].lastError}
          </Text>
          <Pressable onPress={onDismissFailures} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.dismiss}>Dismiss</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    marginTop: 4,
    gap: 4,
  },
  pending: {
    fontSize: 13,
    color: '#8A5A00',
  },
  failureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  failure: {
    flex: 1,
    fontSize: 13,
    color: '#B3261E',
  },
  dismiss: {
    fontSize: 13,
    fontWeight: '700',
    color: '#B3261E',
  },
});
