// The shared packages are TypeScript sources that import each other as "./file.js".
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const resolve = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, name, platform) => {
  const next = resolve ?? context.resolveRequest;
  const shared = /[\\/]packages[\\/][\w-]+[\\/]src[\\/]/.test(context.originModulePath);
  if (shared && name.startsWith(".") && name.endsWith(".js")) {
    return next(context, name.slice(0, -3), platform);
  }
  return next(context, name, platform);
};

module.exports = config;
