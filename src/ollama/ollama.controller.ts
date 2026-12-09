import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { OllamaService } from './ollama.service';

@UseGuards(AuthGuard)
@Controller('project')
export class OllamaController {
  constructor(private readonly ollamaService: OllamaService) {}

  @Post(':id/srs/generate')
  generate(@Param('id') projectId: string, @Body() body: { srsKey?: string }) {
    return this.ollamaService.startGeneration(projectId, body?.srsKey);
  }

  @Get(':id/srs/generation-status')
  getStatus(@Param('id') projectId: string) {
    return this.ollamaService.getStatus(projectId);
  }

  @Get(':id/srs/tasks')
  getTasks(@Param('id') projectId: string) {
    return this.ollamaService.getTasks(projectId);
  }

  @Post(':id/srs/tasks/:taskId/approve')
  approveOne(
    @Param('id') projectId: string,
    @Param('taskId') taskId: string,
    @Req() request: any,
  ) {
    return this.ollamaService.approveSelected(projectId, [taskId], request?.user?.id);
  }

  @Post(':id/srs/tasks/:taskId/hours')
  updateHours(
    @Param('id') projectId: string,
    @Param('taskId') taskId: string,
    @Body() body: { estimatedHours: number },
  ) {
    return this.ollamaService.updateEstimatedHours(projectId, taskId, body?.estimatedHours);
  }

  @Post(':id/srs/tasks/:taskId/reject')
  rejectOne(@Param('id') projectId: string, @Param('taskId') taskId: string) {
    return this.ollamaService.rejectTask(projectId, taskId);
  }

  @Post(':id/srs/tasks/approve-selected')
  approveSelected(
    @Param('id') projectId: string,
    @Body() body: { taskIds: string[] },
    @Req() request: any,
  ) {
    return this.ollamaService.approveSelected(projectId, body?.taskIds || [], request?.user?.id);
  }
}
