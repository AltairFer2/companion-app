import { getDesktop } from './bridge';

it('en Android no hay escritorio, aunque exista la marca de Tauri', () => {
  Object.assign(globalThis, { isTauri: true });

  expect(getDesktop()).toBeNull();
  Reflect.deleteProperty(globalThis, 'isTauri');
});
