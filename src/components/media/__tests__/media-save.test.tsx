import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useMediaSave } from '../use-media-save';

const mockNotify = jest.fn();
let mockDesktop = false;
jest.mock('@/platform', () => ({
  platform: { confirmationDialog: { notify: (...args: unknown[]) => mockNotify(...args) } },
}));
jest.mock('@/lib/platform', () => ({
  get IS_ELECTRON() {
    return mockDesktop;
  },
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

it.each([false, true])(
  'shares one save and skips cancelled or redundant success alerts (desktop=%s)',
  async (desktop) => {
    mockDesktop = desktop;
    mockNotify.mockClear();
    let controls!: ReturnType<typeof useMediaSave>;
    function Viewer() {
      controls = useMediaSave();
      return null;
    }
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<Viewer />);
    });
    try {
      const save = jest.fn(async () => 'saved' as const);
      await act(async () => {
        await Promise.all([controls.saveToLibrary(save), controls.saveToLibrary(save)]);
        await controls.saveToLibrary(async () => 'cancelled');
      });
      expect(save).toHaveBeenCalledTimes(1);
      expect(mockNotify).toHaveBeenCalledTimes(desktop ? 0 : 1);
      await act(async () => {
        await controls.saveToLibrary(async () => 'denied');
      });
      expect(mockNotify).toHaveBeenLastCalledWith({
        title: 'attach.save_permission',
        okLabel: 'common.ok',
      });
      expect(controls.saving).toBe(false);
    } finally {
      act(() => renderer.unmount());
    }
  },
);
