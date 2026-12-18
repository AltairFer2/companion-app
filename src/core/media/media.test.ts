import { fileForm, mediaUrl } from './media';

const API_URL = 'http://api.test';

describe('mediaUrl', () => {
  it('completa la ruta de una imagen de la API', () => {
    expect(mediaUrl('/api/v1/media/negocio/imagen.png', API_URL)).toBe(
      'http://api.test/api/v1/media/negocio/imagen.png',
    );
  });

  it('sin imagen no hay dirección', () => {
    expect(mediaUrl(null, API_URL)).toBeNull();
    expect(mediaUrl(undefined, API_URL)).toBeNull();
    expect(mediaUrl('', API_URL)).toBeNull();
  });

  it('descarta cualquier dirección que no sea una imagen de la API', () => {
    expect(mediaUrl('https://sitio-ajeno.example/rastreador.png', API_URL)).toBeNull();
    expect(mediaUrl('//sitio-ajeno.example/x.png', API_URL)).toBeNull();
    expect(mediaUrl('javascript:alert(1)', API_URL)).toBeNull();
    expect(mediaUrl('/api/v1/products/', API_URL)).toBeNull();
  });
});

describe('fileForm', () => {
  it('en el navegador envía el archivo que entregó el selector', () => {
    const file = new Blob(['contenido'], { type: 'image/png' });
    const append = jest.spyOn(FormData.prototype, 'append');

    fileForm({ uri: 'blob:local', name: 'foto.png', mimeType: 'image/png', file });

    expect(append).toHaveBeenCalledWith('file', file, 'foto.png');
    append.mockRestore();
  });

  it('en Android envía la ubicación del archivo con su nombre y su tipo', () => {
    const append = jest.spyOn(FormData.prototype, 'append');

    fileForm({ uri: 'file:///fotos/foto.jpg', name: 'foto.jpg', mimeType: 'image/jpeg' });

    expect(append).toHaveBeenCalledWith('file', {
      uri: 'file:///fotos/foto.jpg',
      name: 'foto.jpg',
      type: 'image/jpeg',
    });
    append.mockRestore();
  });

  it('agrega los datos extra después del archivo', () => {
    const append = jest.spyOn(FormData.prototype, 'append');

    fileForm(
      { uri: 'file:///datos.csv', name: 'datos.csv', mimeType: 'text/csv' },
      { confirm: 'true' },
    );

    expect(append).toHaveBeenLastCalledWith('confirm', 'true');
    append.mockRestore();
  });
});
