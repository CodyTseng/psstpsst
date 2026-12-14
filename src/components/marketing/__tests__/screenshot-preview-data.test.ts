import { buildScreenshotConversations, screenshotMinute } from '../screenshot-preview-data';

const conversations = buildScreenshotConversations(new Date(2026, 11, 14, 9, 41).getTime());

it.each(conversations)('keeps a full, ordered conversation for $name', ({ messages, preview }) => {
  expect(messages.length).toBeGreaterThanOrEqual(30);
  expect(new Set(messages.map((message) => message.id)).size).toBe(messages.length);
  const times = messages.map(screenshotMinute);
  expect(times[times.length - 1] - times[0]).toBeGreaterThan(24 * 60);
  expect(times.every((time, index) => !index || time > times[index - 1])).toBe(true);
  expect(messages[messages.length - 1].body).toBe(preview);
});
