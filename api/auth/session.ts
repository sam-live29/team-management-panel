import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleSession } from '../../server/authCore.js';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  handleSession(req, res);
}
