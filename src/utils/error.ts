import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library';
import { ForbiddenException, NotFoundException } from '@nestjs/common';

export function handlePrismaError(error: Error) {
  if (error instanceof PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      throw new ForbiddenException('already registered!');
    }
    if (error.code === 'P2025') {
      throw new NotFoundException('Record not found');
    }
  }
  throw error;
}
