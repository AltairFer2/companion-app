import {
  DEFAULT_IMAGE_ACCEPT,
  DEFAULT_MAX_IMAGE_BYTES,
  describeFormats,
  formatBytes,
  mimeTypeFromName,
  validateImage,
} from './imageFile';

const LIMITS = { accept: DEFAULT_IMAGE_ACCEPT, maxBytes: DEFAULT_MAX_IMAGE_BYTES };
const ONE_KIB = 1024;
const ONE_MIB = ONE_KIB * ONE_KIB;

describe('validateImage', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp'])('acepta %s dentro del límite', (mimeType) => {
    expect(validateImage({ mimeType, size: ONE_MIB }, LIMITS)).toBeNull();
  });

  it.each(['image/gif', 'image/svg+xml', 'application/pdf', ''])(
    'rechaza el tipo «%s»',
    (mimeType) => {
      expect(validateImage({ mimeType, size: ONE_MIB }, LIMITS)).toBe(
        'Ese tipo de archivo no se acepta. Elige una imagen PNG, JPEG, WEBP.',
      );
    },
  );

  it('acepta una imagen justo en el límite y rechaza la que lo pasa', () => {
    const atLimit = { mimeType: 'image/png', size: DEFAULT_MAX_IMAGE_BYTES };
    const overLimit = { mimeType: 'image/png', size: DEFAULT_MAX_IMAGE_BYTES + ONE_MIB };

    expect(validateImage(atLimit, LIMITS)).toBeNull();
    expect(validateImage(overLimit, LIMITS)).toBe(
      'La imagen pesa 6 MB y el máximo es 5 MB. Elige una más ligera.',
    );
  });

  it('respeta los límites que recibe', () => {
    const limits = { accept: ['image/png'], maxBytes: 200 * ONE_KIB };

    expect(validateImage({ mimeType: 'image/jpeg', size: 1 }, limits)).toBe(
      'Ese tipo de archivo no se acepta. Elige una imagen PNG.',
    );
    expect(validateImage({ mimeType: 'image/png', size: 300 * ONE_KIB }, limits)).toBe(
      'La imagen pesa 300 KB y el máximo es 200 KB. Elige una más ligera.',
    );
  });

  it('deja pasar un tamaño desconocido (0): el servidor vuelve a validar', () => {
    expect(validateImage({ mimeType: 'image/png', size: 0 }, LIMITS)).toBeNull();
  });
});

describe('formatos y tamaños', () => {
  it('describe los formatos aceptados', () => {
    expect(describeFormats(DEFAULT_IMAGE_ACCEPT)).toBe('PNG, JPEG, WEBP');
  });

  it.each([
    [0, '1 KB'],
    [800 * ONE_KIB, '800 KB'],
    [ONE_MIB, '1 MB'],
    [2.5 * ONE_MIB, '2.5 MB'],
  ])('%d bytes se lee «%s»', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });

  it.each([
    ['foto.PNG', 'image/png'],
    ['foto.jpg', 'image/jpeg'],
    ['foto.jpeg', 'image/jpeg'],
    ['foto.webp', 'image/webp'],
    ['documento.pdf', undefined],
    ['sin-extension', undefined],
  ])('el tipo de «%s» es %s', (name, mimeType) => {
    expect(mimeTypeFromName(name)).toBe(mimeType);
  });
});
