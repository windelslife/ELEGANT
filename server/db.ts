import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { getDatabaseUrl } from './env.js';

let prisma: PrismaClient | null = null;

export function getPrisma() {
  const connectionString = getDatabaseUrl();
  if (!connectionString) return null;
  if (!prisma) {
    const adapter = new PrismaPg({ connectionString, connectionTimeoutMillis: 5000 });
    prisma = new PrismaClient({
      adapter,
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return prisma;
}

export async function disconnectPrisma() {
  if (!prisma) return;
  await prisma.$disconnect();
  prisma = null;
}
