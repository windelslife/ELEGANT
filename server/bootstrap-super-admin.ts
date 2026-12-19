import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { AdminRole } from '@prisma/client';
import { getPrisma } from './db.js';
import { hashPassword, normalizeEmail } from './auth-security.js';

async function main() {
  const database = getPrisma();
  if (!database) throw new Error('DATABASE_URL is required before bootstrapping an administrator.');
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Run this command in a private interactive terminal so the password is not exposed in shell history or logs.');

  const prompts = createInterface({ input: stdin, output: stdout });
  try {
    const fullName = (await prompts.question('Super Admin full name: ')).trim();
    const email = normalizeEmail(await prompts.question('Super Admin email: '));
    if (fullName.length < 2 || fullName.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new Error('Enter a valid name and email address.');
    }

    const password = await readSecret('Choose a private password (14+ characters): ');
    if (password.length < 14 || password.length > 256) throw new Error('Password must contain between 14 and 256 characters.');
    const confirmation = await readSecret('Confirm password: ');
    if (password !== confirmation) throw new Error('Passwords did not match. Nothing was created.');

    const passwordHash = await hashPassword(password);
    const user = await database.$transaction(async (transaction) => {
      const activeSuperAdmins = await transaction.adminUser.count({ where: { role: AdminRole.SUPER_ADMIN, disabledAt: null } });
      if (activeSuperAdmins > 0) throw new Error('An active Super Admin already exists. Use the authenticated team controls to manage accounts.');
      const created = await transaction.adminUser.create({
        data: { email, fullName, passwordHash, role: AdminRole.SUPER_ADMIN, mustChangePassword: false },
        select: { id: true, email: true, fullName: true },
      });
      await transaction.auditLog.create({ data: { actorId: created.id, action: 'admin.user.bootstrapped', entityType: 'AdminUser', entityId: created.id, details: { role: AdminRole.SUPER_ADMIN } } });
      return created;
    }, { isolationLevel: 'Serializable' });
    stdout.write(`Created Super Admin account for ${user.email}. No password was printed.\n`);
  } finally {
    prompts.close();
    await database.$disconnect();
  }
}

function readSecret(label: string) {
  return new Promise<string>((resolve, reject) => {
    stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const finish = (error?: Error) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === '\u0003') { finish(new Error('Interrupted. No account was created.')); return; }
        if (character === '\r' || character === '\n') { finish(); return; }
        if (character === '\u007f' || character === '\b') {
          if (value.length > 0) { value = value.slice(0, -1); stdout.write('\b \b'); }
          continue;
        }
        if (character >= ' ' && character !== '\u007f' && value.length < 256) { value += character; stdout.write('*'); }
      }
    };
    stdin.on('data', onData);
  });
}

main().catch((error: unknown) => {
  const knownSafeMessages = new Set([
    'DATABASE_URL is required before bootstrapping an administrator.',
    'Run this command in a private interactive terminal so the password is not exposed in shell history or logs.',
    'Enter a valid name and email address.',
    'Password must contain between 14 and 256 characters.',
    'Passwords did not match. Nothing was created.',
    'Interrupted. No account was created.',
    'An active Super Admin already exists. Use the authenticated team controls to manage accounts.',
  ]);
  const message = error instanceof Error && knownSafeMessages.has(error.message)
    ? error.message
    : 'Super Admin bootstrap failed. Check DATABASE_URL, database availability and migration state; sensitive error details were not printed.';
  stdout.write(`${message}\n`);
  process.exitCode = 1;
});
