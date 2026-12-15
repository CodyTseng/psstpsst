import { Dimensions } from 'react-native';

import { screenOrientationAdapter } from '../screen-orientation';

const mockLock = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);
let mockDeviceType = 1;
let mockRail: string | null = null;
jest.mock('expo-status-bar', () => ({ StatusBar: { getVerticalBarEdgeIOS: () => mockRail } }));
jest.mock('@/lib/platform', () => ({ IS_IOS: true }));
jest.mock('expo-screen-orientation', () => ({
  OrientationLock: { DEFAULT: 0, PORTRAIT_UP: 3 },
  lockAsync: (lock: number) => mockLock(lock),
}));
jest.mock('expo-device', () => ({
  DeviceType: { PHONE: 1, TABLET: 2 },
  getDeviceTypeAsync: async () => mockDeviceType,
}));

beforeEach(() => {
  jest
    .spyOn(Dimensions, 'get')
    .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
  mockDeviceType = 1;
  mockRail = null;
  mockLock.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('serializes leaving and entering videos before restoring phone portrait', async () => {
  await Promise.all([
    screenOrientationAdapter.setVideoActive(true),
    screenOrientationAdapter.setVideoActive(false),
    screenOrientationAdapter.setVideoActive(true),
  ]);
  expect(mockLock.mock.calls).toEqual([[0], [3], [0]]);
  await screenOrientationAdapter.setVideoActive(false);
  expect(mockLock).toHaveBeenLastCalledWith(3);
});

it('leaves tablet rotation and multitasking under the normal native policy', async () => {
  mockDeviceType = 2;
  await screenOrientationAdapter.setVideoActive(true);
  await screenOrientationAdapter.setVideoActive(false);
  expect(mockLock).not.toHaveBeenCalled();
});

it('can restore portrait after an orientation request fails', async () => {
  mockLock.mockRejectedValueOnce(new Error('Unavailable'));
  await expect(screenOrientationAdapter.setVideoActive(true)).rejects.toThrow('Unavailable');
  await screenOrientationAdapter.setVideoActive(false);
  expect(mockLock).toHaveBeenLastCalledWith(3);
});

it.each([
  ['trailing', 466, 678],
  ['leading', 466, 678],
  [null, 669, 951],
] as const)('leaves the system in control for rail %s at %d × %d', async (rail, width, height) => {
  mockRail = rail;
  jest.mocked(Dimensions.get).mockReturnValue({ width, height, scale: 3, fontScale: 1 });
  await screenOrientationAdapter.setVideoActive(false);
  await screenOrientationAdapter.setVideoActive(true);
  await screenOrientationAdapter.setVideoActive(false);
  expect(mockLock).not.toHaveBeenCalled();
});
