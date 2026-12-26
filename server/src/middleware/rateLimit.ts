import type { NextFunction, Request, Response } from 'express';
import { SlidingWindowRateLimiter } from '../services/moderation.js';

export function rateLimitByIp(
  maxRequests: number,
  windowMs: number,
  label: string,
) {
  const limiter = new SlidingWindowRateLimiter(maxRequests, windowMs);

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    if (!limiter.allow(key)) {
      res.status(429).json({ error: `Too many ${label} requests, please try again later` });
      return;
    }
    next();
  };
}
