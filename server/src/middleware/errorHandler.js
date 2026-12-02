export class AppError extends Error {
  constructor(status, code, message, extra = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: err.code,
      message: err.message,
      ...(err.extra || {}),
    });
  }

  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'payload_too_large',
      message: 'Request payload exceeds maximum allowed size',
    });
  }

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'invalid_json',
      message: 'Malformed JSON request body',
    });
  }

  console.error('Unhandled server error:', err);
  return res.status(500).json({
    error: 'internal_error',
    message: 'An unexpected error occurred',
  });
}
