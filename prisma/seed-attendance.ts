// Attendance Seed Script
// Seeds December 2025 attendance for first 5 active employees
// Idempotent: skips existing records (safe to re-run)

/**
 * Attendance seed script â€” December 2025
 * Run: npx ts-node --project tsconfig.json prisma/seed-attendance.ts
 *
 * What it does:
 *   1. Reads the first 5 active users from the DB (non-destructive read)
 *   2. Inserts emp_attendance records for Dec 1â€“8 2025 (working days only)
 *   3. Each user gets a punch-in (~9am) and punch-out (~6pm) per day
 *   4. Skips weekends automatically
 *   5. Never modifies existing data
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Working days in Dec 2025 so far (Monâ€“Fri, skip weekends)
function getWorkingDays(year: number, month: number, upToDay: number): Date[] {
  const days: Date[] = [];
  for (let d = 1; d <= upToDay; d++) {
    const date = new Date(year, month - 1, d);
    const dow = date.getDay();
    if (dow !== 0 && dow !== 6) days.push(date); // skip Sun=0, Sat=6
  }
  return days;
}

function withTime(date: Date, hour: number, minute: number): Date {
  const d = new Date(date);
  d.setHours(hour, minute, 0, 0);
  return d;
}

// Small jitter so times look realistic
function jitter(minutes: number): number {
  return Math.floor(Math.random() * minutes);
}

async function main() {
  const users = await prisma.user.findMany({
    where: { status: true, employement_code: { not: null } },
    select: { id: true, name: true, employement_code: true },
    take: 5,
  });

  if (!users.length) {
    console.log('No active users with an employment code found. Exiting.');
    return;
  }

  console.log(`Seeding attendance for ${users.length} users:`);
  users.forEach((u) => console.log(`  â€¢ ${u.name} (${u.employement_code})`));

  const workingDays = getWorkingDays(2025, 12, 8); // Dec 1â€“8 2025
  console.log(`\nWorking days covered: ${workingDays.map((d) => d.toDateString()).join(', ')}\n`);

  let inserted = 0;

  for (const user of users) {
    for (const day of workingDays) {
      // Punch IN  (~9:00 Â± 15 min)
      const punchIn = withTime(day, 9, jitter(15));
      // Punch OUT (~18:00 Â± 20 min)
      const punchOut = withTime(day, 18, jitter(20));

      const inHours =
        ((punchOut.getTime() - punchIn.getTime()) / 1000 / 60 / 60).toFixed(2);

      // Check if record already exists for this user+day to avoid duplicates
      const existing = await prisma.emp_attendance.findFirst({
        where: {
          emp_code: user.employement_code,
          punch_time: {
            gte: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0),
            lt:  new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59),
          },
        },
      });

      if (existing) {
        console.log(`  Skipping ${user.name} on ${day.toDateString()} â€” record exists`);
        continue;
      }

      // Insert punch IN
      await prisma.emp_attendance.create({
        data: {
          name:             user.name,
          emp_code:         user.employement_code,
          location_type_id: 1,       // 1 = Office
          punch_time:       punchIn,
          punch_state:      0,       // 0 = check-in
          hours:            null,
          is_approved:      'PENDING',
          is_late:          punchIn.getHours() >= 9 && punchIn.getMinutes() > 10,
          is_halfday:       false,
          is_fullday:       false,
          is_leave:         false,
        },
      });

      // Insert punch OUT
      await prisma.emp_attendance.create({
        data: {
          name:             user.name,
          emp_code:         user.employement_code,
          location_type_id: 1,
          punch_time:       punchOut,
          punch_state:      1,       // 1 = check-out
          hours:            inHours,
          is_approved:      'APPROVED',
          is_late:          false,
          is_halfday:       false,
          is_fullday:       true,
          is_leave:         false,
        },
      });

      inserted += 2;
      console.log(
        `  âœ“ ${user.name} | ${day.toDateString()} | in: ${punchIn.toLocaleTimeString()} â†’ out: ${punchOut.toLocaleTimeString()} (${inHours}h)`,
      );
    }
  }

  console.log(`\nDone. Inserted ${inserted} attendance records.`);
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

