// Goes in front of an artifact, for two things that it cannot do in its sandbox.

// It has no storage, and an artifact that reads it at its start would stop there. This one is
// in memory. The app keeps `localStorage` for it: it gives what is there in the name of the
// frame, because that can be read at once, and it hears of each change in a message.
(({ mark, most, fromApp }) => {
  let given;
  try {
    given = JSON.parse(window.name);
  } catch {
    // Without a name from the app, nothing is kept.
  }
  // Another artifact can lead this frame here, with a name that it made up. So a name counts
  // when the app itself filled the frame, or when it has the mark that only this artifact can
  // read. That is for when it loads itself again.
  const isKept = Array.isArray(given?.items) && (fromApp !== undefined || given.mark === mark);
  const kept = new Map(isKept ? given.items : []);
  const changed = new Map();

  const say = () => {
    if (changed.size > 0) parent.postMessage({ kept: [...changed] }, location.origin);
    changed.clear();
  };
  const rename = () => {
    window.name = JSON.stringify({ mark, items: [...kept] });
  };
  let isLeaving = false;
  const hear = (key, value) => {
    if (changed.size === 0) queueMicrotask(say);
    changed.set(key, value);
    // The artifact can store something when it leaves too, after `leave` had its turn.
    if (isLeaving) rename();
  };
  const leave = () => {
    isLeaving = true;
    // It can stay after all, such as when what it went to was a download.
    setTimeout(() => {
      isLeaving = false;
    });
    say();
    rename();
  };
  if (isKept) {
    // `pagehide` alone is too late for Chrome, and Safari on an iPhone knows no `beforeunload`.
    addEventListener('beforeunload', leave);
    addEventListener('pagehide', leave);
  }

  // As the app counts it: an item takes 50 more, for its place there.
  const sizeOf = (key, value) => (value === undefined ? 0 : 50 + key.length + value.length);

  const define = (name, items, onChange) => {
    let size = 0;
    for (const [key, value] of items) size += sizeOf(key, value);
    const set = (key, value) => {
      const before = items.get(key);
      if (before === value) return;
      const after = size - sizeOf(key, before) + sizeOf(key, value);
      if (value !== undefined && after > Number(most)) {
        throw new DOMException(`There is no room for '${key}'.`, 'QuotaExceededError');
      }
      size = after;
      if (value === undefined) items.delete(key);
      else items.set(key, value);
      onChange?.(key, value ?? null);
    };
    const methods = {
      getItem: (key) => items.get(String(key)) ?? null,
      setItem: (key, value) => set(String(key), String(value)),
      removeItem: (key) => set(String(key)),
      clear: () => {
        for (const key of [...items.keys()]) set(key);
      },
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
  };
  define('localStorage', kept, isKept ? hear : undefined);
  define('sessionStorage', new Map());
})(document.currentScript.dataset);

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
