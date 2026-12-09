import { Module } from '@nestjs/common';
import { ProjectService } from './project.service';
import { ProjectController } from './project.controller';
import { OllamaModule } from 'src/ollama/ollama.module';

@Module({
  imports: [OllamaModule],
  controllers: [ProjectController],
  providers: [ProjectService]
})
export class ProjectModule {}
