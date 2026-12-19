import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { naddrEncode } from 'nostr-tools/nip19';
import { useApplicationShortcut } from '../use-application-shortcut';
import { platform } from '@/platform';
import { applicationTasks } from '@/services/explore/application-tasks';
import { nappletService } from '@/services/napplet/service';
import { showToast } from '@/stores/toast.store';

const mockState = { activePubkey: 'alice', status: 'ready', switchingTo: null };
jest.mock('@/stores/active-account.store', () => ({
  useActiveAccount: Object.assign((select: (s: typeof mockState) => boolean) => select(mockState), {
    getState: () => mockState,
  }),
}));
jest.mock('@/platform', () => ({
  platform: {
    napplet: {
      tasks: {
        active: jest.fn(),
        onActive: jest.fn(),
        shortcuts: { consume: jest.fn(), onLaunch: jest.fn() },
      },
    },
  },
}));
jest.mock('@/services/explore/application-tasks', () => ({
  applicationTasks: { open: jest.fn() },
  applicationTaskStore: {
    subscribe: (listener: () => void) => {
      mockUpdate = listener;
      return jest.fn();
    },
    getState: () => ({ sessions: new Map([['task', { loading: mockLoading }]]) }),
  },
}));
jest.mock('@/services/napplet/service', () => ({ nappletService: { activateAccount: jest.fn() } }));
jest.mock('@/stores/toast.store', () => ({ showToast: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

let mockUpdate: () => void;
let mockLoading = true;
const tasks = jest.mocked(platform.napplet.tasks!);
const shortcuts = jest.mocked(platform.napplet.tasks!.shortcuts!);
let renderer: ReactTestRenderer;
function Fixture({ enabled = true }: { enabled?: boolean }) {
  return useApplicationShortcut(mockState.activePubkey, enabled);
}
beforeEach(() => {
  jest.clearAllMocks();
  mockState.activePubkey = 'alice';
  mockState.status = 'ready';
  mockLoading = true;
  tasks.active.mockReturnValue(null);
  tasks.onActive.mockReturnValue(jest.fn());
  jest.mocked(applicationTasks.open).mockResolvedValue(true);
  shortcuts.consume.mockResolvedValue(null);
  shortcuts.onLaunch.mockReturnValue(jest.fn());
});
afterEach(() => act(() => renderer?.unmount()));

it('leaves cold launches pending until ready and keeps a website URL intact', async () => {
  mockState.status = 'loading';
  const url = 'https://example.org/notes/naddr123?page=two#help';
  shortcuts.consume.mockResolvedValueOnce(url);
  await act(async () => {
    renderer = create(<Fixture />);
  });
  expect(shortcuts.consume).not.toHaveBeenCalled();
  mockState.status = 'ready';
  await act(async () => {
    renderer.update(<Fixture />);
  });
  expect(applicationTasks.open).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'website', address: url }),
    'alice',
    undefined,
    undefined,
    expect.any(Function),
  );
});

it.each([
  ['napplet', naddrEncode({ kind: 35129, pubkey: 'a'.repeat(64), identifier: 'example' })],
  ['napp', 'local~example'],
])('opens a warm %s shortcut through the account task flow', async (kind, address) => {
  shortcuts.consume.mockResolvedValueOnce(null).mockResolvedValueOnce(address);
  await act(async () => {
    renderer = create(<Fixture />);
  });
  expect(applicationTasks.open).not.toHaveBeenCalled();
  expect(renderer.toJSON()).toBeNull();
  await act(async () => {
    await shortcuts.onLaunch.mock.calls[0][0]();
  });
  expect(renderer.toJSON()).toBe('warm');
  expect(applicationTasks.open).toHaveBeenCalledWith(
    expect.objectContaining({ kind, address }),
    'alice',
    undefined,
    undefined,
    expect.any(Function),
  );
});
it('drops a launch if the active account changes during activation', async () => {
  shortcuts.consume.mockResolvedValueOnce('local~example');
  jest.mocked(nappletService.activateAccount).mockImplementationOnce(async () => {
    mockState.activePubkey = 'bob';
  });
  await act(async () => {
    renderer = create(<Fixture />);
  });
  expect(nappletService.activateAccount).toHaveBeenCalledWith('alice');
  expect(applicationTasks.open).not.toHaveBeenCalled();
  expect(showToast).not.toHaveBeenCalled();
});

