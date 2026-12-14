import { t } from '@/core/i18n';

/** Errores por campo, como los entrega la API: `{ nombre: ['mensaje'] }`. */
export type FieldErrors = Record<string, unknown>;

interface ApiErrorInit {
  status: number;
  code: string;
  message: string;
  fields?: FieldErrors;
  data?: unknown;
}

/** La API respondió con un error. Trae su código estable y su mensaje ya en español. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: FieldErrors;
  readonly data?: unknown;

  constructor({ status, code, message, fields, data }: ApiErrorInit) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.data = data;
  }
}

/** No se pudo hablar con la API: sin red, servidor caído o respuesta ilegible. */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super(t('api.networkError'), { cause });
    this.name = 'NetworkError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Arma el error a partir del cuerpo `{code, message, fields?, data?}` de la API. */
export function toApiError(status: number, body: unknown): ApiError {
  if (isRecord(body) && typeof body.code === 'string') {
    return new ApiError({
      status,
      code: body.code,
      message: typeof body.message === 'string' && body.message ? body.message : t('api.unknown'),
      fields: isRecord(body.fields) ? body.fields : undefined,
      data: body.data,
    });
  }
  return new ApiError({ status, code: 'error', message: t('api.unknown') });
}

/** Mensaje que se le puede mostrar a la persona para cualquier error. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof NetworkError) {
    return error.message;
  }
  return t('api.unknown');
}

/** Primer mensaje de cada campo con error, listo para pintarlo junto al campo. */
export function fieldMessages(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !error.fields) {
    return {};
  }
  const messages: Record<string, string> = {};
  for (const [field, detail] of Object.entries(error.fields)) {
    const first = Array.isArray(detail) ? detail.find((item) => typeof item === 'string') : detail;
    if (typeof first === 'string') {
      messages[field] = first;
    }
  }
  return messages;
}
