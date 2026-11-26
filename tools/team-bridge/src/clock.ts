/** Milliseconds since the epoch. Injected so tests can move time by hand. */
export type Clock = () => number;

/** A number in [0, 1), like Math.random. Injected so tests can pick lines deterministically. */
export type Random = () => number;
