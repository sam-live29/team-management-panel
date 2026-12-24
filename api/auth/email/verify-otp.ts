import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleVerifyEmailOtp } from '../../../server/authCore.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const allowed = (process.env['FRONTEND_ORIGIN'] || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  await handleVerifyEmailOtp(req, res, allowed);
}
