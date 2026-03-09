// Pointing to unified root config to ensure single instance
const rootConfig = require('../../config/firebase');

// Exporting with compatibility for existing code
module.exports = {
  ...rootConfig,
  getAdmin: () => rootConfig.admin
};
