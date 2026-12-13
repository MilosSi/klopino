/** @type {import('tailwindcss').Config} */
// Klopino design tokens remapped for NativeWind (mirrors apps/web/src/index.css).
// Semantic names resolve to CSS variables set in src/global.css, which swap
// light↔dark by color scheme — so `bg-surface` etc. mean the same on web and app.
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  // Manual theme control (Welcome/Profil toggle) with LIGHT as the default —
  // never the device scheme. `colorScheme.set()` applies the `dark` class.
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: 'var(--color-bg)',
        surface: 'var(--color-surface)',
        'surface-2': 'var(--color-surface-2)',
        border: 'var(--color-border)',
        'border-strong': 'var(--color-border-strong)',
        ink: 'var(--color-ink)',
        muted: 'var(--color-muted)',
        primary: 'var(--color-primary)',
        'primary-strong': 'var(--color-primary-strong)',
        'primary-text': 'var(--color-primary-text)',
        'on-primary': 'var(--color-on-primary)',
        accent: 'var(--color-accent)',
        'accent-soft': 'var(--color-accent-soft)',
        'accent-ink': 'var(--color-accent-ink)',
        success: 'var(--color-success)',
        'success-soft': 'var(--color-success-soft)',
        'success-ink': 'var(--color-success-ink)',
        warning: 'var(--color-warning)',
        'warning-soft': 'var(--color-warning-soft)',
        'warning-ink': 'var(--color-warning-ink)',
        danger: 'var(--color-danger)',
        'danger-soft': 'var(--color-danger-soft)',
        'danger-ink': 'var(--color-danger-ink)',
        info: 'var(--color-info)',
        'info-soft': 'var(--color-info-soft)',
        'info-ink': 'var(--color-info-ink)',
      },
      fontFamily: {
        'display-regular': ['Bitter_400Regular'],
        display: ['Bitter_600SemiBold'],
        'display-bold': ['Bitter_700Bold'],
        sans: ['Commissioner_400Regular'],
        'sans-medium': ['Commissioner_500Medium'],
        'sans-semibold': ['Commissioner_600SemiBold'],
        'sans-bold': ['Commissioner_700Bold'],
        // Codes, timers, micro-labels (JetBrains Mono) — tabular by default.
        mono: ['JetBrainsMono_500Medium'],
        'mono-semibold': ['JetBrainsMono_600SemiBold'],
        'mono-bold': ['JetBrainsMono_700Bold'],
      },
      borderRadius: {
        sm: '8px',
        md: '10px',
        lg: '14px',
        xl: '16px',
      },
    },
  },
  plugins: [],
};
