import { and, count, desc, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { useLiveQuery } from '@/db/use-live-query';
import { useEffect, useMemo, useState } from 'react';

import { db } from '@/db/client';
import { contacts, conversations, messages, profiles } from '@/db/schema';
import { rememberConversationSnapshot } from '@/lib/conversation/conversation-snapshot-cache';
import { inboxFilter, inboxOrder } from '@/services/conversation/inbox';
import { MESSAGE_EXPIRATION_TAG } from '@/lib/nostr/disappearing-message';
import {
  isConversationDeletionHidden,
  useConversationDeletionStore,
} from '@/stores/conversation-deletion.store';
import { useUnreadCount, useUnreadIndicatorsEnabled } from '@/stores/unread-count.store';

export type ConversationWithLast = {
  conversation: typeof conversations.$inferSelect;
  peerProfile?: Pick<
    typeof profiles.$inferSelect,
    'pubkey' | 'name' | 'displayName' | 'picture'
  > | null;
  peerContact?: Pick<typeof contacts.$inferSelect, 'accountPubkey' | 'pubkey' | 'petname'> | null;
  lastMessageContent: string | null;
  lastMessageKind: number | null;
  lastMessageTags: string[][] | null;
  lastMessageSenderPubkey: string | null;
  reactionPreviewEvent?: { content: string; tags: string[][] } | null;
};

/**
 * Conversations the user has actively engaged with — the **contact** view.
 * No message join (lighter / fewer re-renders) since Contacts page just shows
 * avatar + name.
 */
export function useContactConversations(accountPubkey: string) {
  const { data } = useLiveQuery(
    db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          eq(conversations.deleted, false),
          eq(conversations.hasReplied, true),
        ),
      )
      .orderBy(desc(conversations.updatedOrderAt), desc(conversations.conversationKey)),
    [accountPubkey],
  );
  return data ?? [];
}

const previewReaction = alias(messages, 'preview_reaction');
const currentTimeMs = sql`unixepoch() * 1000`;

// Match the owning account: two accounts can share the same rumor ID.
// Legacy read-triggered timers keep their original preview privacy.
export const conversationLastMessageJoin = and(
  eq(messages.accountPubkey, conversations.accountPubkey),
  eq(messages.id, conversations.lastMessageId),
  eq(messages.deleted, false),
  or(isNull(messages.expiresAt), gt(messages.expiresAt, currentTimeMs)),
  or(
    isNull(messages.disappearAfterSeconds),
    sql`exists (select 1 from json_each(${messages.tags}) as preview_tag
      where json_extract(preview_tag.value, '$[0]') = ${MESSAGE_EXPIRATION_TAG})`,
  ),
);

function selectConversationsWithLast(accountPubkey: string, onlyReplied: boolean) {
  return db
    .select({
      conversation: conversations,
      // Carry just the display fields to the first paint. Visible rows still
      // subscribe to subsequent changes without invalidating the entire inbox.
      peerProfile: {
        pubkey: profiles.pubkey,
        name: profiles.name,
        displayName: profiles.displayName,
        picture: profiles.picture,
      },
      peerContact: {
        accountPubkey: contacts.accountPubkey,
        pubkey: contacts.pubkey,
        petname: contacts.petname,
      },
      lastMessageContent: messages.content,
      lastMessageKind: messages.kind,
      lastMessageTags: messages.tags,
      lastMessageSenderPubkey: messages.senderPubkey,
      reactionPreviewEvent: { content: previewReaction.content, tags: previewReaction.tags },
    })
    .from(conversations)
    .leftJoin(
      profiles,
      and(isNull(conversations.groupId), eq(profiles.pubkey, conversations.conversationKey)),
    )
    .leftJoin(
      contacts,
      and(
        isNull(conversations.groupId),
        eq(contacts.accountPubkey, conversations.accountPubkey),
        eq(contacts.pubkey, conversations.conversationKey),
      ),
    )
    .leftJoin(messages, conversationLastMessageJoin)
    .leftJoin(
      previewReaction,
      and(
        eq(conversations.reactionPreviewPending, true),
        eq(previewReaction.accountPubkey, conversations.accountPubkey),
        eq(previewReaction.conversationKey, conversations.conversationKey),
        eq(previewReaction.id, conversations.reactionPreviewEventId),
        eq(previewReaction.deleted, false),
        or(isNull(previewReaction.expiresAt), gt(previewReaction.expiresAt, currentTimeMs)),
        or(
          isNull(messages.id),
          gt(conversations.reactionPreviewOrderAt, messages.orderAt),
          and(
            eq(conversations.reactionPreviewOrderAt, messages.orderAt),
            lt(previewReaction.id, messages.id),
          ),
        ),
      ),
    )
    .where(inboxFilter(accountPubkey, onlyReplied))
    .orderBy(...inboxOrder());
}

