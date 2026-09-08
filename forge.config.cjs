const { forgeRelease } = require('./scripts/forge-release.cjs');

module.exports = forgeRelease(__dirname, process.platform, process.arch, process.env);
