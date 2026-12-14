import { screen } from '@testing-library/react-native';

type HostInstance = typeof screen.container;

const IMAGE_HOST_TYPE = 'Image';

/**
 * Imágenes que hay en pantalla. Las decorativas (una foto dentro de un avatar
 * que ya se anuncia con su nombre) no tienen nombre accesible, así que no se
 * pueden buscar por rol: aquí se buscan por su tipo nativo.
 */
export function hostImages(): HostInstance[] {
  const found: HostInstance[] = [];
  const visit = (node: HostInstance) => {
    if (node.type === IMAGE_HOST_TYPE) {
      found.push(node);
    }
    for (const child of node.children) {
      if (typeof child !== 'string') {
        visit(child);
      }
    }
  };
  visit(screen.container);
  return found;
}