export type ConversationListResult = {
  conversations: ConversationWithLast[];
  /** False until the live query first resolves — `data` starts as `[]`, so use
   * this (not `conversations.length`) to tell "still loading" from "empty" and
   * avoid flashing an empty state. See docs/DESIGN.md §11. */
  loaded: boolean;
};

export type ConversationResult = {
  conversation: typeof conversations.$inferSelect | null;
  /** False until the live query has resolved, so callers can distinguish a
   * missing row from a row whose request status is not known yet. */
  loaded: boolean;
};

/**
 * Session-memory warm cache for the main inbox. Resolved live results refresh
 * it; cold database reads stay asynchronous so render never blocks on I/O.
 */
const inboxWarmCache = new Map<string, ConversationWithLast[]>();

/** Last reconciled list per account — the baseline the next resolve is merged
 * against. Module-scoped like the warm cache above; reconciliation is
 * idempotent, so a re-render merging the same input is a no-op. */
const inboxReconciledCache = new Map<string, ConversationWithLast[]>();

function rememberConversationList(items: readonly ConversationWithLast[]): void {
  for (const item of items) rememberConversationSnapshot(item.conversation);
}

function warmMainInbox(accountPubkey: string): ConversationWithLast[] {
  return inboxWarmCache.get(accountPubkey) ?? [];
}

/** Row-content equality for reconciliation. `lastMessageTags` gets a fresh array
 * identity on every resolve, so compare it by value; conversation columns are
 * all scalars, so a field-wise `!==` is exact. */
function sameConversationWithLast(a: ConversationWithLast, b: ConversationWithLast): boolean {
  if (
    a.peerContact?.petname !== b.peerContact?.petname ||
    a.peerProfile?.pubkey !== b.peerProfile?.pubkey ||
    a.peerProfile?.displayName !== b.peerProfile?.displayName ||
    a.peerProfile?.name !== b.peerProfile?.name ||
    a.peerProfile?.picture !== b.peerProfile?.picture ||
    a.lastMessageContent !== b.lastMessageContent ||
    a.lastMessageKind !== b.lastMessageKind ||
    a.lastMessageSenderPubkey !== b.lastMessageSenderPubkey ||
    a.reactionPreviewEvent?.content !== b.reactionPreviewEvent?.content ||
    JSON.stringify(a.reactionPreviewEvent?.tags) !== JSON.stringify(b.reactionPreviewEvent?.tags) ||
    JSON.stringify(a.lastMessageTags) !== JSON.stringify(b.lastMessageTags)
  ) {
    return false;
  }

  const ac = a.conversation;
  const bc = b.conversation;
  for (const key of Object.keys(ac) as (keyof typeof ac)[]) {
    if (ac[key] !== bc[key]) return false;
  }
  return true;
}

/**
 * Reuse unchanged rows — and the whole array when nothing changed — across live
 * resolves. The inbox stays mounted below a pushed chat and its query re-runs on
 * every conversations-table write mid-transition; stable identities let the
 * memoized rows (and a fully unchanged list) skip those renders.
 */
function reconcileConversationList(
  previous: ConversationWithLast[],
  next: ConversationWithLast[],
): ConversationWithLast[] {
  if (previous === next || next.length === 0) return next;

  const previousByKey = new Map(
    previous.map(
      (item) =>
        [`${item.conversation.accountPubkey}:${item.conversation.conversationKey}`, item] as const,
    ),
  );
  const merged = next.map((item) => {
    const prior = previousByKey.get(
      `${item.conversation.accountPubkey}:${item.conversation.conversationKey}`,
    );
    return prior && sameConversationWithLast(prior, item) ? prior : item;
  });

  const unchanged =
    merged.length === previous.length && merged.every((item, index) => item === previous[index]);
  return unchanged ? previous : merged;
}

function useVisibleConversationList(list: ConversationWithLast[]): ConversationWithLast[] {
  const hidden = useConversationDeletionStore((state) => state.hidden);
  return useMemo(() => {
    if (hidden.size === 0) return list;
    const visible = list.filter((item) => !isConversationDeletionHidden(hidden, item.conversation));
    return visible.length === list.length ? list : visible;
  }, [hidden, list]);
}

