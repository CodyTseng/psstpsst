import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApplicationOpenSetting } from '../ApplicationOpenSetting';
import { ExploreApplicationSheet } from '../ExploreApplicationSheet';
import { BottomSheet } from '@/components/common/BottomSheet';
import { NappletPanel, NappletPanelActions } from '../NappletPanel';
import { exploreService } from '@/services/explore/service';
import type { ExploreEntry } from '@/services/explore/model';

jest.mock('@/hooks/use-open-publisher', () => ({ useOpenPublisher: () => jest.fn() }));
jest.mock('@/hooks/use-explore-share', () => ({ useExploreShare: () => jest.fn() }));
jest.mock('@/platform', () => ({ platform: {} }));
jest.mock('@/components/common/BottomSheet', () => ({ BottomSheet: () => null }));
jest.mock('@/components/common/AppButton', () => ({ AppButton: () => null }));
jest.mock('@/stores/toast.store', () => ({ showToast: jest.fn() }));
jest.mock('../ApplicationIcon', () => ({ ApplicationIcon: () => null }));
jest.mock('../NappletPanel', () => ({ NappletPanel: () => null, NappletPanelActions: () => null }));
jest.mock('../SigningRequestDetails', () => ({ SigningAccountAvatar: () => null }));
jest.mock('../ApplicationOpenSetting', () => ({ ApplicationOpenSetting: () => null }));
jest.mock('../ApplicationPanel', () => ({ ApplicationPanel: () => null }));
jest.mock('../ApplicationSettings', () => ({ ApplicationSettings: () => null }));
jest.mock('../ApplicationAccessControls', () => ({ ApplicationAccessControls: () => null }));
jest.mock('@/services/explore/service', () => ({
  exploreService: { signingSource: () => 'source', reload: jest.fn() },
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/theme', () => ({ contentWidth: {}, spacing: {} }));

const entry: ExploreEntry = {
  key: 'site',
  address: 'https://example.com',
  kind: 'website',
  title: 'Site',
  description: '',
  required: [],
  servers: [],
  desktopPosition: null,
  lastUsedAt: null,
};
let renderer: ReactTestRenderer;
afterEach(() => {
  act(() => renderer?.unmount());
  jest.clearAllMocks();
});

it.each([true, false])(
  'reloads only the current task after the sheet has closed: current=%s',
  async (current) => {
    const reload = jest.fn(async () => {}),
      onPageChange = jest.fn(),
      onClosed = jest.fn();
    act(() => {
      renderer = create(
        <ExploreApplicationSheet
          entry={entry}
          account="account"
          page="about"
          runtime={{ isCurrent: () => current, reload, configure: async () => {} }}
          onPageChange={onPageChange}
          onClosed={onClosed}
        />,
      );
    });
    const sheet = renderer.root.findByType(BottomSheet);
    act(() => {
      sheet.props.fixedFooter.props.onAction('reload');
    });
    expect(onPageChange).toHaveBeenCalledWith(null);
    expect(reload).not.toHaveBeenCalled();
    await act(async () => {
      sheet.props.onClosed();
    });
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(current ? 1 : 0);
    expect(exploreService.reload).not.toHaveBeenCalled();
  },
);

it('uses the existing napplet permission panel for release-backed tasks', () => {
  const release = { title: 'Napplet' } as NonNullable<ExploreEntry['release']>;
  act(() => {
    renderer = create(
      <ExploreApplicationSheet
        entry={{ ...entry, kind: 'napplet', release }}
        account="account"
        page="settings"
        runtime={{ isCurrent: () => true, reload: async () => {}, configure: async () => {} }}
        onPageChange={() => {}}
      />,
    );
  });
  const sheet = renderer.root.findByType(BottomSheet);
  expect(sheet.props.children[0].type).toBe(NappletPanel);
  expect(sheet.props.children[0].props).toEqual(
    expect.objectContaining({ release, accountPubkey: 'account', page: 'settings' }),
  );
  expect(sheet.props.fixedFooter).toBeUndefined();
  act(() =>
    renderer.update(
      <ExploreApplicationSheet
        entry={entry}
        account="account"
        page="about"
        runtime={{ isCurrent: () => true, reload: async () => {}, configure: async () => {} }}
        onPageChange={() => {}}
      />,
    ),
  );
  expect(renderer.root.findByType(BottomSheet).props.fixedFooter.type).toBe(NappletPanelActions);
});

it.each(['website', 'napplet'] as const)(
  'navigates within the %s sheet without closing the task',
  (kind) => {
    const onPageChange = jest.fn();
    const render = (page: 'about' | 'settings' | 'shortcut') => (
      <ExploreApplicationSheet
        entry={{
          ...entry,
          kind,
          release: kind === 'napplet' ? ({ title: 'App' } as ExploreEntry['release']) : undefined,
        }}
        account="account"
        page={page}
        runId={1}
        onPageChange={onPageChange}
      />
    );
    act(() => {
      renderer = create(render('about'));
    });
    const sheet = renderer.root.findByType(BottomSheet);
    expect(sheet.props.stepKey).toBe('about');
    expect(sheet.props.onHeaderBack).toBeUndefined();
    void act(() => sheet.props.fixedFooter.props.onAction('settings'));
    act(() => renderer.update(render('settings')));
    expect(sheet.props.stepKey).toBe('settings');
    expect(sheet.props.fixedFooter).toBeUndefined();
    void act(() => sheet.props.onHeaderBack());
    act(() => renderer.update(render('about')));
    expect(sheet.props.children[1].type).toBe(ApplicationOpenSetting);
    void act(() => sheet.props.children[1].props.onShortcut());
    act(() => renderer.update(render('shortcut')));
    expect(sheet.props.title).toBe('applications.add_to_home');
    expect(sheet.props.children[0].props.entry.kind).toBe(kind);
    expect(sheet.props.inputFocusRef).toBeDefined();
    void act(() => sheet.props.onHeaderBack());
    expect(onPageChange.mock.calls).toEqual([['settings'], ['about'], ['shortcut'], ['about']]);
  },
);
