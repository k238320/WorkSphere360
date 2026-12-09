import { Body, Controller, Get, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { handleSuccessResponse } from 'src/utils';
import { OllamaService } from './ollama.service';

@UseGuards(AuthGuard)
@Controller('project')
export class OllamaController {
  constructor(private readonly ollamaService: OllamaService) {}

  @Post('srs/fix-super-permissions')
  async fixSuperPermissions() {
    const result = await this.ollamaService.ensureSuperAdminTaskPermissions();
    return handleSuccessResponse('', HttpStatus.OK, result);
  }

  @Post(':id/srs/generate')
  async generate(@Param('id') projectId: string, @Body() body: { srsKey?: string }) {
    const result = await this.ollamaService.startGeneration(projectId, body?.srsKey);
    return handleSuccessResponse('', HttpStatus.OK, result);
  }

  @Get(':id/srs/generation-status')
  async getStatus(@Param('id') projectId: string) {
    const result = await this.ollamaService.getStatus(projectId);
    return handleSuccessResponse('', HttpStatus.OK, result);
  }

  @Get(':id/srs/tasks')
  async getTasks(@Param('id') projectId: string) {
    const result = await this.ollamaService.getTasks(projectId);
    return handleSuccessResponse('', HttpStatus.OK, result);
  }

  @Post(':id/srs/tasks/backfill-permissions')
  async backfillPermissions(@Param('id') projectId: string, @Req() request: any) {
    const result = await this.ollamaService.backfillPermissions(projectId, request?.user?.id);
    return handleSuccessResponse('', HttpStatus.OK, result);
  }

  @Post(':id/srs/tasks/approve-selected')
  async approveSelected(
    @Param('id') projectId: string,
    @Body() body: { taskIds: string[] },
    @Req() request: any,
  ) {
    const result = await this.ollamaService.approveSelected(projectId, body?.taskIds || [], request?.user?.id);
    return handleSuccessResponse('', HttpStatus.OK, result);
  }

  @Post(':id/srs/tasks/:taskId/approve')
  async approveOne(
    @Param('id') projectId: string,
    @Param('taskId') taskId: string,
    @Req() request: any,
  ) {
    const result = await this.ollamaService.approveSelected(projectId, [taskId], request?.user?.id);
    return handleSuccessResponse('', HttpStatus.OK, result);
  }

  @Post(':id/srs/tasks/:taskId/hours')
  async updateHours(
    @Param('id') projectId: string,
    @Param('taskId') taskId: string,
    @Body() body: { estimatedHours: number },
  ) {
    const result = await this.ollamaService.updateEstimatedHours(projectId, taskId, body?.estimatedHours);
    return handleSuccessResponse('', HttpStatus.OK, result);
  }

  @Post(':id/srs/tasks/:taskId/reject')
  async rejectOne(@Param('id') projectId: string, @Param('taskId') taskId: string) {
    const result = await this.ollamaService.rejectTask(projectId, taskId);
    return handleSuccessResponse('', HttpStatus.OK, result);
  }
}
