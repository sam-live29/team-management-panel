import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleLogout } from '../../server/authCore.js';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const allowed = (process.env['FRONTEND_ORIGIN'] || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  handleLogout(req, res, allowed);
}
