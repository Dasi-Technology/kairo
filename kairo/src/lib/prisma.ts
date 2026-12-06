import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const existing = globalForPrisma.prisma;
const hasLatestModels = Boolean(
  existing &&
    "companySettings" in existing &&
    "bankAccount" in existing &&
    "reconciliationPeriod" in existing
);

export const prisma =
  (hasLatestModels ? existing : undefined) ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
