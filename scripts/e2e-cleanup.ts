import 'dotenv/config';
import { getPrisma } from '../server/db.js';

async function main() {
  const db = getPrisma()!;
  await db.emailDeliveryLog.deleteMany({});
  await db.emailInternalNote.deleteMany({});
  await db.emailAttachment.deleteMany({});
  await db.emailMessage.deleteMany({});
  await db.emailThread.deleteMany({});
  await db.emailAccount.deleteMany({});
  await db.contactInquiry.deleteMany({ where: { email: 'ada@example.org' } });
  const e2eUsers = await db.adminUser.findMany({ where: { email: { contains: 'e2e-' } }, select: { id: true } });
  const ids = e2eUsers.map((user) => user.id);
  if (ids.length) {
    await db.adminSession.deleteMany({ where: { adminUserId: { in: ids } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await db.adminUser.deleteMany({ where: { id: { in: ids } } });
  }
  console.log('cleanup done');
  await db.$disconnect();
}
main();
