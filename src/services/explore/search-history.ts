import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { exploreEntries, exploreHistory } from '@/db/schema';
import { parseApplicationAddressQuery } from './address-query';

export const SEARCH_HISTORY_LIMIT = 200;
export const SEARCH_SUGGESTION_LIMIT = 5;

export type VisitedWebsite = { address: string; title: string };

/** Suggestions derive only from committed website visits, never address lookups. */
export async function readSearchHistory(account: string): Promise<VisitedWebsite[]> {
  return db
    .select({ address: exploreEntries.address, title: exploreEntries.title })
    .from(exploreHistory)
    .innerJoin(
      exploreEntries,
      and(
        eq(exploreEntries.accountPubkey, exploreHistory.accountPubkey),
        eq(exploreEntries.sourceId, exploreHistory.sourceId),
      ),
    )
    .where(and(eq(exploreHistory.accountPubkey, account), eq(exploreEntries.kind, 'website')))
    .orderBy(desc(exploreHistory.lastUsedAt), asc(exploreHistory.sourceId))
    .limit(SEARCH_HISTORY_LIMIT);
}

/** Match a title or host/path fragments without a scheme, excluding the complete current URL. */
export function matchSearchHistory(
  pages: readonly VisitedWebsite[],
  value: string,
): VisitedWebsite[] {
  const input = value.trim();
  if (!input) return [];
  const parsed = parseApplicationAddressQuery(input);
  const exact = parsed?.type === 'website' ? parsed.key : input;
  const term = input
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .toLowerCase();
  if (!term) return [];
  const matches: VisitedWebsite[] = [];
  for (const page of pages) {
    if (page.address === exact) continue;
    if (
      page.title.toLowerCase().includes(term) ||
      page.address
        .replace(/^https?:\/\//i, '')
        .replace(/^www\./i, '')
        .toLowerCase()
        .includes(term)
    )
      matches.push(page);
    if (matches.length === SEARCH_SUGGESTION_LIMIT) break;
  }
  return matches;
}
