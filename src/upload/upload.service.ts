import { Injectable, Query } from '@nestjs/common';
import * as AWS from 'aws-sdk';
import * as fs from 'fs';
import stream = require('stream');
import * as util from 'util';
import { CreateUploadDto } from './dto/create-upload.dto';
import { PrismaService } from 'src/prisma/prisma.service';
import moment = require('moment');
import {
  getLocalStorageDirectory,
  getLocalStorageKey,
  isLocalFileStorageEnabled,
  resolveLocalStorageKey,
} from './local-file-storage';

@Injectable()
export class UploadService {
  public s3: AWS.S3;
  private readonly isLocalFileStorageEnabled: boolean;
  private readonly isLocalStackEnabled: boolean;
  private readonly projectBucket: string;
  private readonly wfhBucket: string;
  private readonly localBucketSetup = new Map<string, Promise<void>>();

  constructor(private prisma: PrismaService) {
    this.isLocalFileStorageEnabled = isLocalFileStorageEnabled();
    this.isLocalStackEnabled = process.env.LOCALSTACK_ENABLED === 'true';
    this.projectBucket = this.isLocalStackEnabled
      ? process.env.LOCALSTACK_S3_BUCKET || 'dg-resource-project-files'
      : process.env.AWS_S3_BUCKET_NAME;
    this.wfhBucket = this.isLocalStackEnabled
      ? process.env.LOCALSTACK_WFH_S3_BUCKET || 'dg-resource-wfh-files'
      : process.env.AWS_WFH_S3_BUCKET_NAME;

    const localStackConfig = this.isLocalStackEnabled
      ? {
          endpoint:
            process.env.LOCALSTACK_ENDPOINT || 'http://127.0.0.1:4566',
          s3ForcePathStyle: true,
          signatureVersion: 'v4' as const,
        }
      : {};

    this.s3 = new AWS.S3({
      accessKeyId: this.isLocalStackEnabled
        ? process.env.LOCALSTACK_ACCESS_KEY_ID || 'test'
        : process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: this.isLocalStackEnabled
        ? process.env.LOCALSTACK_SECRET_ACCESS_KEY || 'test'
        : process.env.AWS_SECRET_ACCESS_KEY,
      region: this.isLocalStackEnabled
        ? process.env.LOCALSTACK_REGION || 'us-east-1'
        : process.env.AWS_REGION,
      ...localStackConfig,
    });
  }

  private async ensureBucket(bucketName: string) {
    if (!this.isLocalStackEnabled) return;

    let setup = this.localBucketSetup.get(bucketName);
    if (!setup) {
      setup = (async () => {
        try {
          await this.s3.headBucket({ Bucket: bucketName }).promise();
        } catch (error) {
          const awsError = error as { statusCode?: number; code?: string };
          if (
            awsError.statusCode !== 404 &&
            awsError.code !== 'NotFound' &&
            awsError.code !== 'NoSuchBucket'
          ) {
            throw error;
          }
          await this.s3.createBucket({ Bucket: bucketName }).promise();
        }
      })();
      this.localBucketSetup.set(bucketName, setup);
    }

    try {
      await setup;
    } catch (error) {
      this.localBucketSetup.delete(bucketName);
      throw error;
    }
  }

  async getFileFromLocal(filename: string): Promise<Buffer> {
    const readFile = util.promisify(fs.readFile);
    const fileBuffer = await readFile(`uploads/${filename}`);
    return fileBuffer;
  }

  async archiveUserImport(file: Express.Multer.File) {
    if (!this.isLocalFileStorageEnabled) return;
    if (!file?.buffer) throw new Error('The import file has no contents.');

    const extension = file.originalname.split('.').pop()?.toLowerCase();
    if (!['csv', 'xlsx'].includes(extension ?? '')) {
      throw new Error('Only CSV and XLSX import files can be archived.');
    }

    const now = new Date();
    const year = String(now.getFullYear());
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const directory = getLocalStorageDirectory('user-imports', year, month);
    const filename = `${require('crypto').randomUUID()}.${extension}`;
    const filePath = require('path').join(directory, filename);
    const buffer = new Uint8Array(file.buffer.byteLength);
    for (let index = 0; index < file.buffer.byteLength; index += 1) {
      buffer[index] = file.buffer[index];
    }
    await fs.promises.writeFile(filePath, buffer, { flag: 'wx' });
    return getLocalStorageKey(filePath);
  }

