import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { interpretRequest } from '../ai/summarizer';
import { severalGoogleAccounts } from '../auth/google';
import { AccountRow } from '../components/AccountRow';
import { AiCard } from '../components/AiCard';
import { GroupHeader } from '../components/GroupHeader';
import { MailRow } from '../components/MailRow';
import { RulesSheet } from '../components/RulesSheet';
import { SenderRuleSheet } from '../components/SenderRuleSheet';
import { SpeechCard } from '../components/SpeechCard';
import { SyncStatus } from '../components/SyncStatus';
import { UndoBar } from '../components/UndoBar';
import { VoiceBar } from '../components/VoiceBar';
import { WakeCard } from '../components/WakeCard';
import { useDeadlines } from '../hooks/useDeadlines';
import { useInbox } from '../hooks/useInbox';
import { useSpeechEngine } from '../hooks/useSpeechEngine';
import { useSummaries } from '../hooks/useSummaries';
import { useVoice } from '../hooks/useVoice';
import { useWakeWord } from '../hooks/useWakeWord';
import { accountKey, accountsOf, shortName } from '../mail/accounts';
import type { Deadline } from '../mail/deadline';
import { describeSenders, type MailGroup } from '../mail/grouping';
import { mailKey, type ActionKind, type MailCategory, type MailSummary, type ProviderId } from '../mail/types';
import { voiceSupported } from '../voice/native';
import { wakeSupported } from '../voice/wake';

const PROVIDERS: ProviderId[] = ['gmail', 'outlook'];

const BATCH_VERB: Partial<Record<ActionKind, string>> = {
  markRead: 'Mark as read',
  archive: 'Archive',
  trash: 'Move to Trash',
};

/** A deadline that hasn't passed yet. */
function upcoming(deadline: Deadline | null | undefined) {
  return deadline && deadline.at >= Date.now() ? deadline : null;
}

function Separator() {
  return <View style={styles.separator} />;
}

