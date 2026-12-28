// Navigation by the address's hash: #admin=…, #invite=…, #join=…, #me=…, #g=…, #group=… (main.ts reads it).
let router: () => void | Promise<void> = () => {};
export const setRouter = (fn: () => void | Promise<void>): void => {
  router = fn;
};
/** Draws the current hash again (after a change of language, say); a view that waits gives its promise. */
export const redraw = (): void | Promise<void> => router();
/** Goes to a hash, and draws it again if it is already the current one. */
export const go = (h: string): void => {
  if (location.hash === '#' + h) void router();
  else location.hash = h;
};
