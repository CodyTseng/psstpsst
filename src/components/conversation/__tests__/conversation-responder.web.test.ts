/** @jest-environment jsdom */

type ResponderSystem = {
  attachListeners: () => void;
  addNode: (
    id: string,
    node: HTMLElement,
    config: {
      onStartShouldSetResponder: () => boolean;
      onResponderRelease: () => void;
    },
  ) => void;
  removeNode: (id: string) => void;
  getResponderNode: () => HTMLElement | null;
};

it('keeps the context menu and primary click while ignoring unpaired mouse releases', () => {
  const responder = jest.requireActual<ResponderSystem>(
    'react-native-web/dist/cjs/modules/useResponderEvents/ResponderSystem',
  );
  const row = document.createElement('div');
  document.body.appendChild(row);
  const release = jest.fn();
  const contextMenu = jest.fn();
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
  row.addEventListener('contextmenu', contextMenu);
  responder.attachListeners();
  responder.addNode('conversation', row, {
    onStartShouldSetResponder: () => true,
    onResponderRelease: release,
  });

  function mouse(type: string, button: number, buttons: number) {
    row.dispatchEvent(new MouseEvent(type, { bubbles: true, button, buttons }));
  }

  try {
    mouse('mouseup', 0, 0);
    mouse('mousedown', 2, 2);
    mouse('contextmenu', 2, 2);
    mouse('mouseup', 2, 0);
    expect(contextMenu).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();

    mouse('mousedown', 0, 1);
    expect(responder.getResponderNode()).toBe(row);
    mouse('mouseup', 2, 1);
    expect(responder.getResponderNode()).toBe(row);
    mouse('mouseup', 0, 0);
    expect(release).toHaveBeenCalledTimes(1);
    expect(responder.getResponderNode()).toBeNull();
    expect(warning).not.toHaveBeenCalled();
  } finally {
    responder.removeNode('conversation');
    row.remove();
    warning.mockRestore();
  }
});
