/** ISO strings arrive over the wire; the app works with real Dates. */
export type Wire<T> = {
  [K in keyof T]: T[K] extends Date
    ? string
    : T[K] extends Date | null
      ? string | null
      : T[K] extends object
        ? Wire<T[K]>
        : T[K];
};
