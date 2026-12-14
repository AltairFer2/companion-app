import { fireEvent, render, screen } from '@testing-library/react-native';

import { hostImages } from '../testing/hostImages';
import { Text } from '../typography/Text';
import { Avatar, initialsOf } from './Avatar';
import { Cover } from './Cover';
import { Thumbnail } from './Thumbnail';

const PHOTO_URL = 'https://example.test/foto.webp';

describe('initialsOf', () => {
  it.each([
    ['Ana López', 'AL'],
    ['  ana   maría  pérez ', 'AM'],
    ['Mitsu', 'M'],
    ['', ''],
  ])('«%s» → «%s»', (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });
});

describe('Avatar', () => {
  it('sin foto ni icono muestra las iniciales y se anuncia con el nombre', async () => {
    await render(<Avatar name="Ana López" />);

    expect(screen.getByRole('img', { name: 'Ana López' })).toBeOnTheScreen();
    expect(screen.getByText('AL')).toBeOnTheScreen();
  });

  it('con icono lo muestra en lugar de las iniciales', async () => {
    await render(<Avatar icon="storefront" name="Papelería Mitsu" />);

    expect(screen.queryByText('PM')).toBeNull();
    expect(screen.getByRole('img', { name: 'Papelería Mitsu' })).toBeOnTheScreen();
  });

  it('con foto la muestra, y si no carga vuelve a las iniciales', async () => {
    await render(<Avatar icon={null} imageUrl={PHOTO_URL} name="Ana López" />);
    const [photo] = hostImages();
    expect(photo).toHaveProp('source', { uri: PHOTO_URL });
    expect(screen.queryByText('AL')).toBeNull();

    await fireEvent(photo, 'error');

    expect(screen.getByText('AL')).toBeOnTheScreen();
    expect(hostImages()).toHaveLength(0);
  });

  it('sin nombre no deja el círculo vacío', async () => {
    await render(<Avatar name="" testID="avatar" />);

    expect(screen.getByTestId('avatar').children).toHaveLength(1);
  });
});

describe('Thumbnail', () => {
  it('sin imagen muestra el icono de respaldo y conserva su nombre', async () => {
    await render(<Thumbnail accessibilityLabel="Cuaderno" fallbackIcon="notebook" />);

    expect(screen.getByRole('img', { name: 'Cuaderno' })).toBeOnTheScreen();
    expect(hostImages()).toHaveLength(0);
  });

  it('con imagen la muestra, y si no carga pasa al respaldo', async () => {
    await render(<Thumbnail accessibilityLabel="Cuaderno" imageUrl={PHOTO_URL} />);
    const [image] = hostImages();
    expect(image).toHaveProp('source', { uri: PHOTO_URL });

    await fireEvent(image, 'error');

    expect(hostImages()).toHaveLength(0);
    expect(screen.getByRole('img', { name: 'Cuaderno' })).toBeOnTheScreen();
  });
});

describe('Cover', () => {
  it('sin imagen deja el degradado de la marca y dibuja su contenido', async () => {
    await render(
      <Cover testID="cover">
        <Text tone="onMedia">Hola, Ana</Text>
      </Cover>,
    );

    expect(screen.getByTestId('cover')).toBeOnTheScreen();
    expect(screen.getByText('Hola, Ana')).toBeOnTheScreen();
    expect(hostImages()).toHaveLength(0);
  });

  it('con imagen la muestra con su descripción', async () => {
    await render(<Cover accessibilityLabel="Fachada del negocio" imageUrl={PHOTO_URL} />);

    expect(screen.getByLabelText('Fachada del negocio')).toHaveProp('source', { uri: PHOTO_URL });
  });

  it('si la imagen no carga vuelve al degradado', async () => {
    await render(<Cover imageUrl={PHOTO_URL} />);

    await fireEvent(hostImages()[0], 'error');

    expect(hostImages()).toHaveLength(0);
  });
});
