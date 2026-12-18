import { findResource, modules, resourcePath } from './index';

const PERMISSION_PATTERN = /^[a-z_]+\.[a-z_]+\.(ver|crear|editar|inactivar)$/;

const resources = modules.flatMap((module) =>
  module.resources.map((resource) => ({ module, resource })),
);

describe('registro de módulos', () => {
  it('no repite rutas de la app ni de la API', () => {
    const appPaths = resources.map(({ module, resource }) =>
      resourcePath(module.key, resource.key),
    );
    const apiPaths = resources.map(({ resource }) => resource.path);

    expect(new Set(appPaths).size).toBe(appPaths.length);
    expect(new Set(apiPaths).size).toBe(apiPaths.length);
  });

  it.each(resources.map(({ module, resource }) => [`${module.key}/${resource.key}`, resource]))(
    '%s está bien declarado',
    (_name, resource) => {
      expect(resource.path).toMatch(/^\/[a-z-]+\/$/);
      expect(resource.title).not.toBe('');
      expect(resource.singular).not.toBe('');
      expect(resource.columns.length).toBeGreaterThan(0);
      // Solo un recurso que se captura necesita formulario; la cartera de crédito solo se consulta.
      const editable = resource.permissions.create ?? resource.permissions.update;
      expect(resource.fields.length > 0).toBe(editable !== undefined);
      for (const permission of Object.values(resource.permissions)) {
        expect(permission).toMatch(PERMISSION_PATTERN);
      }
      const fieldNames = resource.fields.map((field) => field.name);
      expect(new Set(fieldNames).size).toBe(fieldNames.length);
    },
  );

  it('encuentra un recurso por los segmentos de su ruta', () => {
    expect(findResource('catalog', 'products')).toMatchObject({ basePath: '/catalog/products' });
    expect(findResource('catalog', 'no-existe')).toBeUndefined();
    expect(findResource(undefined, 'products')).toBeUndefined();
  });
});
