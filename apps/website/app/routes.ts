import { route, type RouteConfig } from '@react-router/dev/routes';

export default [
  route('sitemap.xml', 'routes/sitemap.ts'),
  route(':locale?', 'routes/home.tsx'),
  route(':locale?/partneri', 'routes/partners.tsx'),
] satisfies RouteConfig;
