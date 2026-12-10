import { HttpStatus, Injectable } from '@nestjs/common';
import { AssetDto } from './interface/create-asset.interface';
import { PrismaService } from 'src/prisma/prisma.service';
import { handleSuccessResponse, handlePrismaError } from 'src/utils';
import { parseData } from 'src/utils/parseFilters';
import { AssignAssetDto } from './interface/assign-asset.interface';
import { AssetCompliantDto } from './interface/asset-complaint.interface';
import { CreateNotificationDto } from 'src/notification/dto/create-notificatio.dto';
import { sendNotification } from 'src/utils/helper';
import { MongoClient, ObjectId } from 'mongodb';

@Injectable()
export class AssetService {
  constructor(private prisma: PrismaService) {}

  private toOid(value: any): ObjectId | null {
    return typeof value === 'string' && /^[0-9a-fA-F]{24}$/.test(value)
      ? new ObjectId(value)
      : null;
  }

  private async withDatabase<T>(fn: (db: any) => Promise<T>): Promise<T> {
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

  async create(dto: AssetDto) {
    try {
      const assetcount = await this.prisma.asset.findFirst({
        where: { asset_category_id: dto.asset_category_id },
        orderBy: { asset_number: 'desc' },
      });

      const asset_number = assetcount ? assetcount.asset_number + 1 : 1;
      const newId = new ObjectId();

      await this.withDatabase(async (db) => {
        await db.collection('asset').insertOne({
          _id: newId,
          asset_number,
          location: dto.location,
          asset_category_id: this.toOid(dto.asset_category_id),
          vendor_id: this.toOid(dto.vendor_id),
          cost: dto.cost,
          approved_by: dto.approved_by,
          purchased_date: dto.purchased_date ? new Date(dto.purchased_date) : null,
          warranty_expiration: dto.warranty_expiration ? new Date(dto.warranty_expiration) : null,
          expiration_date: dto.expiration_date ? new Date(dto.expiration_date) : null,
          invoice: dto.invoice ?? null,
          invoice2: dto.invoice2 ?? null,
          brand: dto.brand,
          model_number: dto.model_number,
          specification: dto.specification ?? [],
          assigned: false,
          assigned_confirmed: false,
          created_at: new Date(),
          updated_at: new Date(),
          status: true,
        });
      });

      const asset = await this.prisma.asset.findFirst({ where: { id: newId.toHexString() } });
      return handleSuccessResponse('Asset Created Successfull', HttpStatus.CREATED, asset);
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async findAll() {
    try {
      const asset = await this.prisma.asset.findMany({
        select: {
          id: true,
          asset_number: true,
          location: true,
          asset_category_id: true,
          vendor_id: true,
          cost: true,
          brand: true,
          model_number: true,
          approved_by: true,
          purchased_date: true,
          warranty_expiration: true,
          expiration_date: true,
          invoice: true,
          invoice2: true,
          specification: true,
          asset_category: true,
          vendor: true,
          created_at: true,
          updated_at: true,
        },
      });
      return handleSuccessResponse('Fetch successfully', HttpStatus.OK, asset);
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async findOne(id: string) {
    try {
      const asset = await this.prisma.asset.findFirst({
        where: { id: id },
        select: {
          id: true,
          asset_number: true,
          location: true,
          asset_category_id: true,
          vendor_id: true,
          cost: true,
          brand: true,
          model_number: true,
          approved_by: true,
          purchased_date: true,
          warranty_expiration: true,
          expiration_date: true,
          invoice: true,
          invoice2: true,
          specification: true,
          asset_category: true,
          vendor: true,
          created_at: true,
          updated_at: true,
        },
      });

      //   const apiData = {...asset, asset.asset_number}
      // let asset_number = '';

      const asset_number = `${asset?.location}-DG-${asset?.asset_category?.code}-${asset?.asset_number}`;
      const apiData = { ...asset, asset_id: asset_number };

      return handleSuccessResponse(
        'Fetch successfully',
        HttpStatus.OK,
        apiData,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async update(id: string, dto: AssetDto) {
    try {
      await this.withDatabase(async (db) => {
        await db.collection('asset').updateOne(
          { _id: this.toOid(id) },
          {
            $set: {
              location: dto.location,
              asset_category_id: this.toOid(dto.asset_category_id),
              vendor_id: this.toOid(dto.vendor_id),
              cost: dto.cost,
              approved_by: dto.approved_by,
              purchased_date: dto.purchased_date ? new Date(dto.purchased_date) : null,
              warranty_expiration: dto.warranty_expiration ? new Date(dto.warranty_expiration) : null,
              expiration_date: dto.expiration_date ? new Date(dto.expiration_date) : null,
              invoice: dto.invoice ?? null,
              invoice2: dto.invoice2 ?? null,
              brand: dto.brand,
              model_number: dto.model_number,
              specification: dto.specification ?? [],
              updated_at: new Date(),
            },
          },
        );
      });
      const asset = await this.prisma.asset.findFirst({ where: { id } });
      return handleSuccessResponse('Asset Updated Successfully', HttpStatus.OK, asset);
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async remove(id: string) {
    try {
      await this.withDatabase(async (db) => {
        await db.collection('asset').deleteOne({ _id: this.toOid(id) });
      });
      return handleSuccessResponse('Success', HttpStatus.OK, 'Asset Deleted Succssfully');
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async getForListing(query: any) {
    try {
      let where = { ...query };
      delete where.from_date;
      delete where.to_date;

      if (query.from_date && query.to_date) {
        const fromDate = new Date(query.from_date);
        const toDate = new Date(query.to_date);

        if (!isNaN(fromDate.getTime()) && !isNaN(toDate.getTime())) {
          where.AND = [
            where.AND || {},
            {
              purchased_date: {
                gte: fromDate,
                lte: toDate,
              },
            },
          ];
        } else {
          throw new Error('Invalid date format');
        }
      } else if (query.from_date && !query.to_date) {
        // If only from_date is provided, filter assets after from_date
        const fromDate = new Date(query.from_date);

        if (!isNaN(fromDate.getTime())) {
          where.AND = [
            where.AND || {},
            {
              purchased_date: {
                gte: fromDate,
              },
            },
          ];
        } else {
          throw new Error('Invalid from_date format');
        }
      } else if (query.to_date && !query.from_date) {
        // If only to_date is provided, filter assets before to_date
        const toDate = new Date(query.to_date);

        if (!isNaN(toDate.getTime())) {
          where.AND = [
            where.AND || {},
            {
              purchased_date: {
                lte: toDate,
              },
            },
          ];
        } else {
          throw new Error('Invalid to_date format');
        }
      }

      if (query.brand) {
        where.brand = {
          contains: query.brand.trim(),
          mode: 'insensitive',
        };
      }

      const asset: any = await this.prisma.asset.findMany({
        where,
        select: {
          id: true,
          asset_number: true,
          location: true,
          asset_category_id: true,
          vendor_id: true,
          cost: true,
          approved_by: true,
          purchased_date: true,
          warranty_expiration: true,
          expiration_date: true,
          brand: true,
          model_number: true,
          invoice: true,
          invoice2: true,
          specification: true,
          asset_category: true,
          vendor: true,
          assigned: true,
          assigned_confirmed: true,
          created_at: true,
          updated_at: true,
          assigned_asset: {
            select: {
              user: {
                select: {
                  name: true,
                  id: true,
                },
              },
            },
          },
        },
      });

      // const count = await this.prisma.asset.count();

      asset.forEach((x: any) => {
        x.asset_id = `${x?.location}-DG-${x?.asset_category?.code}-${x?.asset_number}`;
      });
      const res = {
        rows: asset,
        count: asset.length,
      };

      return handleSuccessResponse('', HttpStatus.OK, res);
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async assignAsset(dto: AssignAssetDto, request: any) {
    try {
      await this.withDatabase(async (db) => {
        if (dto.asset_id?.length) {
          await db.collection('assigned_asset').insertMany(
            dto.asset_id.map((x: any) => ({
              _id: new ObjectId(),
              user_id: this.toOid(dto.user_id),
              asset_id: this.toOid(x),
              created_at: new Date(),
              updated_at: new Date(),
              status: true,
            })),
          );
          const assetOids = dto.asset_id.map((x) => this.toOid(x)).filter(Boolean);
          await db.collection('asset').updateMany(
            { _id: { $in: assetOids } },
            { $set: { assigned: true, updated_at: new Date() } },
          );
        }
      });
      const asset = { count: dto.asset_id?.length ?? 0 };

      const notification: CreateNotificationDto = {
        title: 'Asset Assigned',
        message: `You have been assigned Assets by the company. Kindly confirm.`,
        reciever_ids: [dto.user_id],
        created_by: request?.user?.id,
        // created_by: '6583ebe97e129465b199a8d6',
        link: `/hr/${dto.user_id}?tab=3`,
      };
      try {
        const sendNotification1 = await sendNotification(notification);
      } catch (error) {
        return error?.message;
      }
      return handleSuccessResponse(
        'Asset Assigned Successfull',
        HttpStatus.CREATED,
        asset,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async getassignAssetById(user_id: string) {
    try {
      const asset: any = await this.prisma.assigned_asset.findMany({
        where: {
          user_id: user_id,
        },
        select: {
          asset_id: true,
          user_id: true,
          user: {
            select: {
              id: true,
              name: true,
              resource_id: true,
              designation: true,
              resource: {
                select: {
                  department: true,
                },
              },
            },
          },
          asset: {
            include: {
              asset_category: true,
            },
          },
        },
      });
      asset.forEach((x: any) => {
        x.custom_asset_id = `${x?.asset?.location}-DG-${x?.asset?.asset_category?.code}-${x?.asset?.asset_number}`;
        x.asset.asset_category.custom_asset_id = `${x?.asset?.location}-DG-${x?.asset?.asset_category?.code}-${x?.asset?.asset_number}`;
      });
      return handleSuccessResponse(
        'Fetch Successfull',
        HttpStatus.CREATED,
        asset,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }
  async unassignedAssets(id: string) {
    try {
      const assets = await this.prisma.asset.findMany({
        where: {
          assigned: false,
          asset_category_id: id,
        },
        include: {
          asset_category: true,
        },
      });
      assets.forEach((x: any) => {
        x.custom_asset_id = `${x?.location}-DG-${x?.asset_category?.code}-${x?.asset_number}`;
      });

      return handleSuccessResponse(
        'Fetched Successfully',
        HttpStatus.CREATED,
        assets,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }
  async removeAssignAsset(dto: any) {
    try {
      await this.withDatabase(async (db) => {
        await db.collection('asset').updateOne(
          { _id: this.toOid(dto.id) },
          { $set: { assigned: false, assigned_confirmed: false, updated_at: new Date() } },
        );
        await db.collection('assigned_asset').deleteOne({ asset_id: this.toOid(dto.id) });
      });
      const asset = await this.prisma.asset.findFirst({ where: { id: dto.id } });
      return handleSuccessResponse('Unassigned Successfully', HttpStatus.CREATED, asset);
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async confirmAsset(dto: any) {
    try {
      const assetOids = dto.asset_id.map((x) => this.toOid(x)).filter(Boolean);
      await this.withDatabase(async (db) => {
        await db.collection('asset').updateMany(
          { _id: { $in: assetOids } },
          { $set: { assigned_confirmed: true, updated_at: new Date() } },
        );
      });
      return handleSuccessResponse('Asset Confirmation Successfull', HttpStatus.CREATED, { count: assetOids.length });
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async createAssetComplaint(dto: AssetCompliantDto, request: any) {
    try {
      let reciever_ids: string[] = [];
      const newId = new ObjectId();
      await this.withDatabase(async (db) => {
        await db.collection('asset_complaint').insertOne({
          _id: newId,
          ...(dto as any),
          asset_id: this.toOid((dto as any).asset_id),
          user_id: this.toOid((dto as any).user_id),
          admin_resolved: false,
          employee_resolved: false,
          resolved_date: null,
          created_at: new Date(),
          updated_at: new Date(),
          status: true,
        });
      });
      const assetComplaint = await this.prisma.asset_complaint.findFirst({ where: { id: newId.toHexString() } });

      try {
        const role = await this.prisma.roles.findFirst({
          where: {
            name: 'IT',
          },
        });
        if (role && role != undefined) {
          const notificationUserIDs = await this.prisma.user.findMany({
            where: {
              role_id: role.id,
            },
          });

          if (notificationUserIDs && notificationUserIDs.length > 0) {
            notificationUserIDs.forEach((x) => {
              reciever_ids.push(x.id);
            });
          }
        }
      } catch (error) {
        handlePrismaError(error);
      }

      const notification: CreateNotificationDto = {
        title: 'Complaint',
        message: `${request?.user?.name} has filed a Complaint. Please look into it.`,
        reciever_ids: reciever_ids,
        created_by: request?.user?.id,
        // created_by: '6583ebe97e129465b199a8d6',
        link: `/asset/list-of-complain`,
      };
      try {
        const sendNotification1 = await sendNotification(notification);
      } catch (error) {
        return error?.message;
      }
      return handleSuccessResponse(
        'Asset Complaint Recieved',
        HttpStatus.CREATED,
        assetComplaint,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async getAssetComplaintById(id: string) {
    try {
      const assetComplaints = await this.prisma.asset_complaint.findMany({
        where: {
          user_id: id,
        },
        include: {
          asset: {
            include: {
              asset_category: true,
            },
          },
        },
      });
      assetComplaints.forEach((x: any) => {
        x.custom_asset_id = `${x?.asset.location}-DG-${x?.asset.asset_category?.code}-${x?.asset.asset_number}`;
      });

      return handleSuccessResponse(
        'Fetched Successfully',
        HttpStatus.CREATED,
        assetComplaints,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async getAssetComplaint(query: any) {
    try {
      // const pageNumber = parseInt(query?.pageNumber);
      // const pageSize = parseInt(query?.pageSize);

      const regex =
        /^\s*(id|created_at|updated_at|description|user|asset_category)\s+(asc|desc)\s*$/i;
      const match = query?.$orderby?.match(regex);

      let column: any;
      let value;

      if (match) {
        column = match[1]; // "created_at"
        value = match[2]; // "desc"
      } else {
        column = 'id';
        value = 'desc';
      }

      let where = {};
      const obj = [];
      const filter = parseData(query?.$filter, obj);

      if (filter && typeof filter !== 'undefined' && filter.length > 0) {
        filter.forEach((filter) => {
          if (filter) {
            if (filter.columnName == 'name') {
              where = {
                ...where,
                user: {
                  [filter.columnName]: {
                    [filter.filter]: filter?.value?.contains,
                  },
                },
              };
            }
            if (filter.columnName == 'asset_category') {
              where = {
                ...where,
                asset: {
                  asset_category: {
                    ['name']: {
                      [filter.filter]: filter?.value?.contains,
                    },
                  },
                },
              };
            }
            if (filter.columnName == 'description') {
              where = {
                ...where,
                [filter.columnName]: {
                  [filter.filter]: filter?.value?.contains,
                },
              };
            }
          }
        });
      }
      const assetComplaints = await this.prisma.asset_complaint.findMany({
        include: {
          asset: {
            include: {
              asset_category: true,
            },
          },
          user: true,
        },

        take: +query?.$top,
        skip: +query?.$skip,
        orderBy: {
          [column]: value,
        },
        where,
      });

      assetComplaints.forEach((x: any) => {
        x.custom_asset_id = `${x?.asset?.location}-DG-${x?.asset?.asset_category?.code}-${x?.asset?.asset_number}`;
        // x.asset.asset_category.custom_asset_id = `${x?.asset?.location}-DG-${x?.asset?.asset_category?.code}-${x?.asset?.asset_number}`;
      });

      const count = await this.prisma.asset_complaint.count();

      const res = {
        rows: assetComplaints,
        count: count,
      };
      return handleSuccessResponse(
        'Fetched Successfully',
        HttpStatus.CREATED,
        res,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async adminComplaintResolve(id: string, body: any, request: any) {
    try {
      await this.withDatabase(async (db) => {
        await db.collection('asset_complaint').updateOne(
          { _id: this.toOid(id) },
          { $set: { admin_resolved: body.admin_resolved, updated_at: new Date() } },
        );
      });
      const resolveComplaint = await this.prisma.asset_complaint.findFirst({ where: { id } });

      const notification: CreateNotificationDto = {
        title: 'Complaint Resolved',
        message: `Your Complaint has been marked resolved by the IT Manager. Kindly confirm it ASAP.`,
        reciever_ids: [resolveComplaint.user_id],
        created_by: request?.user?.id,
        // created_by: '6583ebe97e129465b199a8d6',
        link: `/hr/${resolveComplaint.user_id}?tab=3`,
      };
      try {
        const sendNotification1 = await sendNotification(notification);
      } catch (error) {
        return error?.message;
      }
      return handleSuccessResponse(
        'Resolved Successfully',
        HttpStatus.CREATED,
        resolveComplaint,
      );
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async employeeComplaintResolve(id: string, body: any) {
    try {
      const date = new Date();
      await this.withDatabase(async (db) => {
        await db.collection('asset_complaint').updateOne(
          { _id: this.toOid(id) },
          { $set: { employee_resolved: body.employee_resolved, resolved_date: date, updated_at: new Date() } },
        );
      });
      const resolveComplaint = await this.prisma.asset_complaint.findFirst({ where: { id } });
      return handleSuccessResponse('Resolved Successfully', HttpStatus.CREATED, resolveComplaint);
    } catch (error) {
      handlePrismaError(error);
    }
  }

  // @Cron('0 0 * * *')
  // async emailAssetsExpiringToday() {
  //   const today = new Date();
  //   const startOfDay = new Date(today);
  //   startOfDay.setHours(0, 0, 0, 0);
  //
  //   const endOfDay = new Date(today);
  //   endOfDay.setHours(23, 59, 59, 999);
  //
  //   const expiringAssets = await this.prisma.asset.findMany({
  //     where: {
  //       expiration_date: {
  //         gte: startOfDay,
  //         lte: endOfDay,
  //       },
  //     },
  //     select: {
  //       asset_number: true,
  //       location: true,
  //       brand: true,
  //       model_number: true,
  //       expiration_date: true,
  //       asset_category: {
  //         select: { name: true },
  //       },
  //     },
  //     orderBy: { expiration_date: 'asc' },
  //   });
  //
  //   if (!expiringAssets.length) return;
  //
  //   const rows = expiringAssets
  //     .map(
  //       (asset) => `
  //         <tr>
  //           <td>${asset.asset_number}</td>
  //           <td>${asset.asset_category?.name ?? 'N/A'}</td>
  //           <td>${asset.brand} ${asset.model_number}</td>
  //           <td>${asset.location}</td>
  //           <td>${asset.expiration_date?.toISOString()}</td>
  //         </tr>`,
  //     )
  //     .join('');
  //
  //   await sendEmail(
  //     'superadmin1@yopmail.com',
  //     'Assets Expiring Today',
  //     `<p>The following assets expire today:</p>
  //       <table border="1" cellpadding="6" cellspacing="0">
  //         <thead>
  //           <tr>
  //             <th>Asset Number</th>
  //             <th>Category</th>
  //             <th>Asset</th>
  //             <th>Location</th>
  //             <th>Expiration Date</th>
  //           </tr>
  //         </thead>
  //         <tbody>${rows}</tbody>
  //       </table>`,
  //   );
  // }
}
