const handlerModule = require('../dist/src/vercel-handler');
const handler = handlerModule.default || handlerModule;

module.exports = async (req, res) => {
  return handler(req, res);
};
