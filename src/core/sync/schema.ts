import type { BaseColumnType } from '@powersync/common';
import { column, Schema, Table } from '@powersync/common';

import { STATUS_COLUMN, VERSION_COLUMN } from './rows';
import type { LocalColumnType, LocalFields, LocalTable } from './types';

type Columns = Map<string, LocalColumnType>;

/** Columnas de toda tabla que baja, además de `id`, que PowerSync agrega solo. */
const COMMON_COLUMNS: readonly [string, LocalColumnType][] = [
  [STATUS_COLUMN, 'integer'],
  [VERSION_COLUMN, 'integer'],
  ['creado_en', 'text'],
  ['actualizado_en', 'text'],
];

function columnType(type: LocalColumnType): BaseColumnType<number | string | null> {
  return type === 'text' ? column.text : column.integer;
}

function addFields(columns: Columns, fields: LocalFields): void {
  for (const local of Object.values(fields)) {
    columns.set(local.column, local.type);
  }
}

/** Las columnas que usa cada tabla, juntando todo lo que los recursos declaran de ella. */
function collectColumns(tables: readonly LocalTable[]): Map<string, Columns> {
  const byTable = new Map<string, Columns>();
  const columnsOf = (table: string): Columns => {
    const existing = byTable.get(table);
    if (existing) {
      return existing;
    }
    const created: Columns = new Map(COMMON_COLUMNS);
    byTable.set(table, created);
    return created;
  };
  for (const local of tables) {
    addFields(columnsOf(local.table), local.fields);
    addFields(columnsOf(local.table), local.readOnly ?? {});
    for (const object of Object.values(local.writeOnly ?? {})) {
      addFields(columnsOf(local.table), object.fields);
    }
    for (const child of Object.values(local.children ?? {})) {
      const columns = columnsOf(child.table);
      columns.set(child.parentColumn, 'text');
      if (child.kind === 'rows') {
        addFields(columns, child.fields);
        addFields(columns, child.readOnly ?? {});
        for (const lookup of Object.values(child.lookups ?? {})) {
          columnsOf(lookup.table).set(lookup.column, 'text');
        }
      } else {
        columns.set(child.valueColumn, 'text');
      }
    }
    for (const lookup of Object.values(local.lookups ?? {})) {
      columnsOf(lookup.table).set(lookup.column, 'text');
    }
  }
  return byTable;
}

/**
 * Lo que la cola necesita para seguir después de cerrar la app. Son tablas solo del
 * dispositivo (`localOnly`): no bajan, no suben y no pasan por la cola.
 *
 * - `SENT_TABLE`: las operaciones de una transacción tal como se mandaron la
 *   primera vez, para repetirlas idénticas (misma llave, mismo contenido).
 * - `ACCEPTED_TABLE`: por registro, la versión que se capturó y la que se mandó en
 *   el último guardado que la API aceptó. De un alta, que no captura ni manda
 *   versión, queda sin capturada y con la anterior a la inicial.
 * - `REJECTED_TABLE`: lo que la API rechazó de una base en claro que espera su
 *   paso a cifrada, hasta que la persona lo confirma. Al retirar esa base no
 *   queda otra constancia de que el cambio no se guardó.
 * - `TRANSITION_TABLE`: en la base cifrada que nace de ese paso, de quién es y
 *   si ya se verificó.
 * - `KEPT_TABLE`: lo que la API rechazó de un recurso que guarda sus rechazos
 *   (`LocalTable.keepsRejections`), completo y con el motivo, hasta que alguien
 *   lo atiende. Nada se borra de aquí: cada registro cambia de estado.
 */
export const SENT_TABLE = 'local_envio_pendiente';
export const ACCEPTED_TABLE = 'local_version_aceptada';
export const REJECTED_TABLE = 'local_rechazo';
export const TRANSITION_TABLE = 'local_paso_a_cifrada';
export const KEPT_TABLE = 'local_rechazo_por_atender';
/** El estado de una constancia de `KEPT_TABLE` que nadie ha atendido. */
export const KEPT_PENDING = 'pendiente';

const DEVICE_TABLES: Record<string, Table> = {
  [SENT_TABLE]: new Table(
    { operaciones: column.text, versiones_capturadas: column.text },
    { localOnly: true },
  ),
  [ACCEPTED_TABLE]: new Table(
    { version_capturada: column.integer, version_enviada: column.integer },
    { localOnly: true },
  ),
  [REJECTED_TABLE]: new Table(
    { tabla: column.text, registro: column.text, codigo: column.text, mensaje: column.text },
    { localOnly: true },
  ),
  [TRANSITION_TABLE]: new Table(
    { dueno: column.text, verificada: column.integer },
    { localOnly: true },
  ),
  [KEPT_TABLE]: new Table(
    {
      tabla: column.text,
      registro: column.text,
      carga: column.text,
      codigo: column.text,
      mensaje: column.text,
      datos: column.text,
      rechazado_en: column.text,
      estado: column.text,
      resuelto_en: column.text,
    },
    { localOnly: true },
  ),
};

/**
 * El esquema local con lo que declaran los recursos. Cada tabla guarda en sus
 * cambios la versión que conocía la app (`trackMetadata`), para que el servidor
 * detecte si otra persona la cambió antes.
 */
export function buildSchema(tables: readonly LocalTable[]): Schema {
  const definitions: Record<string, Table> = { ...DEVICE_TABLES };
  for (const [name, columns] of collectColumns(tables)) {
    const shape = Object.fromEntries(
      [...columns].map(([columnName, type]) => [columnName, columnType(type)]),
    );
    definitions[name] = new Table(shape, { trackMetadata: true });
  }
  return new Schema(definitions);
}
