// The cards opened from the right-hand map controls (Map & routing, Base map, Trail closures)
// sit in the same place, so only one is open at a time: opening one closes the others.

const OPEN_EVENT = "elevate:card-open";

/** Tells the other cards that `owner` just opened its card. */
export function announceCardOpen(owner: object): void {
  document.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: owner }));
}

/** Calls `close` when another card opens; returns a function that stops listening. */
export function closeOnOtherCard(owner: object, close: () => void): () => void {
  const listener = (e: Event) => {
    if ((e as CustomEvent).detail !== owner) close();
  };
  document.addEventListener(OPEN_EVENT, listener);
  return () => document.removeEventListener(OPEN_EVENT, listener);
}
