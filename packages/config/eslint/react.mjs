import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

/** React-specific flat configs for the web app. */
export const reactConfig = [reactHooks.configs.flat.recommended, reactRefresh.configs.vite];