  async uploadFile(file: Express.Multer.File) {
    if (this.isLocalFileStorageEnabled) {
      return { data: getLocalStorageKey(file.path) };
    }

    await this.ensureBucket(this.projectBucket);
    const filebuffer = await this.getFileFromLocal(file.filename);

    const params: AWS.S3.PutObjectRequest = {
      Bucket: this.projectBucket,
      Key: file.filename,
      Body: filebuffer,
    };

    const uploadResult = await this.s3.upload(params).promise();
    if (uploadResult.Location) {
      // const signedUrl = await this.getSignedUrl(file.filename);

      fs.unlinkSync(file.path);
      return { data: uploadResult.Key };
    }
  }

  async uploadImage(file: Express.Multer.File) {
    if (this.isLocalFileStorageEnabled) {
      const key = getLocalStorageKey(file.path);
      return { data: { name: key, url: await this.getSignedUrl(key) } };
    }

    await this.ensureBucket(this.projectBucket);
    const filebuffer = await this.getFileFromLocal(file.filename);

    const params: AWS.S3.PutObjectRequest = {
      Bucket: this.projectBucket,
      Key: file.filename,
      Body: filebuffer,
    };

    const uploadResult = await this.s3.upload(params).promise();

    if (uploadResult.Location) {
      fs.unlinkSync(file.path);
      return { data: { name: uploadResult.Key, url: uploadResult.Location } }; // Include the URL in the response
    }
  }

  //Screenshots uploading
  async uploadScreenshotsImage(
    file: Express.Multer.File,
    request: any,
    keyboardPercentage: string,
    mousePercentage: string,
    screenShot: any,
  ) {
    console.log('screenShotscreenShot', typeof screenShot);
    if (screenShot == 'True') {
      console.log('if');
      await this.ensureBucket(this.wfhBucket);
      const filebuffer = await this.getFileFromLocal(file.filename);
      const params: AWS.S3.PutObjectRequest = {
        Bucket: this.wfhBucket,
        Key: `screenshots/${request.user.id}/${moment().format('DD-MM-YYYY')}/${
          file.filename
        }`,
        Body: filebuffer,
      };

      const uploadResult = await this.s3.upload(params).promise();
      console.log(uploadResult);
      if (uploadResult.Location) {
        await this.prisma.emp_activities.create({
          data: {
            emp_code: request.user?.employement_code,
            keyboard_activity: keyboardPercentage,
            mouse_activity: mousePercentage,
            Key: uploadResult.Key,
          },
        });
        fs.unlinkSync(file.path);

        return {
          data: {
            name: uploadResult.Key,
            url: uploadResult.Location,
            keyboard_activity: keyboardPercentage,
            mouse_activity: mousePercentage,
            screenshot: uploadResult.Key,
          },
        }; // Include the URL in the response
      }
    } else {
      console.log('else');
      await this.prisma.emp_activities.create({
        data: {
          emp_code: request.user.employement_code,
          keyboard_activity: keyboardPercentage,
          mouse_activity: mousePercentage,
          Key: '',
        },
      });
      fs.unlinkSync(file.path);
      return {
        data: {
          keyboard_activity: keyboardPercentage,
          mouse_activity: mousePercentage,
        },
      };
    }
  }

