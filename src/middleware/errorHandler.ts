import { Request, Response, NextFunction } from 'express';

export interface AppError extends Error {
  status?: number;
  detail?: string;
  code?: string;
}

export const errorHandler = (
  err: AppError,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const status = err.status || 500;
  const message = err.message || 'Error interno del servidor';
  const detail = err.detail || message;

  // Logging detallado en consola para desarrollo/QA
  console.error(`[ERROR] ${req.method} ${req.path} - ${status}: ${message}`);
  if (err.stack) {
    // console.error(err.stack); // Opcional: demasiado ruido en logs normales
  }

  return res.status(status).json({
    status,
    message,
    detail,
    code: err.code || 'INTERNAL_ERROR',
    timestamp: new Date().toISOString()
  });
};