export default function Inbox() {
  const inbox = useInbox();
  const { accounts, perform, undoNewest, refresh, addRule, removeRule } = inbox;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // Primary starts open; the other groups start folded so the overview fits on screen.
  const [expanded, setExpanded] = useState<Set<MailCategory>>(() => new Set(['primary']));
  const [ruleFor, setRuleFor] = useState<MailSummary | null>(null);
  const [showRules, setShowRules] = useState(false);

  const anyConnected = inbox.accounts.length > 0;
  // Only claim the inbox is empty when every connected account actually loaded.
  const loadedCleanly = Object.keys(inbox.errors).length === 0;

  // Summarise in the order mails are shown: Primary first, newest first.
  const ordered = useMemo(() => inbox.groups.flatMap((g) => g.mails), [inbox.groups]);
  const ai = useSummaries(ordered);
  const { summaries, setPaused } = ai;
  const deadlines = useDeadlines(ordered);
  const modelUri = ai.model?.uri;
  const wake = useWakeWord();
  const speech = useSpeechEngine();
  const { toggle: toggleWake } = wake;
  const voice = useVoice(
    useMemo(() => ({ groups: inbox.groups, accounts, summaries, deadlines }), [inbox.groups, accounts, summaries, deadlines]),
    useMemo(
      () => ({
        perform,
        undoNewest,
        refresh,
        addRule,
        turnWakeOff: () => toggleWake(false),
        interpret: modelUri
          ? (said: string, perhaps: string, senders: string[]) => interpretRequest(modelUri, said, perhaps, senders)
          : null,
      }),
      [perform, undoNewest, refresh, addRule, toggleWake, modelUri],
    ),
  );
  const voiceBusy = voice.phase !== 'idle';
  useEffect(() => setPaused(voiceBusy), [setPaused, voiceBusy]);

  const sections = useMemo(
    () =>
      inbox.groups.map((group) => ({
        group,
        key: group.category,
        data: expanded.has(group.category) ? group.mails : [],
      })),
    [inbox.groups, expanded],
  );

  const toggleMail = useCallback((mail: MailSummary) => {
    const key = mailKey(mail);
    setSelectedKey((current) => (current === key ? null : key));
  }, []);

  const toggleGroup = useCallback((group: MailGroup) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(group.category)) next.delete(group.category);
      else next.add(group.category);
      return next;
    });
  }, []);

  const act = useCallback(
    (kind: ActionKind, mail: MailSummary) => {
      setSelectedKey(null);
      void perform(kind, [mail]);
    },
    [perform],
  );

  // A whole group at once: say exactly what will happen and wait for a yes first.
  const confirmBatch = useCallback(
    (kind: ActionKind, group: MailGroup) => {
      const verb = BATCH_VERB[kind] ?? kind;
      const mails = group.mails; // act on exactly what was shown in the question
      const n = mails.length;
      const places = accountsOf(mails).length;
      Alert.alert(
        `${verb}: ${n} ${group.label} ${n === 1 ? 'mail' : 'mails'}?`,
        `From ${describeSenders(group.senders, 5)}.${places > 1 ? ` In ${places} accounts.` : ''}\n\nYou can undo this right after.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: verb,
            style: kind === 'trash' ? 'destructive' : 'default',
            onPress: () => {
              setSelectedKey(null);
              void perform(kind, mails);
            },
          },
        ],
      );
    },
    [perform],
  );

  const renderItem = useCallback(
    ({ item }: { item: MailSummary }) => (
      <MailRow
        mail={item}
        account={accounts.length > 1 ? shortName(item.account, accounts) : undefined}
        summary={summaries.get(mailKey(item))}
        deadline={upcoming(deadlines.get(mailKey(item)))}
        selected={selectedKey === mailKey(item)}
        onPress={toggleMail}
        onAction={act}
        onSenderRule={setRuleFor}
      />
    ),
    [accounts, selectedKey, summaries, deadlines, toggleMail, act],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: { group: MailGroup } }) => (
      <GroupHeader
        group={section.group}
        expanded={expanded.has(section.group.category)}
        onToggle={toggleGroup}
        onBatch={confirmBatch}
      />
    ),
    [expanded, toggleGroup, confirmBatch],
  );

  if (inbox.restoring) {
    return (
      <SafeAreaView style={[styles.screen, styles.center]}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  const header = (
    <View style={styles.header}>
      <Text style={styles.title}>Hey Mail</Text>
      <Text style={styles.subtitle}>
        {anyConnected ? `${inbox.mails.length} unread` : 'Connect an account to begin'}
      </Text>
      <SyncStatus
        pending={inbox.pending}
        failures={inbox.failures}
        onDismissFailures={inbox.dismissFailures}
      />
      <View style={styles.accounts}>
        {inbox.accounts.map((account) => {
          const key = accountKey(account);
          const error = inbox.errors[key];
          return (
            <AccountRow
              key={key}
              provider={account.provider}
              email={account.account}
              busy={inbox.busy === key}
              error={error?.message}
              onConnect={() => undefined}
              onDisconnect={() => inbox.disconnect(account)}
              onSignInAgain={error?.signIn ? () => inbox.connect(account.provider, account.account) : undefined}
            />
          );
        })}
        {PROVIDERS.filter((provider) => !inbox.accounts.some((a) => a.provider === provider)).map((provider) => (
          <AccountRow
            key={provider}
            provider={provider}
            email={null}
            busy={inbox.busy === provider}
            error={inbox.errors[provider]?.message}
            unavailableReason={
              provider === 'outlook' && !inbox.outlookConfigured
                ? 'Not set up: add EXPO_PUBLIC_MS_CLIENT_ID to .env.local'
                : undefined
            }
            onConnect={() => inbox.connect(provider)}
            onDisconnect={() => undefined}
          />
        ))}
        {severalGoogleAccounts && inbox.accounts.some((a) => a.provider === 'gmail') ? (
          <View>
            <Pressable
              onPress={() => inbox.connect('gmail')}
              disabled={inbox.busy !== null}
              accessibilityRole="button"
              style={styles.rulesLink}
            >
              <Text style={styles.rulesLinkText}>
                {inbox.busy === 'gmail' ? 'Adding a Google account…' : '+ Add another Google account'}
              </Text>
            </Pressable>
            {inbox.errors.gmail ? <Text style={styles.addError}>{inbox.errors.gmail.message}</Text> : null}
          </View>
        ) : null}
      </View>
      {anyConnected && !ai.checking ? (
        <AiCard
          supported={ai.supported}
          model={ai.model}
          importing={ai.importing}
          working={ai.working}
          error={ai.error}
          done={ai.done}
          total={ai.total}
          onImport={() => void ai.importModelFile()}
          onRemove={() => void ai.deleteModel()}
          onRetry={ai.retry}
        />
      ) : null}
      {speech.status && anyConnected ? (
        <SpeechCard status={speech.status} progress={speech.progress} message={speech.message} onDownload={speech.download} />
      ) : null}
      {wakeSupported && voiceSupported && anyConnected ? (
        <WakeCard
          on={wake.on}
          error={wake.error}
          popupAllowed={wake.popupAllowed}
          onToggle={wake.toggle}
          onAllowPopup={wake.allowPopup}
        />
      ) : null}
      {anyConnected ? (
        <Pressable onPress={() => setShowRules(true)} accessibilityRole="button" style={styles.rulesLink}>
          <Text style={styles.rulesLinkText}>
            Sender rules{inbox.rules.length > 0 ? ` (${inbox.rules.length})` : ''}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <SectionList
        sections={sections}
        keyExtractor={mailKey}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        stickySectionHeadersEnabled={false}
        extraData={selectedKey}
        ListHeaderComponent={header}
        ListEmptyComponent={
          anyConnected && !inbox.refreshing && loadedCleanly ? (
            <Text style={styles.empty}>No unread mail.</Text>
          ) : undefined
        }
        ItemSeparatorComponent={Separator}
        refreshControl={
          <RefreshControl refreshing={inbox.refreshing} onRefresh={inbox.refresh} />
        }
        contentContainerStyle={styles.list}
      />

      {inbox.lastAction ? (
        <UndoBar
          kind={inbox.lastAction.kind}
          count={inbox.lastAction.count}
          actionKey={inbox.lastAction.ids.join(',')}
          onUndo={inbox.undoLast}
          onTimeout={inbox.dismissUndo}
        />
      ) : null}

      {voiceSupported && anyConnected ? (
        <VoiceBar
          phase={voice.phase}
          caption={voice.caption}
          asking={voice.asking}
          raised={inbox.lastAction !== null}
          onPress={voice.tap}
        />
      ) : null}

      {ruleFor ? (
        <SenderRuleSheet
          mail={ruleFor}
          rules={inbox.rules}
          onSave={(match, category) => void addRule(match, category)}
          onRemove={(match) => void removeRule(match)}
          onClose={() => setRuleFor(null)}
        />
      ) : null}

      <RulesSheet
        visible={showRules}
        rules={inbox.rules}
        onRemove={(match) => void removeRule(match)}
        onClose={() => setShowRules(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#fff',
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    paddingHorizontal: 16,
    // Room for the undo bar and mic button, so they never cover the last mail.
    paddingBottom: 168,
  },
  header: {
    paddingTop: 12,
    gap: 4,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#111',
  },
  subtitle: {
    fontSize: 15,
    color: '#555',
  },
  accounts: {
    marginTop: 12,
    gap: 8,
  },
  rulesLink: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
  },
  addError: {
    fontSize: 13,
    color: '#B3261E',
  },
  rulesLinkText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0B57D0',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E2E4E8',
  },
  empty: {
    textAlign: 'center',
    color: '#666',
    marginTop: 32,
  },
});
