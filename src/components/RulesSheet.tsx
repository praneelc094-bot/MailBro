import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { CATEGORY_LABEL } from '../mail/grouping';
import type { SenderRule } from '../mail/senderRules';
import { Sheet } from './Sheet';

type Props = {
  visible: boolean;
  rules: SenderRule[];
  onRemove: (match: string) => void;
  onClose: () => void;
};

/** Every sender rule, with a way to remove each. */
export function RulesSheet({ visible, rules, onRemove, onClose }: Props) {
  return (
    <Sheet visible={visible} title="Sender rules" onClose={onClose}>
      {rules.length === 0 ? (
        <Text style={styles.empty}>
          No rules yet. Tap a mail, then “Always put mail from …” to add one.
        </Text>
      ) : (
        <FlatList
          data={rules}
          keyExtractor={(r) => r.match}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={styles.body}>
                <Text style={styles.match} numberOfLines={1}>
                  {item.match.includes('@') ? item.match : `anyone at ${item.match}`}
                </Text>
                <Text style={styles.category}>→ {CATEGORY_LABEL[item.category]}</Text>
              </View>
              <Pressable
                onPress={() => onRemove(item.match)}
                accessibilityRole="button"
                accessibilityLabel={`Remove rule for ${item.match}`}
                hitSlop={8}
              >
                <Text style={styles.remove}>Remove</Text>
              </Pressable>
            </View>
          )}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  empty: {
    fontSize: 14,
    color: '#555',
    paddingVertical: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E4E8',
  },
  body: {
    flex: 1,
  },
  match: {
    fontSize: 15,
    color: '#111',
  },
  category: {
    fontSize: 13,
    color: '#555',
  },
  remove: {
    fontSize: 14,
    fontWeight: '600',
    color: '#B3261E',
  },
});
