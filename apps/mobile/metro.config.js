// Metro config for the Homis monorepo. Lets the native app consume @homis/core
// straight from its TypeScript source in packages/core, with no publish step.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// 1. Watch the repo root so edits to packages/core hot-reload here.
config.watchFolders = [repoRoot];

// 2. Resolve node_modules from the app first, then the repo root.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(repoRoot, 'node_modules'),
];

// 3. Alias the shared core to its source entry (matches tsconfig paths).
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules ?? {}),
  '@homis/core': path.resolve(repoRoot, 'packages/core/src'),
};

module.exports = config;
