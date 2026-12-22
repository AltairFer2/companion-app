import { fireEvent, render, screen } from '@testing-library/react-native';

import { ConfigError, getConfig } from '@/core/config';

import { ToastProvider } from '../feedback/Toast';
import { COMPACT_TEST_WIDTH, EXPANDED_TEST_WIDTH, setWindowWidth } from '../testing/window';
import { ThemeProvider } from '../theme/ThemeProvider';
import { ShowcaseScreen } from './ShowcaseScreen';

jest.mock('@/core/config', () => ({
  ...jest.requireActual<typeof import('@/core/config')>('@/core/config'),
  getConfig: jest.fn(),
}));

const mockGetConfig = jest.mocked(getConfig);

const SECTION_TITLES = [
  'Texto y acomodo',
  'Marca y neón',
  'Botones',
  'Formularios',
  'Imágenes y perfil',
  'Tabla de datos',
  'Avisos y estados',
  'Entorno',
];

function renderShowcase() {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <ShowcaseScreen />
      </ToastProvider>
    </ThemeProvider>,
  );
}

async function openSection(title: string) {
  await fireEvent.press(screen.getByRole('link', { name: title }));
}

beforeEach(() => {
  mockGetConfig.mockReturnValue({
    env: 'dev',
    apiUrl: 'http://localhost:8000',
    localDbEncryption: false,
    localDbTransition: false,
  });
});

describe('ShowcaseScreen en expandido', () => {
  beforeEach(async () => {
    await setWindowWidth(EXPANDED_TEST_WIDTH);
  });

  it('abre en la primera sección y lista todas en el menú', async () => {
    await renderShowcase();

    expect(screen.getByRole('heading', { name: 'Texto y acomodo' })).toBeOnTheScreen();
    expect(screen.getAllByRole('link').map((link) => link.props.accessibilityLabel)).toEqual(
      SECTION_TITLES,
    );
    expect(screen.getAllByText('Expandido').length).toBeGreaterThan(0);
  });

  it.each(SECTION_TITLES)('muestra la sección «%s» sin errores', async (title) => {
    await renderShowcase();

    await openSection(title);

    expect(screen.getByRole('heading', { name: title })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: title })).toBeSelected();
  });

  it('los botones de muestra responden', async () => {
    await renderShowcase();
    await openSection('Botones');

    await fireEvent.press(screen.getByRole('button', { name: 'Primario' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Secundario' }));

    expect(screen.getByText('Botones presionados: 2')).toBeOnTheScreen();
  });

  it('el formulario marca los campos que faltan y se guarda al completarlos', async () => {
    await renderShowcase();
    await openSection('Formularios');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByText('Escribe el nombre del producto.')).toBeOnTheScreen();
    expect(screen.getByText('Elige una categoría.')).toBeOnTheScreen();
    expect(screen.getByText('Revisa los campos marcados.')).toBeOnTheScreen();

    await fireEvent.changeText(
      screen.getByLabelText('Nombre del producto (obligatorio)'),
      'Cuaderno',
    );
    await fireEvent.press(screen.getByRole('combobox', { name: 'Categoría (obligatorio)' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Papelería' }));
    await fireEvent.press(
      screen.getByRole('checkbox', { name: 'Confirmo que los datos son correctos' }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByText('Formulario guardado.')).toBeOnTheScreen();
    expect(screen.queryByText('Escribe el nombre del producto.')).toBeNull();
  });

  it('la tabla busca, pagina y abre el detalle de una fila', async () => {
    await renderShowcase();
    await openSection('Tabla de datos');
    expect(screen.getByText('Página 1 de 3')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Página 2 de 3')).toBeOnTheScreen();
    expect(screen.getByText('Arroz blanco 1 kg')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText('Buscar por nombre o SKU'), 'martillo');
    expect(screen.getByText('Página 1 de 1')).toBeOnTheScreen();
    expect(screen.queryByText('Arroz blanco 1 kg')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Martillo de uña 16 oz' }));
    expect(screen.getByRole('heading', { name: 'Martillo de uña 16 oz' })).toBeOnTheScreen();
    // El precio aparece en la fila y en la ventana de detalle.
    expect(screen.getAllByText('$189.00')).toHaveLength(2);
  });

  it('la tabla muestra el estado vacío cuando la búsqueda no encuentra nada', async () => {
    await renderShowcase();
    await openSection('Tabla de datos');

    await fireEvent.changeText(screen.getByLabelText('Buscar por nombre o SKU'), 'zapatos');

    expect(screen.getByRole('heading', { name: 'Ningún producto coincide' })).toBeOnTheScreen();
  });

  it('inactivar un producto pide confirmación y lo quita de la lista', async () => {
    await renderShowcase();
    await openSection('Tabla de datos');

    await fireEvent.press(screen.getByRole('button', { name: 'Inactivar Lápiz de grafito No. 2' }));
    expect(screen.getByRole('heading', { name: '¿Inactivar el producto?' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Inactivar' }));

    expect(screen.queryByText('Lápiz de grafito No. 2')).toBeNull();
    expect(screen.getByText('Se inactivó «Lápiz de grafito No. 2».')).toBeOnTheScreen();
  });

  it('los avisos abren y cierran sus diálogos', async () => {
    await renderShowcase();
    await openSection('Avisos y estados');

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir aviso' }));
    expect(screen.getByRole('heading', { name: 'Sin conexión' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Aceptar' }));
    expect(screen.queryByRole('heading', { name: 'Sin conexión' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir confirmación' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    expect(screen.getByText('Acción confirmada.')).toBeOnTheScreen();
  });

  it('la sección de entorno muestra la configuración leída', async () => {
    await renderShowcase();

    await openSection('Entorno');

    expect(screen.getByText('dev')).toBeOnTheScreen();
    expect(screen.getByText('http://localhost:8000')).toBeOnTheScreen();
  });

  it('la sección de entorno explica qué falta cuando la configuración no es válida', async () => {
    mockGetConfig.mockImplementation(() => {
      throw new ConfigError('Falta la variable de entorno EXPO_PUBLIC_API_URL.');
    });
    await renderShowcase();

    await openSection('Entorno');

    expect(screen.getByRole('heading', { name: 'Falta configurar el entorno' })).toBeOnTheScreen();
    expect(screen.getByText('Falta la variable de entorno EXPO_PUBLIC_API_URL.')).toBeOnTheScreen();
  });
});

describe('ShowcaseScreen en compacto', () => {
  beforeEach(async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
  });

  it('cambia de sección desde el cajón del menú', async () => {
    await renderShowcase();
    expect(screen.getAllByText('Compacto').length).toBeGreaterThan(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir menú' }));
    await openSection('Tabla de datos');

    expect(screen.getByRole('heading', { name: 'Tabla de datos' })).toBeOnTheScreen();
    expect(screen.queryByRole('link')).toBeNull();
    // En compacto la tabla es una lista de tarjetas: no hay encabezado de columnas.
    expect(screen.queryByText('SKU')).toBeNull();
    expect(screen.getByText('Cuaderno profesional 100 hojas')).toBeOnTheScreen();
  });
});
