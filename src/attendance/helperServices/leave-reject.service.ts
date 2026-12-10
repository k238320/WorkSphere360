import { Injectable } from '@nestjs/common';
import { MongoClient, ObjectId } from 'mongodb';
import { PrismaService } from 'src/prisma/prisma.service';

function toOid(id: string): ObjectId | null {
  try { return new ObjectId(id); } catch { return null; }
}
async function withDb<T>(fn: (db: any) => Promise<T>): Promise<T> {
  const client = new MongoClient(process.env.DATABASE_URL);
  await client.connect();
  try {
    const url = new URL(process.env.DATABASE_URL);
    const dbName = url.pathname.replace(/^\//, '').split('?')[0] || 'dgresourcerevampdev';
    return await fn(client.db(dbName));
  } finally {
    await client.close();
  }
}

@Injectable()
export class LeaveRejectService {
  constructor(private readonly prisma: PrismaService) {}

  async rejectLeave(dto: any, user: any, start_date: string, end_date: string) {
    const response = await this.updateLeaveStatus(
      dto,
      user,
      start_date,
      end_date,
      'REJECTED',
    );
    await this.removeAttendanceRecord(dto, start_date, end_date);
    await this.updateYearlyLeaveRecordForReject(dto, response.count);
  }

  async updateLeaveStatus(
    dto: any,
    user: any,
    start_date: string,
    end_date: string,
    status: any,
  ) {
    let count;
    if (dto?.leaveTypeId == '6' || dto?.leaveTypeId == '5') {
      await withDb(async (db) => {
        count = await db.collection('emp_leaves').updateMany(
          { employement_code: dto?.employement_code, leaveTypeId: dto?.leaveTypeId, leave_status: 'PENDING' },
          { $set: { reason_rejection: dto.reason, leave_status: status, approvedBy: toOid(user.id) } },
        );
      });
    } else {
      await withDb(async (db) => {
        count = await db.collection('emp_leaves').updateMany(
          {
            employement_code: dto?.employement_code,
            start_date: { $gte: new Date(start_date) },
            end_date: { $lte: new Date(end_date) },
            leave_status: 'PENDING',
          },
          { $set: { reason_rejection: dto.reason, leave_status: status, approvedBy: toOid(user.id) } },
        );
      });
    }

    return { count: count?.modifiedCount ?? 0 };
  }

  async removeAttendanceRecord(dto: any, start_date: string, end_date: string) {
    let count;
    if (dto?.leaveTypeId == '5') {
      const leave = await this.prisma.emp_leaves.findFirst({
        where: {
          employement_code: dto?.employement_code,
          leaveTypeId: dto?.leaveTypeId,
          leave_status: 'PENDING',
        },
        orderBy: {
          end_date: 'asc',
        },
      });
      const LastLeave = await this.prisma.emp_leaves.findFirst({
        where: {
          employement_code: dto?.employement_code,
          leaveTypeId: dto?.leaveTypeId,
          leave_status: 'PENDING',
        },
        orderBy: {
          end_date: 'desc',
        },
      });
      await withDb(async (db) => {
        await db.collection('emp_attendance').deleteMany({
          emp_code: dto?.employement_code,
          created_at: { $gte: new Date(leave.start_date), $lte: new Date(LastLeave.end_date) },
        });
      });
    } else if (dto?.leaveTypeId == '6') {
      const leave = await this.prisma.emp_leaves.findFirst({
        where: {
          employement_code: dto?.employement_code,
          leaveTypeId: dto?.leaveTypeId,
          applicationTypeId: '1',
          leave_status: 'PENDING',
        },
        orderBy: { end_date: 'asc' },
      });
      const LastLeave = await this.prisma.emp_leaves.findFirst({
        where: {
          employement_code: dto?.employement_code,
          leaveTypeId: dto?.leaveTypeId,
          applicationTypeId: '1',
          leave_status: 'PENDING',
        },
        orderBy: { end_date: 'desc' },
      });
      if (leave) {
        await withDb(async (db) => {
          await db.collection('emp_attendance').deleteMany({
            emp_code: dto?.employement_code,
            created_at: { $gte: new Date(leave.start_date), $lte: new Date(LastLeave.end_date) },
          });
        });
      }
      const wfh = await this.prisma.emp_leaves.findFirst({
        where: {
          employement_code: dto?.employement_code,
          leaveTypeId: dto?.leaveTypeId,
          applicationTypeId: '2',
          leave_status: 'PENDING',
        },
        orderBy: { end_date: 'asc' },
      });
      const LastWfh = await this.prisma.emp_leaves.findFirst({
        where: {
          employement_code: dto?.employement_code,
          leaveTypeId: dto?.leaveTypeId,
          applicationTypeId: '2',
          leave_status: 'PENDING',
        },
        orderBy: { end_date: 'desc' },
      });
      if (wfh) {
        await withDb(async (db) => {
          await db.collection('emp_attendance').deleteMany({
            emp_code: dto?.employement_code,
            created_at: { $gte: new Date(wfh.start_date), $lte: new Date(LastWfh.end_date) },
          });
        });
      }
    } else {
      await withDb(async (db) => {
        await db.collection('emp_attendance').deleteMany({
          emp_code: dto?.employement_code,
          created_at: { $gte: new Date(start_date), $lte: new Date(end_date) },
          is_leave: true,
        });
      });
    }
  }

  async updateYearlyLeaveRecordForReject(dto: any, responseCount: number) {
    const currentYear = new Date().getFullYear();
    const existingYearlyLeaveRecord =
      await this.prisma.yearlyLeaveRecord.findFirst({
        where: { user_id: dto?.employee.id, year: currentYear },
        include: { monthly_records: true },
      });

    if (dto.leaveTypeId == '5') {
      await withDb(async (db) => {
        await db.collection('YearlyLeaveRecord').updateOne(
          { _id: toOid(existingYearlyLeaveRecord.id) },
          { $set: { maternity_leaves: 0, maternity_wfh_availed: 0, updatedAt: new Date() } },
        );
      });
    } else if (dto.leaveTypeId == '6') {
      await withDb(async (db) => {
        await db.collection('YearlyLeaveRecord').updateOne(
          { _id: toOid(existingYearlyLeaveRecord.id) },
          { $set: { paternity_leaves: 0, updatedAt: new Date() } },
        );
      });
    } else {
      let {
        availed_leaves = 0,
        remaining_leaves = 0,
        availed_wfh = 0,
      } = existingYearlyLeaveRecord || {};

      if (dto?.applicationTypeId == 2) {
        availed_wfh -= dto?.is_halfday ? 0.5 : 1;
      } else {
        availed_leaves -= dto?.is_halfday ? responseCount * 0.5 : responseCount;
      }

      if (existingYearlyLeaveRecord) {
        const totalDeductions =
          existingYearlyLeaveRecord.monthly_records.reduce(
            (acc, entry) => acc + (entry.deduction_leaves || 0),
            0,
          );
        const updatedRemainingLeaves =
          existingYearlyLeaveRecord.total_leaves -
          totalDeductions -
          availed_leaves;

        await withDb(async (db) => {
          await db.collection('YearlyLeaveRecord').updateOne(
            { _id: toOid(existingYearlyLeaveRecord.id) },
            { $set: { availed_leaves, availed_wfh, remaining_leaves: updatedRemainingLeaves, updatedAt: new Date() } },
          );
        });
      }
    }
  }
}
