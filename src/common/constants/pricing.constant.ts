/**
 * Central pricing constants — single source of truth so Book generation
 * charge and hardcopy price never drift out of sync across modules.
 * Currency: EUR, per Rik's confirmation.
 */
export const PRICING = {
  CURRENCY: 'eur',
  BOOK_GENERATION_AMOUNT: 8.99, // one-time charge per book generation
  HARDCOPY_PRICE_PER_COPY: 34.6, // multiplied by quantity in Cart/PrintOrder
} as const;
