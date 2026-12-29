// The rules of Pochette (its server/rules.ts) that Pigeon needs. They are proposed, not confirmed: keep the two alike.
import type { Holder } from './reservations.ts';

/** Rule 1. What someone learns of an idea: free, taken by them, or « taken », never by whom nor in which exchange.
 *  A participant can be several holders (a couple's two accounts, their place in the exchange). */
export const takenFor = (i: { holder_kind: string | null; holder_id: string | null }, who: Holder[]): 'me' | 'other' | null =>
  !i.holder_kind ? null : who.some(h => h.kind === i.holder_kind && h.id === i.holder_id) ? 'me' : 'other';

/** Rule 2. Cancelling a whole exchange frees what was reserved in it, everywhere, and tells each person, who may take
 *  the idea again if the gift is already bought. false: the reservations outlive the exchange. */
export const CANCEL_FREES = true;
