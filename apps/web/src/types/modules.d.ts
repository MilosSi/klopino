// Ambient module declarations (this file is a SCRIPT — no top-level import/export).

// CSS-only side-effect font packages (no JS types).
declare module '@fontsource-variable/bitter';
declare module '@fontsource-variable/caveat';
declare module '@fontsource-variable/commissioner';

// jest-axe ships no type declarations; declare the minimal surface we use.
declare module 'jest-axe' {
  export interface AxeResults {
    violations: unknown[];
  }
  export function axe(
    html: Element | string,
    options?: Record<string, unknown>,
  ): Promise<AxeResults>;
  export const toHaveNoViolations: Record<string, unknown>;
}