/** Conversations the user has actively engaged with (replied) — the main inbox. */
export function useMainInboxConversations(accountPubkey: string): ConversationListResult {
  const { data, isResolved: liveReady } = useLiveQuery(
    selectConversationsWithLast(accountPubkey, true),
    [accountPubkey, 'replied'],
  );
  // Until the live query resolves for this account, reuse only a session-warm
  // result. A cold account returns the standard quiet loading placeholder.
  const conversationList = useMemo(() => {
    const source = liveReady ? data : warmMainInbox(accountPubkey);
    const reconciled = reconcileConversationList(
      inboxReconciledCache.get(accountPubkey) ?? [],
      source,
    );
    inboxReconciledCache.set(accountPubkey, reconciled);
    if (liveReady) inboxWarmCache.set(accountPubkey, reconciled);
    rememberConversationList(reconciled);
    return reconciled;
  }, [liveReady, data, accountPubkey]);
  return { conversations: useVisibleConversationList(conversationList), loaded: liveReady };
}

/** Conversations the user has not yet replied to — message requests. */
export function useRequestConversations(accountPubkey: string): ConversationListResult {
  const { data, isResolved } = useLiveQuery(selectConversationsWithLast(accountPubkey, false), [
    accountPubkey,
    'request',
  ]);
  const conversationList = useMemo(() => {
    const resolved = isResolved ? data : [];
    rememberConversationList(resolved);
    return resolved;
  }, [data, isResolved]);
  return { conversations: useVisibleConversationList(conversationList), loaded: isResolved };
}

/**
 * Total unread messages across the main inbox (replied, not deleted), excluding
 * muted conversations — drives the Chats tab badge. Sums `unreadCount` so it
 * reflects message count, not conversation count.
 */
export function useTotalUnread(accountPubkey: string, liveDataEnabled = true): number {
  return useUnreadCount(accountPubkey, liveDataEnabled);
}

/** Count of pending request conversations (read or not) — drives the Contacts
 * "pending requests" card and matches the Requests list length. */
export function useRequestCount(accountPubkey: string): number {
  const { data } = useLiveQuery(
    db
      .select({ n: count() })
      .from(conversations)
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          eq(conversations.deleted, false),
          eq(conversations.hasReplied, false),
        ),
      ),
    [accountPubkey],
  );
  return data?.[0]?.n ?? 0;
}

/**
 * Whether pending requests still have unread messages — drives Contacts dots.
 * Stop at the first match rather than counting every unread request. Opened
 * requests stay listed but no longer light the indicator.
 */
export function useHasUnreadRequests(accountPubkey: string): boolean {
  return useUnreadRequestCount(accountPubkey, true) > 0;
}

/** Count unread request conversations while indicators are enabled.
 * Dot-only callers stop after one match. */
export function useUnreadRequestCount(accountPubkey: string, dotOnly = false): number {
  const indicatorsEnabled = useUnreadIndicatorsEnabled();
  const enabled = indicatorsEnabled && accountPubkey.length > 0;
  const { data, isResolved } = useLiveQuery(
    db
      .select({ n: dotOnly ? conversations.unreadCount : count() })
      .from(conversations)
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          eq(conversations.deleted, false),
          eq(conversations.hasReplied, false),
          gt(conversations.unreadCount, 0),
        ),
      )
      .limit(1),
    [accountPubkey, enabled, dotOnly],
    { enabled },
  );
  return enabled && isResolved ? (dotOnly ? Number(data.length > 0) : (data[0]?.n ?? 0)) : 0;
}

export function useConversation(
  accountPubkey: string,
  conversationKey: string,
  liveDataEnabled = true,
): ConversationResult {
  const { data, updatedAt } = useLiveQuery(
    db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          eq(conversations.conversationKey, conversationKey),
        ),
      )
      .limit(1),
    [accountPubkey, conversationKey, liveDataEnabled],
    { enabled: liveDataEnabled },
  );
  const targetKey = `${accountPubkey}:${conversationKey}`;
  const [resolvedTargetKey, setResolvedTargetKey] = useState<string | null>(null);
  useEffect(() => {
    if (updatedAt === undefined) return;
    // `useLiveQuery` retains the previous result and timestamp when its deps
    // change. Only a new timestamp proves this target's query has resolved.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResolvedTargetKey(targetKey);
    // Keyed on `updatedAt` only on purpose: including targetKey would mark a
    // changed target resolved while the hook still carries the prior result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updatedAt]);
  const loaded = resolvedTargetKey === targetKey;
  const conversation = loaded ? (data?.[0] ?? null) : null;
  if (
    conversation?.accountPubkey === accountPubkey &&
    conversation.conversationKey === conversationKey
  ) {
    rememberConversationSnapshot(conversation);
  }
  return {
    conversation,
    loaded,
  };
}
