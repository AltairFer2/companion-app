import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ImagePickerResult } from 'expo-image-picker';
import { launchImageLibraryAsync } from 'expo-image-picker';

import { ImageField } from './ImageField';
import type { ImageFieldProps } from './ImageField.types';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));

const mockLaunch = jest.mocked(launchImageLibraryAsync);

const CURRENT_URL = 'https://example.test/logo.png';
const PICKED_URI = 'file:///cache/ImagePicker/nueva.jpg';
const ONE_KIB = 1024;

function picked(asset: Record<string, unknown>): ImagePickerResult {
  return { canceled: false, assets: [{ width: 10, height: 10, ...asset }] } as ImagePickerResult;
}

async function renderField(props: Partial<ImageFieldProps> = {}) {
  const onPick = jest.fn();
  const onRemove = jest.fn();
  const view = await render(
    <ImageField label="Logotipo" onPick={onPick} onRemove={onRemove} value={null} {...props} />,
  );
  return { onPick, onRemove, view };
}

const chooseButton = () => screen.getByRole('button', { name: 'Elegir imagen: Logotipo' });

beforeEach(() => {
  mockLaunch.mockReset();
});

describe('ImageField en Android', () => {
  it('sin imagen ofrece elegir una y explica los límites', async () => {
    await renderField();

    expect(screen.getByText('Logotipo')).toBeOnTheScreen();
    expect(chooseButton()).toBeOnTheScreen();
    expect(screen.getByText('PNG, JPEG, WEBP. Máximo 5 MB.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Quitar imagen: Logotipo' })).toBeNull();
  });

  it('entrega la imagen elegida y la muestra de inmediato', async () => {
    mockLaunch.mockResolvedValue(
      picked({ uri: PICKED_URI, fileName: 'nueva.jpg', mimeType: 'image/jpeg', fileSize: 2048 }),
    );
    const { onPick } = await renderField();

    await fireEvent.press(chooseButton());

    expect(mockLaunch).toHaveBeenCalledWith({
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      quality: 1,
    });
    expect(onPick).toHaveBeenCalledWith({
      uri: PICKED_URI,
      name: 'nueva.jpg',
      mimeType: 'image/jpeg',
      size: 2048,
    });
    expect(screen.getByRole('img', { name: 'Vista previa de Logotipo' })).toHaveProp('source', {
      uri: PICKED_URI,
    });
    expect(screen.getByRole('button', { name: 'Cambiar imagen: Logotipo' })).toBeOnTheScreen();
  });

  it('deduce nombre y tipo de la ruta cuando el sistema no los informa', async () => {
    mockLaunch.mockResolvedValue(picked({ uri: 'file:///cache/foto.webp' }));
    const { onPick } = await renderField();

    await fireEvent.press(chooseButton());

    expect(onPick).toHaveBeenCalledWith({
      uri: 'file:///cache/foto.webp',
      name: 'foto.webp',
      mimeType: 'image/webp',
      size: 0,
    });
  });

  it('si la persona cancela no pasa nada', async () => {
    mockLaunch.mockResolvedValue({ canceled: true, assets: null });
    const { onPick } = await renderField();

    await fireEvent.press(chooseButton());

    expect(onPick).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('rechaza un tipo que no se acepta y lo explica', async () => {
    mockLaunch.mockResolvedValue(
      picked({ uri: 'file:///cache/animada.gif', mimeType: 'image/gif', fileSize: 10 }),
    );
    const { onPick } = await renderField();

    await fireEvent.press(chooseButton());

    expect(onPick).not.toHaveBeenCalled();
    expect(
      screen.getByText('Ese tipo de archivo no se acepta. Elige una imagen PNG, JPEG, WEBP.'),
    ).toBeOnTheScreen();
  });

  it('rechaza una imagen que pasa del tamaño máximo', async () => {
    mockLaunch.mockResolvedValue(
      picked({ uri: PICKED_URI, mimeType: 'image/jpeg', fileSize: 300 * ONE_KIB }),
    );
    const { onPick } = await renderField({ maxBytes: 200 * ONE_KIB });

    await fireEvent.press(chooseButton());

    expect(onPick).not.toHaveBeenCalled();
    expect(
      screen.getByText('La imagen pesa 300 KB y el máximo es 200 KB. Elige una más ligera.'),
    ).toBeOnTheScreen();
  });

  it('si la galería falla lo dice en lugar de callarlo', async () => {
    mockLaunch.mockRejectedValue(new Error('sin galería'));
    const { onPick } = await renderField();

    await fireEvent.press(chooseButton());

    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByText('No se pudo abrir la galería. Inténtalo de nuevo.')).toBeOnTheScreen();
  });

  it('con imagen actual la muestra y permite quitarla', async () => {
    const { onRemove } = await renderField({ value: CURRENT_URL });
    expect(screen.getByRole('img', { name: 'Vista previa de Logotipo' })).toHaveProp('source', {
      uri: CURRENT_URL,
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Quitar imagen: Logotipo' }));

    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('sin onRemove no ofrece quitar', async () => {
    await render(<ImageField label="Logotipo" onPick={jest.fn()} value={CURRENT_URL} />);

    expect(screen.queryByRole('button', { name: 'Quitar imagen: Logotipo' })).toBeNull();
  });

  it('mientras sube lo anuncia y bloquea los botones', async () => {
    await renderField({ value: CURRENT_URL, uploading: true });

    expect(screen.getByRole('progressbar', { name: 'Subiendo imagen…' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cambiar imagen: Logotipo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Quitar imagen: Logotipo' })).toBeDisabled();
  });

  it('cuando llega la dirección definitiva, deja la vista previa local', async () => {
    mockLaunch.mockResolvedValue(
      picked({ uri: PICKED_URI, mimeType: 'image/jpeg', fileSize: 2048 }),
    );
    const { view } = await renderField();
    await fireEvent.press(chooseButton());

    await view.rerender(<ImageField label="Logotipo" onPick={jest.fn()} value={CURRENT_URL} />);

    expect(screen.getByRole('img', { name: 'Vista previa de Logotipo' })).toHaveProp('source', {
      uri: CURRENT_URL,
    });
  });

  it('muestra el error que recibe de fuera', async () => {
    await renderField({ error: 'No se pudo subir la imagen.' });

    expect(screen.getByText('No se pudo subir la imagen.')).toBeOnTheScreen();
  });
});
