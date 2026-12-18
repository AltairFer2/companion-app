import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { DocumentPickerResult } from 'expo-document-picker';
import { getDocumentAsync } from 'expo-document-picker';

import { FileButton } from './FileButton';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));

const mockPick = jest.mocked(getDocumentAsync);

const ACCEPT = ['.csv', 'text/csv', '.xlsx'];

async function renderButton() {
  const onPick = jest.fn();
  const onError = jest.fn();
  await render(
    <FileButton accept={ACCEPT} label="Elegir archivo" onError={onError} onPick={onPick} />,
  );
  return { onPick, onError };
}

const button = () => screen.getByRole('button', { name: 'Elegir archivo' });

beforeEach(() => {
  mockPick.mockReset();
});

describe('FileButton en Android', () => {
  it('abre el selector solo con los tipos MIME y entrega el archivo elegido', async () => {
    mockPick.mockResolvedValueOnce({
      canceled: false,
      assets: [
        { uri: 'file:///cache/datos.csv', name: 'datos.csv', mimeType: 'text/csv', size: 42 },
      ],
    } as DocumentPickerResult);
    const { onPick } = await renderButton();

    fireEvent.press(button());

    await waitFor(() =>
      expect(onPick).toHaveBeenCalledWith({
        uri: 'file:///cache/datos.csv',
        name: 'datos.csv',
        mimeType: 'text/csv',
        size: 42,
      }),
    );
    expect(mockPick).toHaveBeenCalledWith({
      type: ['text/csv'],
      multiple: false,
      copyToCacheDirectory: true,
    });
  });

  it('si el sistema no informa el tipo ni el peso, entrega valores neutros', async () => {
    mockPick.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/x', name: 'x' }],
    } as DocumentPickerResult);
    const { onPick } = await renderButton();

    fireEvent.press(button());

    await waitFor(() =>
      expect(onPick).toHaveBeenCalledWith(
        expect.objectContaining({ mimeType: 'application/octet-stream', size: 0 }),
      ),
    );
  });

  it('al cancelar no entrega nada', async () => {
    mockPick.mockResolvedValueOnce({ canceled: true, assets: null } as DocumentPickerResult);
    const { onPick, onError } = await renderButton();

    fireEvent.press(button());

    await waitFor(() => expect(mockPick).toHaveBeenCalled());
    expect(onPick).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('avisa cuando el selector del sistema falla', async () => {
    mockPick.mockRejectedValueOnce(new Error('sin selector'));
    const { onError } = await renderButton();

    fireEvent.press(button());

    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(
        'No se pudo abrir el selector de archivos. Inténtalo de nuevo.',
      ),
    );
  });
});
