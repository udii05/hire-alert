/**
 * Wipes every user account (and all data tied to users) then creates the two
 * admin accounts with freshly generated passwords.
 *
 * Usage (from the frontend/ directory):
 *   node --env-file=.env scripts/seed-admins.mjs --yes
 *   node --env-file=.env.production.local scripts/seed-admins.mjs --yes
 *
 * Job opportunities, agent logs, and cache entries are NOT touched.
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const ADMINS = [
  { name: "Udita Chakraborty", email: "udita.chakraborty05@gmail.com" },
  { name: "Asmita Chakraborty", email: "asmita.chakrab@gmail.com" },
];

function generatePassword() {
  // 16 random base64url chars + guaranteed uppercase, digit, and special char.
  return `${crypto.randomBytes(12).toString("base64url")}A7!`;
}

function describeTarget(url) {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || "5432"}${u.pathname}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

const prisma = new PrismaClient();

async function main() {
  if (!process.argv.includes("--yes")) {
    console.error("Refusing to run without --yes. This deletes ALL user accounts.");
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Pass --env-file=<file> with DATABASE_URL.");
    process.exit(1);
  }

  console.log(`Target database: ${describeTarget(process.env.DATABASE_URL)}`);

  const before = await prisma.user.count();
  console.log(`Users before wipe: ${before}`);

  // Explicit dependency order so this works even if FK cascade rules differ.
  await prisma.$transaction([
    prisma.project.deleteMany(),
    prisma.profile.deleteMany(),
    prisma.application.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.account.deleteMany(),
    prisma.session.deleteMany(),
    prisma.user.deleteMany(),
  ]);
  console.log(`Users after wipe:  ${await prisma.user.count()}`);

  const created = [];
  for (const admin of ADMINS) {
    const password = generatePassword();
    const hashed = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: {
        name: admin.name,
        email: admin.email,
        password: hashed,
        authProvider: "CREDENTIALS",
        profile: { create: {} },
      },
    });
    created.push({ name: admin.name, email: admin.email, password, id: user.id });
  }

  console.log("\n=== Admin accounts created ===");
  for (const a of created) {
    console.log(`\n${a.name}`);
    console.log(`  Email:    ${a.email}`);
    console.log(`  Password: ${a.password}`);
    console.log(`  User ID:  ${a.id}`);
  }

  console.log(
    `\nRequired ADMIN_EMAILS value: ${ADMINS.map((a) => a.email).join(",")}`
  );
  console.log("Store these passwords now — they are not saved anywhere else.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
