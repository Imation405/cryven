const { getDefaultConfig } = require("expo/metro-config");
require("./scripts/prepare-trainers.mjs");

const config = getDefaultConfig(__dirname);

// The playground keeps its own React version. Native dependencies must resolve
// the same React as this app, including JSX/runtime subpaths, regardless of hoisting.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (/^(react|react-dom)(\/|$)/.test(moduleName)) {
    return {
      type: "sourceFile",
      filePath: require.resolve(moduleName, { paths: [__dirname] }),
    };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
