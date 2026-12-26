/**
 * Identificadores fijos de catálogos de la API que cambian cómo se comporta la
 * app. Son los mismos en todos los negocios: no se piden, se conocen.
 */

/** `payment_types` (`cat_tipo_metodo_pago`): solo el efectivo da cambio y el crédito se debe. */
export const PAYMENT_TYPE_CASH = 1;
export const PAYMENT_TYPE_CREDIT = 5;

/** `credit_term_types` (`cat_tipo_plazo_credito`): en pagos o con fecha límite. */
export const CREDIT_TERM_PAYMENTS = 1;
export const CREDIT_TERM_DEADLINE = 2;
