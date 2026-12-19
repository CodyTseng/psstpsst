type Visit = { accountPubkey: string; key: string; websiteTitle?: string };
const listeners = new Set<(visit: Visit) => void>();
/** A websiteTitle signals a committed rename without a new visit. */
export function notifyExploreVisit(visit: Visit) {
  for (const listener of listeners) listener(visit);
}
export function subscribeExploreVisits(listener: (visit: Visit) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
