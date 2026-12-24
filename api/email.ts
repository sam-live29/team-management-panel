import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  handleEmailMessages,
  handleEmailPreferences,
  handleEmailStatus,
  handleEmailUnsubscribe,
  handleSendEmail,
} from '../server/emailCore.js';

type NodeReq = IncomingMessage & {
  query?: Record<string, unknown>;
};

function resolveEmailRoute(req: NodeReq): string {
  const queryRoute = req.query?.['__route'];
  if (typeof queryRoute === 'string' && queryRoute.trim()) {
    return queryRoute.trim().replace(/^\/+|\/+$/g, '');
  }
  if (Array.isArray(queryRoute) && typeof queryRoute[0] === 'string') {
    return queryRoute.map((s) => String(s).trim()).filter(Boolean).join('/');
  }

  const rawUrl = req.url || '';
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    const fromParam = (parsed.searchParams.get('__route') || '').trim().replace(/^\/+|\/+$/g, '');
    if (fromParam) return fromParam;
    if (parsed.pathname.startsWith('/api/email/')) {
      return parsed.pathname.slice('/api/email/'.length).replace(/^\/+|\/+$/g, '');
    }
  } catch {
    // Fallback to empty route
  }
  return '';
}

function getAllowedOrigins(): string[] {
  return (process.env['FRONTEND_ORIGIN'] || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export default async function handler(req: NodeReq, res: ServerResponse): Promise<void> {
  const route = resolveEmailRoute(req);
  const allowedOrigins = getAllowedOrigins();

  switch (route) {
    case 'status':
      await handleEmailStatus(req, res);
      return;
    case 'send':
      await handleSendEmail(req, res, allowedOrigins);
      return;
    case 'messages':
      await handleEmailMessages(req, res);
      return;
    case 'preferences':
      await handleEmailPreferences(req, res, allowedOrigins);
      return;
    case 'unsubscribe':
      await handleEmailUnsubscribe(req, res);
      return;
    default:
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ error: 'API route not found' }));
  }
}
