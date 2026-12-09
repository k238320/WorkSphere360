import { Request } from 'express';
import { basename, extname } from 'path';
import { randomUUID } from 'crypto';

export const editFileName = (
  req: Request,
  file: Express.Multer.File,
  callback,
) => {
  const fileExtName = extname(file.originalname);
  const name = basename(file.originalname, fileExtName)
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 80);
  callback(null, `${name || 'upload'}-${randomUUID()}${fileExtName}`);
};

export const imageFileFilter = (
  req: Request,
  file: Express.Multer.File,
  callback,
) => {
  // if (!file.originalname.match(/\.(jpg|jpeg|png|gif)$/)) {
  //   return callback(new Error('Only image files are allowed!'), false);
  // }
  callback(null, true);
};
