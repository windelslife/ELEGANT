// Local SMTP sink for acceptance testing: accepts anything on 127.0.0.1:2525
// and appends each delivered message to data/e2e-sink.ndjson (git-ignored).
// Usage: node scripts/smtp-sink.mjs   (then run scripts/e2e-messages.ts)
import { createServer } from 'node:http';
import { appendFileSync, writeFileSync, existsSync } from 'node:fs';
import { SMTPServer } from 'smtp-server';

const CAPTURE_FILE = new URL('../data/e2e-sink.ndjson', import.meta.url).pathname;
if (!existsSync(CAPTURE_FILE)) writeFileSync(CAPTURE_FILE, '');

const server = new SMTPServer({
  authOptional: true,
  disabledCommands: ['STARTTLS'],
  logger: false,
  onData(stream, session, callback) {
    let data = '';
    stream.on('data', (chunk) => { data += chunk; });
    stream.on('end', () => {
      const record = {
        receivedAt: new Date().toISOString(),
        from: session.envelope.mailFrom?.address ?? null,
        to: session.envelope.rcptTo.map((entry) => entry.address),
        data,
      };
      appendFileSync(CAPTURE_FILE, `${JSON.stringify(record)}\n`);
      console.log(`[sink] mail from ${record.from} to ${record.to.join(', ')}`);
      callback();
    });
    stream.on('error', () => callback(new Error('stream error')));
  },
});

server.on('error', (error) => console.error('[sink] error', error));
server.listen(2525, '127.0.0.1', () => console.log('smtp-sink ready on 127.0.0.1:2525'));

const api = createServer((request, response) => {
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({ ok: true }));
});
api.listen(2526, '0.0.0.0', () => console.log('sink status on :2526'));
