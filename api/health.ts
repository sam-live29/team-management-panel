import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleHealth } from '../server/storeCore.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  await handleHealth(req, res);
}
