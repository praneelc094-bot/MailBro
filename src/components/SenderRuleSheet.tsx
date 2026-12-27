import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CATEGORY_LABEL, CATEGORY_ORDER, domainOf } from '../mail/grouping';
import type { SenderRule } from '../mail/senderRules';
import type { MailCategory, MailSummary } from '../mail/types';
import { Sheet } from './Sheet';

/** Public mail services: a domain rule here would catch everyone who uses them. */
const PUBLIC_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'yahoo.com', 'yahoo.co.in', 'icloud.com', 'me.com', 'rediffmail.com', 'proton.me', 'protonmail.com',
]);

type Props = {
  mail: MailSummary;
  rules: SenderRule[];
  onSave: (match: string, category: MailCategory) => void;
  onRemove: (match: string) => void;
  onClose: () => void;
};

export function SenderRuleSheet({ mail, rules, onSave, onRemove, onClose }: Props) {
  const address = mail.fromAddress.toLowerCase();
  const domain = domainOf(address);
  const domainAllowed = domain.includes('.') && !PUBLIC_DOMAINS.has(domain);

  const addressRule = rules.find((r) => r.match === address);
  const domainRule = rules.find((r) => r.match === domain);
  const [scope, setScope] = useState<'address' | 'domain'>(
    domainRule && !addressRule && domainAllowed ? 'domain' : 'address',
  );
  const match = scope === 'domain' ? domain : address;
  const current = scope === 'domain' ? domainRule : addressRule;

  return (
    <Sheet visible title={`Sort mail from ${mail.fromName}`} onClose={onClose}>
      {domainAllowed ? (
        <View style={styles.scopes} accessibilityRole="radiogroup">
          {(['address', 'domain'] as const).map((s) => (
            <Pressable
              key={s}
              onPress={() => setScope(s)}
              accessibilityRole="radio"
              accessibilityState={{ checked: scope === s }}
              style={[styles.scope, scope === s && styles.scopeOn]}
            >
              <Text style={[styles.scopeText, scope === s && styles.scopeTextOn]} numberOfLines={1}>
                {s === 'address' ? `Only ${address}` : `Anyone at ${domain}`}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={styles.note}>{address}</Text>
      )}

      <Text style={styles.label}>Always put in</Text>
      <View style={styles.grid}>
        {CATEGORY_ORDER.map((category) => {
          const chosen = current?.category === category;
          return (
            <Pressable
              key={category}
              onPress={() => {
                onSave(match, category);
                onClose();
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: chosen }}
              style={({ pressed }) => [styles.option, chosen && styles.optionOn, pressed && styles.pressed]}
            >
              <Text style={[styles.optionText, chosen && styles.optionTextOn]}>{CATEGORY_LABEL[category]}</Text>
            </Pressable>
          );
        })}
      </View>

      {current ? (
        <Pressable
          onPress={() => {
            onRemove(current.match);
            onClose();
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
        >
          <Text style={styles.removeText}>Remove this rule (use {mail.provider === 'gmail' ? "Gmail's" : "Outlook's"} own sorting)</Text>
        </Pressable>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scopes: {
    gap: 8,
  },
  scope: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D5D8DD',
  },
  scopeOn: {
    borderColor: '#0B57D0',
    backgroundColor: '#E8F0FE',
  },
  scopeText: {
    fontSize: 14,
    color: '#333',
  },
  scopeTextOn: {
    color: '#0B57D0',
    fontWeight: '600',
  },
  note: {
    fontSize: 14,
    color: '#555',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#5F6368',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  option: {
    width: '31%',
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#EEF0F3',
  },
  optionOn: {
    backgroundColor: '#0B57D0',
  },
  optionText: {
    fontWeight: '600',
    color: '#222',
  },
  optionTextOn: {
    color: '#fff',
  },
  remove: {
    paddingVertical: 10,
  },
  removeText: {
    fontSize: 14,
    color: '#B3261E',
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.7,
  },
});
