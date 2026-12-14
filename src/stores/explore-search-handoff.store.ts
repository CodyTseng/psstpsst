import { create } from 'zustand';

export type ExploreSearchHandoff = {
  id: number;
  account: string;
  value: string;
  action?: { name: string; auxiliary: boolean };
};
type State = {
  pending: ExploreSearchHandoff | null;
  start(input: Omit<ExploreSearchHandoff, 'id'>): number;
  consume(id: number, account: string): void;
};
let nextId = 0;

/** Open Apps with scan input or a Discover capability filter without putting the payload in route params. */
export const useExploreSearchHandoffStore = create<State>((set, get) => ({
  pending: null,
  start(input) {
    const id = ++nextId;
    set({ pending: { ...input, id } });
    return id;
  },
  consume(id, account) {
    const pending = get().pending;
    if (pending?.id === id && pending.account === account) set({ pending: null });
  },
}));