it('keeps the inbox off the cold path until the task presents its first frame', async () => {
  shortcuts.consume.mockResolvedValueOnce('https://example.org/');
  await act(async () => {
    renderer = create(<Fixture enabled={false} />);
  });
  expect(shortcuts.consume).not.toHaveBeenCalled();
  await act(async () => {
    renderer.update(<Fixture />);
  });
  expect(renderer.toJSON()).toBe('cold');
  tasks.active.mockReturnValue('task');
  act(() => tasks.onActive.mock.calls[0][0]('task'));
  expect(renderer.toJSON()).toBe('cold');
  mockLoading = false;
  act(() => mockUpdate());
  expect(renderer.toJSON()).toBeNull();
  expect(shortcuts.consume).toHaveBeenCalledTimes(1);
});

it('releases the host when returning from a still-loading task', async () => {
  shortcuts.consume.mockResolvedValueOnce('local~example');
  tasks.active.mockReturnValue('task');
  await act(async () => {
    renderer = create(<Fixture />);
  });
  expect(renderer.toJSON()).toBe('cold');
  tasks.active.mockReturnValue(null);
  act(() => tasks.onActive.mock.calls[0][0](null));
  expect(renderer.toJSON()).toBeNull();
});

it('releases the host even if Android never reports a foreground task', async () => {
  jest.useFakeTimers();
  try {
    shortcuts.consume.mockResolvedValueOnce('local~example');
    await act(async () => {
      renderer = create(<Fixture />);
    });
    expect(renderer.toJSON()).toBe('cold');
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(renderer.toJSON()).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it('does not drop a cold launch when a duplicate notification drains nothing', async () => {
  let resolve!: (value: string) => void;
  shortcuts.consume.mockReturnValueOnce(
    new Promise<string>((done) => {
      resolve = done;
    }),
  );
  await act(async () => {
    renderer = create(<Fixture />);
  });
  await act(async () => {
    await shortcuts.onLaunch.mock.calls[0][0]();
  });
  expect(renderer.toJSON()).toBe('cold');
  await act(async () => {
    resolve('local~example');
  });
  expect(applicationTasks.open).toHaveBeenCalledTimes(1);
});

it('restores normal navigation if the shortcut cannot open', async () => {
  shortcuts.consume.mockResolvedValueOnce('local~example');
  jest.mocked(applicationTasks.open).mockRejectedValueOnce(new Error('unavailable'));
  await act(async () => {
    renderer = create(<Fixture />);
  });
  expect(renderer.toJSON()).toBeNull();
  expect(showToast).toHaveBeenCalledTimes(1);
});

describe('shortcut handoff timeout', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('unblocks ordinary startup even if reading the initial intent hangs', async () => {
    shortcuts.consume.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => {
      renderer = create(<Fixture />);
    });
    expect(renderer.toJSON()).toBe('cold');
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(renderer.toJSON()).toBeNull();
    expect(applicationTasks.open).not.toHaveBeenCalled();
  });

  it.each(['cold', 'warm'] as const)(
    'releases the %s host during activation and still opens once',
    async (phase) => {
      let resume!: () => void;
      jest.mocked(nappletService.activateAccount).mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resume = resolve;
        }),
      );
      if (phase === 'warm') shortcuts.consume.mockResolvedValueOnce(null);
      shortcuts.consume.mockResolvedValueOnce('local~example');
      await act(async () => {
        renderer = create(<Fixture />);
      });
      if (phase === 'warm')
        await act(async () => {
          void shortcuts.onLaunch.mock.calls[0][0]();
        });
      expect(renderer.toJSON()).toBe(phase);
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(renderer.toJSON()).toBeNull();
      await act(async () => {
        resume();
      });
      expect(applicationTasks.open).toHaveBeenCalledTimes(1);
      expect(tasks.onActive).not.toHaveBeenCalled();
      expect(renderer.toJSON()).toBeNull();
    },
  );

  it.each(['cold', 'warm'] as const)(
    'bounds the %s wait for Android to open the window',
    async (phase) => {
      jest.mocked(applicationTasks.open).mockReturnValueOnce(new Promise(() => {}));
      if (phase === 'warm') shortcuts.consume.mockResolvedValueOnce(null);
      shortcuts.consume.mockResolvedValueOnce('local~example');
      await act(async () => {
        renderer = create(<Fixture />);
      });
      if (phase === 'warm')
        await act(async () => {
          void shortcuts.onLaunch.mock.calls[0][0]();
        });
      expect(renderer.toJSON()).toBe(phase);
      expect(applicationTasks.open).toHaveBeenCalledTimes(1);
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(renderer.toJSON()).toBeNull();
    },
  );
});
