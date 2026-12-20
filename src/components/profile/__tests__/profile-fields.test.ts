import { changedProfileFields } from '../profile-fields';

const initial = { name: 'Alice', nip05: 'alice@example.org', lightningAddress: 'pay@example.org' };

it('omits untouched text from saves even when the picture changes', () => {
  expect(changedProfileFields(initial, { ...initial, name: ' Alice ' })).toEqual({});
});

it('only publishes edited fields, preserving explicit clears', () => {
  expect(changedProfileFields(initial, { ...initial, name: ' Bob ' })).toEqual({ name: 'Bob' });
  expect(changedProfileFields(initial, { ...initial, nip05: '' })).toEqual({ nip05: '' });
  expect(changedProfileFields(initial, { ...initial, lightningAddress: '' })).toEqual({
    lud16: '',
    lud06: '',
  });
});
