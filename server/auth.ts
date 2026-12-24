import type { Express, Request, Response } from 'express';
import {
  handleLogout,
  handlePasswordLogin,
  handleSendEmailOtp,
  handleSession,
  handleSetPassword,
  handleVerifyEmailOtp,
} from './authCore.js';

export function registerCustomAuthRoutes(app: Express, allowedOrigins: string[]): void {
  app.get('/api/auth/session', (req: Request, res: Response) => {
    handleSession(req, res);
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    handleLogout(req, res, allowedOrigins);
  });

  app.post('/api/auth/email/login-password', (req: Request, res: Response) => {
    void handlePasswordLogin(req, res, allowedOrigins);
  });

  app.post('/api/auth/password/set', (req: Request, res: Response) => {
    void handleSetPassword(req, res, allowedOrigins);
  });

  app.post('/api/auth/email/send-otp', (req: Request, res: Response) => {
    void handleSendEmailOtp(req, res, allowedOrigins);
  });

  app.post('/api/auth/email/verify-otp', (req: Request, res: Response) => {
    void handleVerifyEmailOtp(req, res, allowedOrigins);
  });
}