  async getSignedUrl(key: string) {
    if (this.isLocalFileStorageEnabled) {
      resolveLocalStorageKey(key);
      const baseUrl =
        process.env.LOCAL_FILE_BASE_URL ||
        `http://localhost:${process.env.PORT || 5000}`;
      return `${baseUrl.replace(/\/$/, '')}/upload?path=${encodeURIComponent(key)}`;
    }

    await this.ensureBucket(this.projectBucket);
    const params: AWS.S3.GetObjectRequest = {
      Bucket: this.projectBucket,
      Key: key,
    };

    const signedUrl = await this.s3.getSignedUrlPromise('getObject', params);
    return signedUrl;
  }
  async getSignedUrlWFH(key: string) {
    await this.ensureBucket(this.wfhBucket);
    const params: AWS.S3.GetObjectRequest = {
      Bucket: this.wfhBucket,
      Key: key,
    };

    const signedUrl = await this.s3.getSignedUrlPromise('getObject', params);
    return signedUrl;
  }
  async getFileFromS3(filePath: string): Promise<Buffer> {
    if (this.isLocalFileStorageEnabled) {
      const localPath = resolveLocalStorageKey(filePath);
      return fs.promises.readFile(localPath);
    }

    await this.ensureBucket(this.projectBucket);
    const params = {
      Bucket: this.projectBucket,
      Key: filePath,
    };

    try {
      const s3Object = await this.s3.getObject(params).promise();
      return s3Object.Body as Buffer;
    } catch (error) {
      // Handle errors, e.g., file not found, permissions issues, etc.
      throw new Error('Error retrieving the file from S3');
    }
  }

  async getFileFromS3WFH(filePath: string): Promise<Buffer> {
    await this.ensureBucket(this.wfhBucket);
    const params = {
      Bucket: this.wfhBucket,
      Key: filePath,
    };

    try {
      const s3Object = await this.s3.getObject(params).promise();
      // console.log(s3Object);
      return s3Object.Body as Buffer;
    } catch (error) {
      // Handle errors, e.g., file not found, permissions issues, etc.
      console.log('error', error);
      const message = error instanceof Error ? error.message : 'Unable to read file from S3.';
      throw new Error(message);
    }
  }

  async listImagesFromFolder(
    dateFilter: string,
    employement_code: any,
  ): Promise<AWS.S3.ObjectList> {
    let filterWhere = {};

    if (dateFilter) {
      const start_date = new Date(
        new Date(dateFilter).setUTCHours(0, 0, 0, 0),
      ).toISOString();
      const end_date = new Date(
        new Date(dateFilter).setUTCHours(23, 59, 59, 999),
      ).toISOString();
      console.log(start_date);
      console.log(end_date);
      filterWhere = {
        emp_code: employement_code,
        created_at: {
          gte: start_date,
          lte: end_date,
        },
      };
    } else if (!dateFilter) {
      filterWhere = {
        emp_code: employement_code,
      };
    }
    const existing_data = await this.prisma.emp_activities.findMany({
      where: filterWhere,
    });
    return existing_data || [];
  }

  async deleteAllData(employement_code: string): Promise<Boolean> {
    await this.ensureBucket(this.wfhBucket);
    const DbData = await this.prisma.emp_activities.findMany({
      where: {
        emp_code: employement_code,
      },
    });

    let arr = [];
    if (DbData?.length > 0) {
      DbData?.map((item) => {
        if (item?.Key != '') {
          arr.push({ Key: item?.Key });
        }
      });
      const params: AWS.S3.DeleteObjectsRequest = {
        Bucket: this.wfhBucket,
        Delete: {
          Objects: arr,
          Quiet: false,
        },
      };

      try {
        const deleteResult = await this.s3.deleteObjects(params).promise();
        const DbDataMain = await this.prisma.emp_activities.deleteMany({
          where: {
            emp_code: employement_code,
          },
        });
        const DbDataWfh = await this.prisma.emp_attendance_Wfh.deleteMany({
          where: {
            emp_code: employement_code,
          },
        });
        console.log(
          'File deleted successfully:',
          deleteResult,
          DbDataMain,
          DbDataWfh,
        );
      } catch (error) {
        console.error('Error deleting file:', error);
      }
    }

    return true;
  }

  async getImageBuffer(filePath: string): Promise<any> {
    await this.ensureBucket(this.wfhBucket);
    const params = {
      Bucket: this.wfhBucket,
      Key: filePath,
    };
    try {
      const s3Object = await this.s3.getObject(params).promise();
      return {
        Body: s3Object.Body,
        content: s3Object.ContentType,
      };
    } catch (error) {
      console.log('error', error);
      const message = error instanceof Error ? error.message : 'Unable to read image from S3.';
      throw new Error(message);
    }
  }
}
