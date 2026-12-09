/**
 * Central pricing constants — single source of truth so Book generation
 * charge and hardcopy price never drift out of sync across modules.
 * Currency: EUR, per Rik's confirmation.
 */
export const PRICING = {
  CURRENCY: 'eur',
  BOOK_GENERATION_AMOUNT: 8.99, // one-time charge per book generation
  HARDCOPY_PRICE_PER_COPY: 34.6, // multiplied by quantity in Cart/PrintOrder
  GIFT_BOX_PRICE_PER_COPY: 7.85, // optional gift box, charged per copy
  VAT_NOTE: '(incl. 6% BTW)', // shown under every Stripe checkout line
} as const;

/** Max AI image regenerations (cover + pages) allowed per book. */
export const MAX_IMAGE_EDITS_PER_BOOK = Number(process.env.IMAGE_EDIT_LIMIT) > 0 ? Number(process.env.IMAGE_EDIT_LIMIT) : 4;

/**
 * Hardcopy shipping fee (EUR), charged once per print checkout.
 * Only these countries can be shipped to; the server decides the fee,
 * never the client.
 */
export const HARDCOPY_SHIPPING_FEES = {
  Belgium: 3.5,
  Netherlands: 3.5,
  UK: 5.5,
  France: 5.5,
} as const;

export type ShippingCountry = keyof typeof HARDCOPY_SHIPPING_FEES;
export const SHIPPING_COUNTRIES = Object.keys(
  HARDCOPY_SHIPPING_FEES,
) as ShippingCountry[];
