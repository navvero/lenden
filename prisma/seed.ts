import "dotenv/config";
import { hash } from "@node-rs/argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../app/generated/prisma/client";
import { bdPhone, password as passwordRule } from "../app/lib/validation";

/**
 * Production seed: the first admin only. Safe to run again: an existing account with the same
 * phone is left alone.
 */
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function seedAdmin() {
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!process.env.SEED_ADMIN_PHONE || !password) throw new Error("SEED_ADMIN_PHONE and SEED_ADMIN_PASSWORD are required");
  if (!passwordRule.safeParse(password).success) throw new Error("SEED_ADMIN_PASSWORD must be 8 to 128 characters");
  // Stored the way sign-in looks it up: +8801XXXXXXXXX (accepts +880, 880 or 0 prefixes).
  const parsed = bdPhone.safeParse(process.env.SEED_ADMIN_PHONE);
  if (!parsed.success) throw new Error("SEED_ADMIN_PHONE must be a Bangladeshi mobile number");
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || null;
  await db.user.upsert({
    where: { phone: parsed.data },
    update: {},
    create: { name: process.env.SEED_ADMIN_NAME?.trim() || "Admin", phone: parsed.data, email, role: "ADMIN", passwordHash: await hash(password) },
  });
}

seedAdmin()
  .then(() => console.log("Seed done."))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
