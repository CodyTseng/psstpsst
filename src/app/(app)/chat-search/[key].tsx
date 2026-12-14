import { router, useIsFocused, useLocalSearchParams, useNavigation } from 'expo-router';
import { StackActions } from 'expo-router/react-navigation';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, View } from 'react-native';

import { AppText } from '@/components/common/AppText';
import { AppScreen } from '@/components/common/AppScreen';
import { PageSearch } from '@/components/search/PageSearch';
import { backSafely } from '@/lib/navigation';
import { SearchResultRow } from '@/components/search/SearchResultRow';
import { InvalidRouteRedirect } from '@/components/navigation/InvalidRouteRedirect';
import { useFocusAfterTransition } from '@/hooks/use-focus-after-transition';
import { type MessageSearchHit, useMessageSearch } from '@/hooks/use-message-search';
import {
  parseConversationRouteParams,
  routeConversationKeyParam,
} from '@/lib/navigation/route-params';
import { useActiveAccount } from '@/stores/active-account.store';
import { useConversation } from '@/hooks/use-conversations';
import { useThemeColors } from '@/theme';

let nextFocusRequest = 0;

function newFocusRequestId(): string {
  return `${Date.now()}:${++nextFocusRequest}`;
}

/**
 * Search only this conversation. Return directly to the open chat when
 * entering from its menu, preserving its route context and focusing the hit.
 */
export default function ChatSearch() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const params = useLocalSearchParams<{
    key: string | string[];
    transport?: string | string[];
    name?: string | string[];
  }>();
  const route = parseConversationRouteParams(params);
  const conversationKey = route?.key ?? '';
  const isProximity = route?.transport === 'proximity';
  const accountPubkey = useActiveAccount((s) => s.activePubkey) ?? '';
  const [query, setQuery] = useState('');
  const searchRef = useFocusAfterTransition();
  const focused = useIsFocused();
  const navigation = useNavigation();
  const { conversation } = useConversation(accountPubkey, conversationKey);

  const { results, searching, loadingMore, loadMore } = useMessageSearch(
    accountPubkey,
    query,
    conversationKey,
  );

  // Every hit is in this one thread; the conversation_key IS the counterparty.
  const counterparty = conversationKey;

  const q = query.trim();

  function openAt(hit: MessageSearchHit) {
    const state = navigation.getState();
    const previous = state?.routes[state.index - 1];
    const focus = {
      focus: hit.id,
      focusOrderAt: String(hit.orderAt),
      focusRequestId: newFocusRequestId(),
    };
    if (
      previous?.name === 'chat/[key]' &&
      previous.params &&
      'key' in previous.params &&
      typeof previous.params.key === 'string' &&
      routeConversationKeyParam(previous.params.key) === conversationKey
    ) {
      navigation.dispatch(StackActions.popTo(previous.name, focus, { merge: true }));
      return;
    }

    router.navigate({
      pathname: '/chat/[key]',
      params: {
        key: conversationKey,
        ...focus,
        ...(isProximity ? { transport: 'proximity', name: route?.name ?? '' } : {}),
      },
    });
  }

  if (!route) return <InvalidRouteRedirect />;

  return (
    <PageSearch
      active
      focused={focused}
      closeOnBlur={false}
      autoFocus={false}
      inputRef={searchRef}
      query={query}
      onChangeText={setQuery}
      onActivate={() => searchRef.current?.focus()}
      onRefocus={() => searchRef.current?.focus()}
      onClose={backSafely}
      renderResults={(footer, topClearance) =>
        q ? (
          <FlatList
            data={results}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingTop: topClearance }}
            keyExtractor={(hit) => hit.id}
            renderItem={({ item }) => (
              <SearchResultRow
                counterpartyPubkey={conversation?.groupId ? null : counterparty}
                avatarPubkey={item.senderPubkey}
                conversationName={conversation?.name ?? (isProximity ? (route.name ?? null) : null)}
                groupMemberPubkeys={conversation?.groupId ? conversation.memberPubkeys : undefined}
                identityKind={isProximity ? 'proximity' : 'relay'}
                subtitle={item.snippet}
                boldSnippet
                timestamp={item.createdAt}
                onPress={() => openAt(item)}
              />
            )}
            onEndReached={() => loadMore()}
            onEndReachedThreshold={0.6}
            ListFooterComponent={
              <>
                {loadingMore ? (
                  <View style={{ padding: 16 }}>
                    <ActivityIndicator color={c.textMuted} />
                  </View>
                ) : null}
                {footer}
              </>
            }
            ListEmptyComponent={
              q.length > 0 && !searching ? (
                <View style={{ paddingTop: 48, alignItems: 'center' }}>
                  <AppText variant="body" tone="muted">
                    {t('search.empty')}
                  </AppText>
                </View>
              ) : null
            }
          />
        ) : null
      }
    >
      <AppScreen edges={[]}>
        <View />
      </AppScreen>
    </PageSearch>
  );
}
