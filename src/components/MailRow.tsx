import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatReceived } from '../lib/text';
import { formatDeadline, type Deadline } from '../mail/deadline';
import type { ActionKind, MailSummary } from '../mail/types';
import { PROVIDER_INFO } from './providers';

const ACTIONS: { kind: ActionKind; label: string; danger?: boolean }[] = [
  { kind: 'markRead', label: 'Mark read' },
  { kind: 'archive', label: 'Archive' },
  { kind: 'trash', label: 'Trash', danger: true },
];

type Props = {
  mail: MailSummary;
  /** The account it's in, if there are several. */
  account?: string;
  /** One-line summary from the on-device model, once it has one. */
  summary?: string;
  /** What the mail wants done by when, if it says and that hasn't passed. */
  deadline?: Deadline | null;
  selected: boolean;
  onPress: (mail: MailSummary) => void;
  onAction: (kind: ActionKind, mail: MailSummary) => void;
  onSenderRule: (mail: MailSummary) => void;
};

export const MailRow = memo(function MailRow({
  mail,
  account,
  summary,
  deadline,
  selected,
  onPress,
  onAction,
  onSenderRule,
}: Props) {
  const info = PROVIDER_INFO[mail.provider];
  return (
    <View style={selected && styles.selected}>
      <Pressable
        onPress={() => onPress(mail)}
        style={styles.row}
        accessibilityRole="button"
        accessibilityState={{ expanded: selected }}
        accessibilityLabel={`${info.label}${account ? `, ${account}` : ''}. From ${mail.fromName}. ${mail.subject}${deadline ? `. Deadline ${formatDeadline(deadline)}` : ''}`}
        accessibilityHint={selected ? 'Hides the actions' : 'Shows actions for this mail'}
      >
        <View style={[styles.stripe, { backgroundColor: info.color }]} />
        <View style={styles.body}>
          <View style={styles.top}>
            <Text style={styles.from} numberOfLines={1}>
              {mail.fromName}
            </Text>
            <Text style={styles.time}>{formatReceived(mail.receivedAt)}</Text>
          </View>
          <Text style={styles.subject} numberOfLines={1}>
            {mail.subject}
          </Text>
          {account ? (
            <Text style={styles.account} numberOfLines={1}>
              in {account}
            </Text>
          ) : null}
          {deadline ? <Text style={styles.deadline}>⏰ Deadline: {formatDeadline(deadline)}</Text> : null}
          {summary ? (
            <Text style={styles.summary} numberOfLines={selected ? 3 : 2} accessibilityLabel={`Summary: ${summary}`}>
              ✦ {summary}
            </Text>
          ) : null}
          {mail.snippet && (selected || !summary) ? (
            <Text style={styles.snippet} numberOfLines={selected ? 3 : 1}>
              {mail.snippet}
            </Text>
          ) : null}
        </View>
      </Pressable>

      {selected ? (
        <View style={styles.actions}>
          {ACTIONS.map(({ kind, label, danger }) => (
            <Pressable
              key={kind}
              onPress={() => onAction(kind, mail)}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${mail.subject}`}
              style={({ pressed }) => [styles.action, danger && styles.actionDanger, pressed && styles.pressed]}
            >
              <Text style={[styles.actionText, danger && styles.actionTextDanger]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {selected ? (
        <Pressable
          onPress={() => onSenderRule(mail)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.ruleLink, pressed && styles.pressed]}
        >
          <Text style={styles.ruleLinkText} numberOfLines={1}>
            Always put mail from {mail.fromName} in…
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  selected: {
    backgroundColor: '#F6F7F9',
    marginHorizontal: -8,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  row: {
    flexDirection: 'row',
    paddingVertical: 10,
    gap: 10,
  },
  stripe: {
    width: 4,
    borderRadius: 2,
  },
  body: {
    flex: 1,
    gap: 2,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  from: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#111',
  },
  time: {
    fontSize: 12,
    color: '#666',
  },
  subject: {
    fontSize: 14,
    color: '#222',
  },
  account: {
    fontSize: 12,
    color: '#666',
  },
  deadline: {
    fontSize: 13,
    fontWeight: '600',
    color: '#8A5A00',
  },
  summary: {
    fontSize: 13,
    color: '#4A3A8C',
  },
  snippet: {
    fontSize: 13,
    color: '#666',
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    paddingLeft: 14,
    paddingBottom: 10,
  },
  action: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#E4E6EA',
  },
  actionDanger: {
    backgroundColor: '#FCE8E6',
  },
  actionText: {
    fontWeight: '600',
    color: '#222',
  },
  actionTextDanger: {
    color: '#B3261E',
  },
  ruleLink: {
    paddingLeft: 14,
    paddingBottom: 12,
  },
  ruleLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0B57D0',
  },
  pressed: {
    opacity: 0.7,
  },
});
