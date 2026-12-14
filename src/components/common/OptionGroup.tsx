import type { ReactNode } from 'react';
import { View } from 'react-native';

import { uiDensity } from '@/theme';

import { ListGroup } from './ListGroup';
import { ListRow } from './ListRow';
import { RadioIndicator } from './radio-indicator';

type Option<T extends string> = {
  value: T;
  label: string;
  detail?: string;
};

type Props<T extends string> = {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  /** An additional radio row whose selection requires an editor. */
  children?: ReactNode;
};

/** Persistent single-choice rows with a stable trailing indicator. */
export function OptionGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  children,
}: Props<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      <ListGroup separatorInset={uiDensity.listRowHorizontalPadding}>
        {options.map((option) => (
          <ListRow
            key={option.value}
            title={option.label}
            value={option.detail}
            selectionMode="single"
            active={option.value === value}
            trailing={<RadioIndicator selected={option.value === value} />}
            onPress={() => onChange(option.value)}
          />
        ))}
        {children}
      </ListGroup>
    </View>
  );
}
