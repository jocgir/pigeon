// The rules of Pochette (its server/rules.ts) that Pigeon needs. Rules 1 and 2 are proposed, not confirmed. Keep the two alike.
import type { Holder } from './reservations.ts';

/** Rule 1. What someone learns of an idea: free, taken by them, or « taken », never by whom nor in which exchange.
 *  A participant can be several holders (a couple's two accounts, their place in the exchange). */
export const takenFor = (i: { holder_kind: string | null; holder_id: string | null }, who: Holder[]): 'me' | 'other' | null =>
  !i.holder_kind ? null : who.some(h => h.kind === i.holder_kind && h.id === i.holder_id) ? 'me' : 'other';

/** Rule 2. Cancelling a whole exchange frees what was reserved in it, everywhere, and tells each person, who may take
 *  the idea again if the gift is already bought. false: the reservations outlive the exchange. */
export const CANCEL_FREES = true;

/** Rule 4, confirmed. Someone may ask, in Pochette, whoever took an idea to free it; the holder answers there or here. After
 *  this many days without an answer, the idea may be freed without them. */
export const ANSWER_DAYS = 7;
/** Rule 4 too. After a no, how many days before asking again. */
export const ASK_AGAIN_DAYS = 30;
