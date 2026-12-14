import Ellipsis from 'lucide-react-native/icons/ellipsis';
import Plus from 'lucide-react-native/icons/plus';

import { uiDensity, useThemeColors } from '@/theme';
import { insetIconViewBox } from '@/theme/icons';

export function HeaderMenuGlyph({ symbol }: { symbol: 'plus' | 'ellipsis' }) {
  const c = useThemeColors();
  if (symbol === 'ellipsis') {
    return (
      <Ellipsis
        {...insetIconViewBox(22)}
        size={uiDensity.headerActionIconSize}
        color={c.text}
        fill={c.text}
      />
    );
  }
  return <Plus {...insetIconViewBox(20)} size={uiDensity.headerActionIconSize} color={c.text} />;
}
