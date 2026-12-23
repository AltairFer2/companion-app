/**
 * La mitad web de la ventana de cámara: en el navegador no hay lector con
 * cámara, así que no se ofrece ni dibuja nada.
 */
import { render, screen } from '@testing-library/react-native';

import { CAMERA_SCANNER_SUPPORTED, CameraScanner } from './CameraScanner.web';

describe('CameraScanner en web', () => {
  it('no se ofrece', () => {
    expect(CAMERA_SCANNER_SUPPORTED).toBe(false);
  });

  it('abierta no dibuja nada', async () => {
    await render(
      <CameraScanner onClose={jest.fn()} onScan={jest.fn()} title="Escanear código" visible />,
    );

    expect(screen.toJSON()).toBeNull();
  });
});
