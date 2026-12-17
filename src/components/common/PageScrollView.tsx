import { useContext } from 'react';
import { RefreshControl, ScrollView, type ScrollViewProps } from 'react-native';

import { IS_ANDROID, IS_IOS } from '@/lib/platform';
import { spacing } from '@/theme/spacing';
import type { PageScrollProps } from './AnimatedPageScroll';
import { HeaderFadeHeight, indicatorInsets } from './scroll-indicator';

// Ordinary iOS pages and desktop scrollers need no animation runtime.
function animatedScroll(): typeof import('./AnimatedPageScroll') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('./AnimatedPageScroll');
}

/** Only page-sized vertical scrollers participate. Sheets, menus and horizontal
 * rails retain their own scroll behaviour. Forward the actual scroll ref. */
export function PageScrollView({
  timeline,
  ref,
  form: Form,
  onRefresh,
  refreshing,
  ...props
}: PageScrollProps) {
  const header = useContext(HeaderFadeHeight);
  // VirtualizedList delegates its refresh control to renderScrollComponent.
  const refreshControl =
    props.refreshControl ??
    (onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined);
  if (IS_ANDROID && props.showsVerticalScrollIndicator !== false) {
    const { AndroidScroll } = animatedScroll();
    return (
      <AndroidScroll
        {...props}
        ref={ref}
        header={header}
        timeline={timeline}
        form={Form}
        refreshControl={refreshControl}
      />
    );
  }
  if (IS_IOS && timeline) {
    const { TimelineScroll } = animatedScroll();
    return (
      <TimelineScroll
        {...props}
        ref={ref}
        header={header}
        timeline={timeline}
        refreshControl={refreshControl}
      />
    );
  }
  const insets = IS_IOS && header ? indicatorInsets(header) : props.scrollIndicatorInsets;
  if (Form)
    return (
      <Form
        {...props}
        ref={(node) => {
          if (typeof ref === 'function') return ref(node);
          if (ref) ref.current = node;
        }}
        scrollIndicatorInsets={insets}
        bottomOffset={spacing['2xl']}
      />
    );
  return (
    <ScrollView
      {...props}
      ref={ref}
      scrollIndicatorInsets={insets}
      refreshControl={refreshControl}
    />
  );
}

export function renderPageScroll(props: ScrollViewProps) {
  return <PageScrollView {...props} />;
}
