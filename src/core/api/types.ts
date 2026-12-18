import type { components } from './schema';

/** Los esquemas del contrato OpenAPI. Nadie escribe a mano un tipo que ya exista aquí. */
export type Schemas = components['schemas'];

export type SessionGrant = Schemas['SessionGrant'];
export type SessionSummary = Schemas['SessionSummary'];
export type NamedReference = Schemas['NamedReference'];
export type ExchangeRequest = Schemas['ExchangeRequest'];
export type BusinessRegistration = Schemas['BusinessRegistrationRequest'];
export type SwitchBusinessRequest = Schemas['SwitchBusinessRequest'];
/** Lo que una persona puede cambiar de su perfil; solo se envía lo que cambia. */
export type ProfileChanges = Schemas['PatchedProfileRequest'];
/** Una imagen ya guardada en la API. Su `url` es relativa a la API. */
export type StoredFile = Schemas['StoredFile'];
/** Lo que hizo, o haría, una importación desde un archivo con cada una de sus filas. */
export type ImportReport = Schemas['ImportReport'];
export type ImportRow = Schemas['ImportRow'];
export type ImportField = Schemas['ImportField'];

/** Página de una lista, como la entrega cualquier recurso de la API. */
export interface Page<Row> {
  count: number;
  next?: string | null;
  previous?: string | null;
  results: Row[];
}

/** Una fila de un catálogo fijo de la API (`/catalogs/`). */
export interface CatalogRow {
  id: number;
  key: string;
  name: string;
  [extra: string]: unknown;
}

/** Los catálogos fijos, por nombre: `units`, `tax_types`, `business_types`… */
export type Catalogs = Record<string, CatalogRow[]>;
