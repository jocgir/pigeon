// Navigation by the address's hash: #admin=…, #invite=…, #join=…, #me=…, #g=… (main.ts reads it).
let router: () => void = () => {};
export const setRouter = (fn: () => void): void => { router = fn; };
/** Goes to a hash, and draws it again if it is already the current one. */
export const go = (h: string): void => { if (location.hash === '#' + h) router(); else location.hash = h; };
