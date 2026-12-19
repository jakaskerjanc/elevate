// The URL hash holds the whole view, so a copied link reopens it: MapLibre's `map=` position,
// the route planner's r/p/d/c/l/s/f and the base map's `b`. Each writer changes only its own keys.

export function hashParams(): URLSearchParams {
  return new URLSearchParams(location.hash.slice(1));
}

/** Changes the hash in place (no history entry), keeping every other parameter. */
export function updateHash(change: (params: URLSearchParams) => void): void {
  const params = hashParams();
  change(params);
  // Same format MapLibre writes (it decodes its own parameter the same way).
  const hash = decodeURIComponent(params.toString()).replace(/=&/g, "&").replace(/=$/, "");
  history.replaceState(history.state, "", location.href.replace(/(#.*)?$/, hash ? `#${hash}` : ""));
}
