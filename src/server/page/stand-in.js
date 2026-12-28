// Goes in front of an artifact, for two things that it cannot do in its sandbox.

// It has no storage, and an artifact that reads it at its start would stop there. This one
// is in memory, until the page closes.
for (const name of ['localStorage', 'sessionStorage']) {
  const items = new Map();
  const methods = {
    getItem: (key) => items.get(String(key)) ?? null,
    setItem: (key, value) => void items.set(String(key), String(value)),
    removeItem: (key) => void items.delete(String(key)),
    clear: () => items.clear(),
    key: (index) => [...items.keys()][index] ?? null,
  };
  // An artifact may also write `localStorage.theme = 'dark'`.
  const storage = new Proxy(methods, {
    get: (of, key) =>
      key === 'length' ? items.size : Object.hasOwn(of, key) ? of[key] : items.get(key),
    set: (_of, key, value) => {
      methods.setItem(key, value);
      return true;
    },
    has: (of, key) => key in of || items.has(key),
    deleteProperty: (_of, key) => {
      methods.removeItem(key);
      return true;
    },
    ownKeys: () => [...items.keys()],
    getOwnPropertyDescriptor: (_of, key) =>
      items.has(key)
        ? { value: items.get(key), writable: true, enumerable: true, configurable: true }
        : undefined,
  });
  Object.defineProperty(window, name, { value: storage, configurable: true });
}

// The frame may not leave the artifact, so a link to elsewhere would only show an error in
// its place. It opens in a new tab, and one to the artifact itself stays.
addEventListener(
  'click',
  (event) => {
    // The first of the path, because `target` stops at the edge of a custom element.
    const [target] = event.composedPath();
    const link = target instanceof Element ? target.closest('a[href]') : null;
    if (!link || !/^https?:$/.test(link.protocol)) return;
    // Its own address, with another `?` or `#`.
    if (link.origin === location.origin && link.pathname === location.pathname) return;
    link.target = '_blank';
    link.relList.add('noopener');
  },
  true,
);
