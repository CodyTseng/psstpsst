import { createContext, useContext } from 'react';

export const ScreenshotAttachmentContext = createContext<ReadonlyMap<string, string | null> | null>(
  null,
);

/** Undefined means a real attachment. Null means a preview attachment without a display URI. */
export function useScreenshotAttachment(url: string | null) {
  const attachments = useContext(ScreenshotAttachmentContext);
  return url ? attachments?.get(url) : undefined;
}
