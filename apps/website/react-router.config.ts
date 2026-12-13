import type { Config } from '@react-router/dev/config';
import { prerenderPaths } from './app/config/site';

export default {
  ssr: false,
  prerender: [...prerenderPaths(), '/sitemap.xml'],
} satisfies Config;
