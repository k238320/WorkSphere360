import { HttpStatus, Injectable } from '@nestjs/common';
import { MongoClient, ObjectId } from 'mongodb';
// import { MilestonePhaseDto } from './dto/create-milestone-phase.dto';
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
import { handleSuccessResponse, handlePrismaError } from 'src/utils';
import { parseData } from 'src/utils/parseFilters';
import { CreateNotificationDto } from './dto/create-notificatio.dto';

@Injectable()
export class NotificationService {
  constructor(private prisma: PrismaService) {}

  //   async create(title: string, message: string, receiverIds: string[]) {
  async create(dto: CreateNotificationDto, request: any) {
    try {
      await withDb(async (db) => {
        await db.collection('notification').insertMany(
          dto.reciever_ids.map((receiver_id) => ({
            _id: new ObjectId(),
            title: dto.title,
            message: dto.message,
            receiver_ids: receiver_id,
            created_by: toOid(request.user.id),
            read: false,
            created_at: new Date(),
          })),
        );
      });

      return handleSuccessResponse(
        'Notification created successfully',
        HttpStatus.CREATED,
        null,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async updateRead(notification_id: string) {
    try {
      await withDb(async (db) => {
        await db.collection('notification').updateOne(
          { _id: toOid(notification_id) },
          { $set: { read: true } },
        );
      });
      const newNotification = await this.prisma.notification.findFirst({
        where: { id: notification_id },
      });

      return handleSuccessResponse(
        'Mark as read successfully',
        HttpStatus.OK,
        newNotification,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async findAll(request: any) {
    try {
      const notifications = await this.prisma.notification.findMany({
        where: {
          receiver_ids: request?.user?.id,

          NOT: {
            created_by: request?.user?.id,
          },
        },
        orderBy: {
          created_at: 'desc',
        },
      });

      return handleSuccessResponse(
        'Fetch successfully',
        HttpStatus.OK,
        notifications,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }
}
