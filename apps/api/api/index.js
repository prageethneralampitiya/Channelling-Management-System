module.exports = async (req, res) => {
  try {
    const handlerModule = require('../dist/src/vercel-handler');
    const handler = handlerModule.default || handlerModule;
    return await handler(req, res);
  } catch (err) {
    console.error('Vercel NestJS handler error:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: err && err.message ? err.message : String(err),
        code: err && err.code ? err.code : undefined,
      }),
    );
  }
};
