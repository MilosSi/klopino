// Expo Metro config for the pnpm monorepo + NativeWind.
// Watches the workspace root so `@so/contracts` resolves, and pins module
// resolution to the app + root node_modules (pnpm's non-flat layout).
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
// Hierarchical lookup stays ON: the workspace `@so/*` packages are symlinked into
// each consumer's node_modules (not hoisted to the root), so `@so/contracts`
// resolving `@so/domain` needs the node_modules-chain walk.

module.exports = withNativeWind(config, { input: './src/global.css' });
