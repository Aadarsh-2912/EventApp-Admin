// Pointing to unified root config to ensure single instance
const rootConfig = require('../../config/firebase');

// Exporting with compatibility for existing code that might use specific function names
module.exports = {
  ...rootConfig,
  getAdmin: () => rootConfig.admin
};
