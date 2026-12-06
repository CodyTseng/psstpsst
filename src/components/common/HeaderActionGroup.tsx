import { Children, type ReactNode } from 'react';
import { View } from 'react-native';

import { uiDensity } from '@/theme';

import { FloatingMaterial } from './FloatingMaterial';
import { ButtonGroupFeedbackContext, groupedButtonFeedbackInset } from './InteractionOverlay';

/** One surface for adjacent plain header controls. */
export function HeaderActionGroup({ children }: { children: ReactNode }) {
  const feedbackInset = Children.toArray(children).length > 1 ? groupedButtonFeedbackInset : 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <FloatingMaterial cornerRadius={uiDensity.headerActionSize / 2} />
      <ButtonGroupFeedbackContext.Provider value={feedbackInset}>
        {children}
      </ButtonGroupFeedbackContext.Provider>
    </View>
  );
}
