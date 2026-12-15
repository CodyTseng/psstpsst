import {
  createContext,
  type Dispatch,
  type SetStateAction,
  useContext,
  useLayoutEffect,
  useState,
} from 'react';

export const RestingSurfaceHidden = createContext(false);

export const TabSearchChrome = createContext<{
  setOwner: Dispatch<SetStateAction<symbol | null>>;
  bottomInset: number;
} | null>(null);

/** Hide tab chrome only for the tab that currently owns page search. */
export function useTabSearchChrome(active: boolean) {
  const chrome = useContext(TabSearchChrome);
  const setOwner = chrome?.setOwner;
  const [owner] = useState(() => Symbol('page-search'));
  useLayoutEffect(() => {
    if (!active || !setOwner) return;
    setOwner(owner);
    return () => setOwner((previous) => (previous === owner ? null : previous));
  }, [active, owner, setOwner]);
  return chrome?.bottomInset;
}
