import { resolveChatComposerGate } from '../chat-composer-gate';

const openChat = {
  isProximity: false,
  proximityHistoryReadOnly: false,
  isGroup: false,
  groupReadOnly: false,
  dmStatus: 'local',
} as const;

it('keeps the group composer visible during local roster resolution', () => {
  const group = { ...openChat, isGroup: true };
  expect(resolveChatComposerGate(group)).toBeNull();
  expect(resolveChatComposerGate({ ...group, dmStatus: 'checking' })).toBeNull();
  expect(resolveChatComposerGate({ ...group, groupReadOnly: true })).toBe('group_read_only');
});

it('reflects a direct chat relay lookup and its result without showing local progress', () => {
  expect(resolveChatComposerGate(openChat)).toBeNull();
  expect(resolveChatComposerGate({ ...openChat, dmStatus: 'checking' })).toBe('checking');
  expect(resolveChatComposerGate({ ...openChat, dmStatus: 'ready' })).toBeNull();
  expect(resolveChatComposerGate({ ...openChat, dmStatus: 'unsupported' })).toBe('unsupported');
});
