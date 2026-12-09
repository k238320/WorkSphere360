import { BadRequestException } from '@nestjs/common';
import { mkdirSync } from 'fs';
import { isAbsolute, relative, resolve, sep } from 'path';

export function isLocalFileStorageEnabled() {
  return process.env.LOCAL_FILE_STORAGE === 'true';
}

export function getLocalStorageRoot() {
  return resolve(
    process.env.LOCAL_FILE_STORAGE_PATH || 'C:\\Final Year Project\\files',
  );
}

export function getProjectUploadDirectory() {
  if (!isLocalFileStorageEnabled()) {
    const uploadDirectory = resolve(process.cwd(), 'uploads');
    mkdirSync(uploadDirectory, { recursive: true });
    return uploadDirectory;
  }

  return getLocalStorageDirectory('project-uploads');
}

export function getLocalStorageDirectory(...segments: string[]) {
  const root = getLocalStorageRoot();
  const directory = resolve(root, ...segments);
  assertWithinRoot(root, directory);
  mkdirSync(directory, { recursive: true });
  return directory;
}

export function resolveLocalStorageKey(key: string) {
  if (!key || isAbsolute(key)) {
    throw new BadRequestException('Invalid file key.');
  }

  const root = getLocalStorageRoot();
  const filePath = resolve(root, ...key.replace(/\\/g, '/').split('/'));
  assertWithinRoot(root, filePath);
  return filePath;
}

export function getLocalStorageKey(filePath: string) {
  const root = getLocalStorageRoot();
  const absolutePath = resolve(filePath);
  assertWithinRoot(root, absolutePath);
  return relative(root, absolutePath).split(sep).join('/');
}

function assertWithinRoot(root: string, target: string) {
  const pathFromRoot = relative(root, target);
  if (
    pathFromRoot === '..' ||
    pathFromRoot.startsWith(`..${sep}`) ||
    isAbsolute(pathFromRoot)
  ) {
    throw new BadRequestException('Invalid file path.');
  }
}