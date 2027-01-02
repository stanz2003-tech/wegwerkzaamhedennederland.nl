/**
 * A value that is made on first use and then kept. The map panel asks for an answer over every
 * melding in view after each pan and reads only its counts; the words of the answer are made when
 * somebody reads them (INP; the whole country went from 120 to 50 ms on 2026-12-24).
 */
export function lazy<T>(make: () => T): () => T {
  let made: { value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

/**
 * What is read from one object, read once: the published data is never changed in place, so it stays
 * true. A strip of fourteen days parsed the working times of one melding 1,628 times (2026-12-24).
 */
export function perObject<K extends object, V>(read: (source: K) => V): (source: K) => V {
  const known = new WeakMap<K, { value: V }>();
  return (source) => {
    const hit = known.get(source);
    if (hit) return hit.value;
    const made = { value: read(source) };
    known.set(source, made);
    return made.value;
  };
}
