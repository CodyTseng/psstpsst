import type { ComponentProps } from 'react';

import { IconButton } from './IconButton';

type Props = Pick<
  ComponentProps<typeof IconButton>,
  'accessibilityLabel' | 'disabled' | 'keepEnabledAppearance' | 'icon' | 'size'
> & {
  onPress: () => void;
  variant?: 'floating' | 'plain';
};

/** Share the glyph and press handling. FloatingMaterial supplies the platform surface. */
export function FloatingIconButton({ variant = 'floating', ...props }: Props) {
  return <IconButton {...props} variant={variant} />;
}
