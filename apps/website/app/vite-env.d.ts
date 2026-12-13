/// <reference types="vite/client" />

// The website's environment-driven config value
// (`VITE_API_URL`, read by `config/api.ts`). vite/client's own
// `ImportMetaEnv` declares a `[key: string]: any` index signature, which
// would make `import.meta.env.VITE_API_URL` type as `any` (forbidden,
// CLAUDE.md "TypeScript discipline") without this augmentation. TypeScript
// merges this declaration with vite/client's (both are ambient, unexported
// global interfaces), and a named property wins over an index signature for
// a statically known key, so `VITE_API_URL` resolves to `string | undefined`
// instead of `any` -- no cast needed at the call site.
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
