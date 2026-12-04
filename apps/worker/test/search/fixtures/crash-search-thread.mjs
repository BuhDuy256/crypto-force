import process from 'node:process';
import { parentPort } from 'node:worker_threads';
if (!parentPort) throw new Error('The fixture must run in a worker thread.');
parentPort.on('message', () => {
  process.exit(3);
});
