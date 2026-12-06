import { createContext, type RefObject } from 'react';
import { Platform, type View } from 'react-native';

export const ChromeBlurTarget = createContext<RefObject<View | null> | undefined>(undefined);
export const supportsChromeBlurTarget = Platform.OS === 'android' && Number(Platform.Version) >= 31;
