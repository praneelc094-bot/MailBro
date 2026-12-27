import { Pressable, StyleSheet, Text, View } from 'react-native';

import { describeSenders, type MailGroup } from '../mail/grouping';
import type { ActionKind } from '../mail/types';

const BATCH: { kind: ActionKind; label: string; danger?: boolean }[] = [
  { kind: 'markRead', label: 'Read all' },
  { kind: 'archive', label: 'Archive all' },
  { kind: 'trash', label: 'Trash all', danger: true },
];

type Props = {
  group: MailGroup;
  expanded: boolean;
  onToggle: (group: MailGroup) => void;
  onBatch: (kind: ActionKind, group: MailGroup) => void;
};

export function GroupHeader({ group, expanded, onToggle, onBatch }: Props) {
  const count = group.mails.length;
  return (
    <View style={styles.box}>
      <Pressable
        onPress={() => onToggle(group)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${group.label}, ${count} unread, from ${describeSenders(group.senders)}`}
        accessibilityHint={expanded ? 'Hides these mails' : 'Shows these mails'}
        style={styles.top}
      >
        <View style={styles.titleRow}>
          <Text style={styles.title}>{group.label}</Text>
          <Text style={styles.count}>{count}</Text>
          <Text style={styles.chevron}>{expanded ? '▾' : '▸'}</Text>
        </View>
        <Text style={styles.senders} numberOfLines={2}>
          {describeSenders(group.senders)}
        </Text>
      </Pressable>
      <View style={styles.actions}>
        {BATCH.map(({ kind, label, danger }) => (
          <Pressable
            key={kind}
            onPress={() => onBatch(kind, group)}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${count} ${group.label} mails`}
            style={({ pressed }) => [styles.action, danger && styles.actionDanger, pressed && styles.pressed]}
          >
            <Text style={[styles.actionText, danger && styles.actionTextDanger]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#D5D8DD',
    gap: 8,
  },
  top: {
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111',
  },
  count: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
    backgroundColor: '#5F6368',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  chevron: {
    marginLeft: 'auto',
    fontSize: 16,
    color: '#5F6368',
  },
  senders: {
    fontSize: 13,
    color: '#555',
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  action: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#EEF0F3',
  },
  actionDanger: {
    backgroundColor: '#FCE8E6',
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#222',
  },
  actionTextDanger: {
    color: '#B3261E',
  },
  pressed: {
    opacity: 0.7,
  },
});
