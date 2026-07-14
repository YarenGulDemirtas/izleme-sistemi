async function checkHttp(url) {
  const start = Date.now();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const elapsedMs = Date.now() - start;
    return {
      up: response.status < 400,
      statusCode: response.status,
      responseMs: elapsedMs,
      error: null,
    };
  } catch (err) {
    return {
      up: false,
      statusCode: null,
      responseMs: null,
      error: err.message,
    };
  }
}

module.exports = { checkHttp };
