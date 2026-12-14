import type { conversations } from '@/db/schema';

type HistoryBoundary = Pick<
  typeof conversations.$inferSelect,
  'deletedOrderAt' | 'clearedFutureMessages'
>;

export function isClearedConversationMessage(
  conversation: HistoryBoundary | null | undefined,
  id: string,
  orderAt: number,
): boolean {
  return (
    conversation?.deletedOrderAt != null &&
    (orderAt <= conversation.deletedOrderAt ||
      Object.hasOwn(conversation.clearedFutureMessages ?? {}, id))
  );
}
