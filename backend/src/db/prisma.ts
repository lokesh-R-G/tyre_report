import { PrismaClient, Prisma } from '@prisma/client';

const rawPrisma = new PrismaClient();

// A readonly extension that intercepts all write operations and throws an error
export const prisma = rawPrisma.$extends({
  query: {
    $allModels: {
      create({ model, operation, args, query }) {
        throw new Error(`[Read-Only Guard] Cannot execute ${operation} on ${model}`);
      },
      createMany({ model, operation, args, query }) {
        throw new Error(`[Read-Only Guard] Cannot execute ${operation} on ${model}`);
      },
      update({ model, operation, args, query }) {
        throw new Error(`[Read-Only Guard] Cannot execute ${operation} on ${model}`);
      },
      updateMany({ model, operation, args, query }) {
        throw new Error(`[Read-Only Guard] Cannot execute ${operation} on ${model}`);
      },
      delete({ model, operation, args, query }) {
        throw new Error(`[Read-Only Guard] Cannot execute ${operation} on ${model}`);
      },
      deleteMany({ model, operation, args, query }) {
        throw new Error(`[Read-Only Guard] Cannot execute ${operation} on ${model}`);
      },
      upsert({ model, operation, args, query }) {
        throw new Error(`[Read-Only Guard] Cannot execute ${operation} on ${model}`);
      },
    },
  },
  client: {
    $executeRaw(query: TemplateStringsArray | Prisma.Sql, ...values: any[]) {
      throw new Error(`[Read-Only Guard] Cannot execute $executeRaw`);
    },
    $executeRawUnsafe(query: string, ...values: any[]) {
      throw new Error(`[Read-Only Guard] Cannot execute $executeRawUnsafe`);
    },
  },
});
