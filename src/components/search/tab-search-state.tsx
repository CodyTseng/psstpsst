import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import type { ApplicationActionFilter } from '@/services/explore/action-matching';

type Fields = {
  inboxActive: boolean;
  inboxQuery: string;
  contactsActive: boolean;
  contactsQuery: string;
  exploreActive: boolean;
  exploreQuery: string;
  exploreScope: 'my-apps' | 'discover';
  exploreFilter: ApplicationActionFilter | undefined;
};

function createSession(account: string) {
  const fields: Partial<Fields> = {};
  return {
    account,
    read: <K extends keyof Fields>(key: K) => fields[key],
    save<K extends keyof Fields>(key: K, value: Fields[K]) {
      fields[key] = value;
    },
  };
}

const TabSearchSession = createContext<ReturnType<typeof createSession> | null>(null);

// Tabs move between the stack and the primary pane. Only the current account's
// in-memory search fields survive that remount, never a sign-out.
export function TabSearchProvider({ account, children }: { account: string; children: ReactNode }) {
  const session = useMemo(() => createSession(account), [account]);
  return <TabSearchSession.Provider value={session}>{children}</TabSearchSession.Provider>;
}

export function useTabSearchField<K extends keyof Fields>(
  key: K,
  initial: Fields[K],
  { restore = true } = {},
) {
  const session = useContext(TabSearchSession);
  const [previous, setPrevious] = useState(session);
  const read = () => (restore ? (session?.read(key) ?? initial) : initial);
  const [value, setValue] = useState<Fields[K]>(read);
  if (session !== previous) {
    setPrevious(session);
    setValue(read());
  }

  // Keep typing local so each keystroke doesn't invalidate the entire inbox.
  useLayoutEffect(() => session?.save(key, value), [key, session, value]);
  return [value, setValue] as const;
}
