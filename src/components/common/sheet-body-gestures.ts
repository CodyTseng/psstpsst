import { createContext, useContext, type ReactElement } from 'react';
import type { Gesture } from 'react-native-gesture-handler';
import type { FlatListProps } from 'react-native';

type SheetBodyGestures = readonly [
  ReturnType<typeof Gesture.Pan>,
  ReturnType<typeof Gesture.Native>,
];

/** Interactive body controls can take precedence over scrolling and dismissal. */
export const SheetBodyGestureContext = createContext<SheetBodyGestures | null>(null);

export function useSheetBodyGestures() {
  return useContext(SheetBodyGestureContext);
}

/** A fixed body can connect its own virtualized list to the sheet's pull-down gesture. */
export const SheetBodyScrollContext = createContext<{
  renderList: <ItemT>(props: Omit<FlatListProps<ItemT>, 'CellRendererComponent'>) => ReactElement;
  resetScroll: () => void;
} | null>(null);
