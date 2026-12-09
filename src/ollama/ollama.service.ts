import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from 'src/prisma/prisma.service';
import { UploadService } from 'src/upload/upload.service';
import { resolveLocalStorageKey } from 'src/upload/local-file-storage';
import { readFile } from 'fs/promises';
import { MongoClient, ObjectId } from 'mongodb';
import Anthropic from '@anthropic-ai/sdk';

type ProposedTask = {
  name: string;
  description: string;
  department: string;
  estimated_hours: number;
  completion_date: string;
  acceptance_criteria?: string[];
};

@Injectable()
export class OllamaService implements OnModuleInit {
  private readonly logger = new Logger(OllamaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly uploadService: UploadService,
  ) {}

  async onModuleInit() {
    try {
      const { created } = await this.ensureSuperAdminTaskPermissions();
      if (created > 0) this.logger.log(`Created global task permission for ${created} super admin(s)`);
    } catch (err: any) {
      this.logger.warn(`Could not seed super admin task permissions: ${err?.message}`);
    }
  }

  private getDatabaseName() {
    const url = process.env.DATABASE_URL || 'mongodb://127.0.0.1:27017/dgresourcerevampdev';
    try {
      return new URL(url).pathname.replace(/^\//, '').split('?')[0] || 'dgresourcerevampdev';
    } catch {
      const match = url.match(/\.mongodb[^/]*\/([^?]+)/);
      return match?.[1] || 'dgresourcerevampdev';
    }
  }

  private async withDatabase<T>(operation: (db: any) => Promise<T>): Promise<T> {
    const client = new MongoClient(process.env.DATABASE_URL);
    await client.connect();
    try {
      return await operation(client.db(this.getDatabaseName()));
    } finally {
      await client.close();
    }
  }

  private toObjectId(value: string) {
    return /^[0-9a-fA-F]{24}$/.test(value || '') ? new ObjectId(value) : null;
  }

  async startGeneration(projectId: string, srsKey: string) {
    if (!srsKey) return null;

    const existing = await this.withDatabase((db) => db.collection('ai_generation_job').findOne({
      project_id: this.toObjectId(projectId),
      status: { $in: ['PENDING', 'PROCESSING'] },
    }));
    if (existing) return existing;

    const id = new ObjectId();
    const job = {
      _id: id,
      project_id: this.toObjectId(projectId),
      srs_key: srsKey,
      status: 'PENDING',
      attempts: 0,
      created_at: new Date(),
      updated_at: new Date(),
    };
    await this.withDatabase((db) => db.collection('ai_generation_job').insertOne(job));

    void this.processJob(id.toHexString());
    return { ...job, id: id.toHexString() };
  }

  @Cron('*/10 * * * * *')
  async recoverPendingJobs() {
    const jobs = await this.withDatabase((db) => db.collection('ai_generation_job')
      .find({ status: 'PENDING' })
      .limit(3)
      .toArray()) as any[];
    for (const job of jobs) void this.processJob(job._id.toHexString());
  }

  async processJob(jobId: string) {
    const job = await this.withDatabase((db) => db.collection('ai_generation_job').findOne({
      _id: new ObjectId(jobId),
    })) as any;
    if (!job || job.status === 'PROCESSING' || job.status === 'COMPLETED') return;

    await this.withDatabase((db) => db.collection('ai_generation_job').updateOne(
      { _id: new ObjectId(jobId) },
      { $set: { status: 'PROCESSING', updated_at: new Date() }, $inc: { attempts: 1 } },
    ));

    try {
      const text = await this.extractDocumentText(job.srs_key);
      if (!text.trim()) throw new Error('SRS document contains no readable text');

      const projectId = job.project_id?.toHexString?.() || job.project_id;
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        include: { project_hours: true },
      });
      if (!project) throw new Error('Project not found');

      const allocatedDepartmentIds = [...new Set(
        project.project_hours
          .map((item) => item.department_id)
          .filter((id): id is string => Boolean(id)),
      )];
      const departments = allocatedDepartmentIds.length
        ? await this.prisma.department.findMany({
            where: { id: { in: allocatedDepartmentIds } },
          })
        : [];

      const budgetByName = await this.buildDepartmentBudgets(project.project_hours, departments);
      const proposedTasks = await this.generateTasks(text, project.no_of_weeks, budgetByName);
      const acceptedTasks: ProposedTask[] = [];
      const rejectedTasks: ProposedTask[] = [];

      for (const task of proposedTasks) {
        const departmentName = task.department;
        const department = departments.find((item) => item.name === departmentName);
        const budget = departmentName ? budgetByName[departmentName] || 0 : 0;
        const allocated = acceptedTasks
          .filter((item) => item.department === departmentName)
          .reduce((sum, item) => sum + item.estimated_hours, 0);

        if (!department || !departmentName || task.estimated_hours <= 0 || allocated + task.estimated_hours > budget) {
          rejectedTasks.push(task);
          continue;
        }

        acceptedTasks.push({ ...task, department: departmentName });
      }

      await this.withDatabase((db) => db.collection('ai_project_task').deleteMany({
        project_id: this.toObjectId(projectId),
        ai_status: 'PENDING',
        source_srs_key: job.srs_key,
      }));

      const taskDocuments = acceptedTasks.map((task) => {
        const department = departments.find((item) => item.name === task.department);
        return {
          _id: new ObjectId(),
          project_id: this.toObjectId(projectId),
          name: task.name.slice(0, 250),
          description: task.description,
          department: [{ id: department?.id ? this.toObjectId(department.id) : null, name: task.department }],
          estimated_hours: task.estimated_hours,
          completion_date: new Date(task.completion_date),
          acceptance_criteria: task.acceptance_criteria || [],
          ai_status: 'PENDING',
          source_srs_key: job.srs_key,
          created_at: new Date(),
          updated_at: new Date(),
          status: true,
        };
      });
      if (taskDocuments.length) {
        await this.withDatabase((db) => db.collection('ai_project_task').insertMany(taskDocuments));
      }

      await this.withDatabase((db) => db.collection('ai_generation_job').updateOne(
        { _id: new ObjectId(jobId) },
        { $set: {
          status: 'AWAITING_REVIEW',
          result: { accepted: acceptedTasks.length, rejected: rejectedTasks.length, rejectedTasks },
          updated_at: new Date(),
        } },
      ));
    } catch (error: any) {
      this.logger.error(error?.message || error);
      await this.withDatabase((db) => db.collection('ai_generation_job').updateOne(
        { _id: new ObjectId(jobId) },
        { $set: { status: 'FAILED', error: error?.message || 'Unknown generation error', updated_at: new Date() } },
      ))
    }
  }

  async extractDocumentText(key: string) {
    const lowerKey = key.toLowerCase();
    let buffer: Buffer;

    try {
      if (process.env.LOCAL_FILE_STORAGE === 'true') {
        buffer = await readFile(resolveLocalStorageKey(key));
      } else {
        buffer = await this.uploadService.getFileFromS3(key);
      }
    } catch (error) {
      throw new Error(`Unable to read SRS file: ${(error as Error).message}`);
    }

    if (lowerKey.endsWith('.pdf')) {
      const { PDFParse } = require('pdf-parse');
      const parser = new PDFParse({ data: buffer });
      try {
        const parsed = await parser.getText();
        return parsed.text;
      } finally {
        await parser.destroy();
      }
    }

    if (lowerKey.endsWith('.docx')) {
      const mammoth = require('mammoth');
      const parsed = await mammoth.extractRawText({ buffer });
      return parsed.value;
    }

    return buffer.toString('utf8');
  }

  // Routes to Claude or Ollama based on ENABLE_OLLAMA env flag.
  // ENABLE_OLLAMA=true  → Ollama only (requires OLLAMA_HOST to be reachable).
  // ENABLE_OLLAMA=false → Claude only; falls back to Ollama only when OLLAMA_HOST is explicitly set.
  async generateTasks(text: string, noOfWeeks: number, budgetByName: Record<string, number>): Promise<ProposedTask[]> {
    const useOllama = process.env.ENABLE_OLLAMA?.toLowerCase() === 'true';

    if (useOllama) {
      this.logger.log('AI provider: Ollama [ENABLE_OLLAMA=true]');
      return this.askOllama(text, noOfWeeks, budgetByName);
    }

    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Error('ANTHROPIC_API_KEY is not set in environment — cannot generate tasks. Set it in .env or set ENABLE_OLLAMA=true to use Ollama instead.');
    }

    this.logger.log('AI provider: Claude [ENABLE_OLLAMA=false]');
    try {
      return await this.askClaude(text, noOfWeeks, budgetByName);
    } catch (claudeError: any) {
      const ollamaHost = process.env.OLLAMA_HOST;
      if (!ollamaHost) {
        throw new Error(`Claude API failed: ${claudeError?.message || claudeError}. No OLLAMA_HOST configured for fallback. Check your ANTHROPIC_API_KEY or set OLLAMA_HOST.`);
      }
      this.logger.warn(`Claude API failed (${claudeError?.message || claudeError}) — falling back to Ollama at ${ollamaHost}`);
      return this.askOllama(text, noOfWeeks, budgetByName);
    }
  }

  async askClaude(text: string, noOfWeeks: number, budgetByName: Record<string, number>): Promise<ProposedTask[]> {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    const systemPrompt =
      'Break the software SRS into implementation tasks. ' +
      'Return valid JSON only — no markdown, no code fences, no explanation. ' +
      'For every task, department must be copied exactly, character-for-character, from the project department names supplied by the user. ' +
      'Do not invent, abbreviate, translate, normalise, or alter department names. ' +
      'Estimate realistic hours and keep the sum for each department strictly within its supplied budget.';

    const userPrompt =
      `Project duration: ${noOfWeeks} weeks.\n` +
      `Exact allowed department names and their maximum total hours (use a key exactly as written for every task department): ${JSON.stringify(budgetByName)}.\n` +
      `The only valid department values are these exact strings: ${JSON.stringify(Object.keys(budgetByName))}. Do not use any other department label. ` +
      `The combined estimated_hours for tasks assigned to each department must not exceed its listed maximum.\n\n` +
      `SRS:\n${text.slice(0, 90000)}\n\n` +
      `Return this exact JSON shape (no markdown): {"tasks":[{"name":"...","description":"...","department":"COPY ONE EXACT DEPARTMENT NAME HERE","estimated_hours":8,"completion_date":"YYYY-MM-DD","acceptance_criteria":["..."]}]}`;

    const response = await client.messages.create({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6',
      max_tokens: 8096,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    });

    const content = response.content[0];
    if (content.type !== 'text') throw new Error('Claude returned unexpected content type');

    // Strip any accidental markdown fences before parsing
    const raw = content.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.tasks)) throw new Error('Claude returned invalid task data');

    const allowedDepartmentNames = Object.keys(budgetByName);
    return parsed.tasks
      .filter((task: ProposedTask) =>
        task &&
        typeof task.name === 'string' &&
        typeof task.description === 'string' &&
        typeof task.department === 'string' &&
        allowedDepartmentNames.includes(task.department) &&
        Number.isFinite(Number(task.estimated_hours)),
      )
      .map((task: ProposedTask) => ({
        ...task,
        estimated_hours: Math.ceil(Number(task.estimated_hours)),
      }));
  }

  async askOllama(text: string, noOfWeeks: number, budgetByName: Record<string, number>): Promise<ProposedTask[]> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120000);
    const ollamaUrl = `${process.env.OLLAMA_HOST || 'http://localhost:11434'}/api/chat`;

    try {
      let response: Response;
      try {
        response = await fetch(ollamaUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: process.env.OLLAMA_MODEL || 'llama3.2',
            stream: false,
            format: 'json',
            messages: [
              {
                role: 'system',
                content: 'Break the software SRS into implementation tasks. Return valid JSON only. For every task, department must be copied exactly, character-for-character, from the project department names supplied by the user. Do not invent, abbreviate, translate, normalize, or alter department names. Estimate realistic hours and keep the sum for each department within its supplied budget.',
              },
              {
                role: 'user',
                content: `Project duration: ${noOfWeeks} weeks.\nExact allowed department names and their maximum total hours (use a key exactly as written for every task department): ${JSON.stringify(budgetByName)}.\nThe only valid department values are these exact strings: ${JSON.stringify(Object.keys(budgetByName))}. Do not use any other department label. The combined estimated_hours for tasks assigned to each department must not exceed its listed maximum.\n\nSRS:\n${text.slice(0, 90000)}\n\nReturn this exact JSON shape: {"tasks":[{"name":"...","description":"...","department":"COPY ONE EXACT DEPARTMENT NAME HERE","estimated_hours":8,"completion_date":"YYYY-MM-DD","acceptance_criteria":["..."]}]}`,
              },
            ],
          }),
        });
      } catch (fetchErr: any) {
        throw new Error(`Cannot connect to Ollama at ${ollamaUrl}: ${fetchErr?.message ?? fetchErr}. Is Ollama running?`);
      }

      if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
      const payload: any = await response.json();
      const content = payload?.message?.content;
      const parsed = JSON.parse(content);
      if (!Array.isArray(parsed.tasks)) throw new Error('Ollama returned invalid task data');

      const allowedDepartmentNames = Object.keys(budgetByName);
      return parsed.tasks.filter((task: ProposedTask) =>
        task && typeof task.name === 'string' && typeof task.description === 'string' &&
        typeof task.department === 'string' && allowedDepartmentNames.includes(task.department) &&
        Number.isFinite(Number(task.estimated_hours)),
      ).map((task: ProposedTask) => ({
        ...task,
        estimated_hours: Math.ceil(Number(task.estimated_hours)),
      }));
    } finally {
      clearTimeout(timeout);
    }
  }

  async buildDepartmentBudgets(projectHours: any[], departments: any[]) {
    const result: Record<string, number> = {};
    for (const department of departments) {
      result[department.name] = projectHours
        .filter((item) => item.department_id === department.id)
        .reduce((sum, item) => sum + (item.hours || 0), 0);
    }
    return result;
  }

  async getStatus(projectId: string) {
    return this.withDatabase((db) => db.collection('ai_generation_job').findOne(
      { project_id: this.toObjectId(projectId) },
      { sort: { created_at: -1 } },
    ));
  }

  async getTasks(projectId: string) {
    const tasks = await this.withDatabase((db) => db.collection('ai_project_task')
      .find({ project_id: this.toObjectId(projectId), status: true })
      .sort({ created_at: -1 })
      .toArray()) as any[];
    return tasks.map((task: any) => ({ ...task, id: task._id.toHexString() }));
  }

  async setTaskStatus(projectId: string, taskId: string, aiStatus: 'APPROVED' | 'REJECTED', approvedBy?: string) {
    const task = await this.withDatabase((db) => db.collection('ai_project_task').findOne({
      _id: new ObjectId(taskId),
      project_id: this.toObjectId(projectId),
    })) as any;
    if (!task) throw new Error('AI task not found');

    await this.withDatabase((db) => db.collection('ai_project_task').updateOne(
      { _id: new ObjectId(taskId) },
      { $set: {
        ai_status: aiStatus,
        approved_by: aiStatus === 'APPROVED' ? this.toObjectId(approvedBy || '') : null,
        approved_at: aiStatus === 'APPROVED' ? new Date() : null,
        updated_at: new Date(),
      } },
    ));
    return { ...task, id: taskId, ai_status: aiStatus };
  }

  async approveSelected(projectId: string, taskIds: string[], approvedBy?: string) {
    const tasks = await this.withDatabase((db) => db.collection('ai_project_task').find({
      _id: { $in: taskIds.map((id) => new ObjectId(id)) },
      project_id: this.toObjectId(projectId),
      ai_status: 'PENDING',
    }).toArray()) as any[];

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { project_hours: true },
    });
    if (!project) throw new Error('Project not found');

    const departmentIds = [...new Set(
      project.project_hours
        .map((item) => item.department_id)
        .filter((id): id is string => Boolean(id)),
    )];
    const departments = departmentIds.length
      ? await this.prisma.department.findMany({ where: { id: { in: departmentIds } } })
      : [];
    const budgetByName = await this.buildDepartmentBudgets(project.project_hours, departments);

    const usedByName: Record<string, number> = {};
    for (const department of departments) usedByName[department.name] = 0;

    const alreadyCreated = await this.withDatabase((db) => db.collection('ai_project_task')
      .find({ project_id: this.toObjectId(projectId), ai_status: 'CREATED' })
      .toArray()) as any[];
    for (const task of alreadyCreated) {
      const department = (task.department as any[])?.[0]?.name;
      if (department) usedByName[department] = (usedByName[department] || 0) + task.estimated_hours;
    }

    const created: string[] = [];
    const failed: string[] = [];

    for (const aiTask of tasks) {
      const department = (aiTask.department as any[])?.[0];
      const departmentName = department?.name;
      if (!departmentName || usedByName[departmentName] + aiTask.estimated_hours > (budgetByName[departmentName] || 0)) {
        failed.push(aiTask._id.toHexString());
        continue;
      }

      try {
        const existingTaskId = await this.withDatabase(async (db) => {
          let taskCategory = await db.collection('task_category').findOne({ name: 'AI Generated', status: true });
          if (!taskCategory) {
            const categoryId = new ObjectId();
            await db.collection('task_category').insertOne({
              _id: categoryId,
              name: 'AI Generated',
              status: true,
              created_at: new Date(),
              updated_at: new Date(),
            });
            taskCategory = { _id: categoryId };
          }

          const taskId = new ObjectId();
          await db.collection('task').insertOne({
            _id: taskId,
            project_id: this.toObjectId(projectId),
            task_category_id: taskCategory._id,
            name: aiTask.name,
            department: aiTask.department,
            completion_date: aiTask.completion_date,
            actual_completion_date: null,
            attachment: '',
            description: aiTask.description,
            task_hours: aiTask.estimated_hours,
            task_status_id: null,
            comments: null,
            status: true,
            created_at: new Date(),
            updated_at: new Date(),
          });
          return taskId;
        });

        await this.withDatabase((db) => db.collection('ai_project_task').updateOne(
          { _id: aiTask._id },
          { $set: {
            ai_status: 'CREATED',
            approved_by: this.toObjectId(approvedBy || ''),
            approved_at: new Date(),
            existing_task_id: existingTaskId,
            updated_at: new Date(),
          } },
        ));

        // Create task_permission rows so the task listing can find these tasks.
        // Uses native MongoDB (no Prisma) because Prisma writes require a replica set.
        const taskHexId = existingTaskId.toHexString();
        const pmDetails = Array.isArray(project.project_manager_details)
          ? (project.project_manager_details as any[])
          : [];
        const permissionUserIds = [
          ...pmDetails.filter((pm) => pm?.id).map((pm) => pm.id as string),
          ...(approvedBy ? [approvedBy] : []),
        ];
        const uniqueUserIds = [...new Set(permissionUserIds)];
        if (uniqueUserIds.length) {
          await this.withDatabase(async (db) => {
            const col = db.collection('task_permission');
            for (const uid of uniqueUserIds) {
              const exists = await col.findOne({ task_id: new ObjectId(taskHexId), user_id: new ObjectId(uid) });
              if (!exists) {
                await col.insertOne({
                  _id: new ObjectId(),
                  super: false,
                  task_id: new ObjectId(taskHexId),
                  user_id: new ObjectId(uid),
                  status: true,
                  created_at: new Date(),
                  updated_at: new Date(),
                });
              }
            }
          });
        }

        usedByName[departmentName] += aiTask.estimated_hours;
        created.push(aiTask._id.toHexString());
      } catch {
        await this.withDatabase((db) => db.collection('ai_project_task').updateOne(
          { _id: aiTask._id },
          { $set: { ai_status: 'FAILED', updated_at: new Date() } },
        ))
        failed.push(aiTask._id.toHexString());
      }
    }

    // Ensure all super admins have their global task permission so they can see these tasks.
    await this.ensureSuperAdminTaskPermissions();

    return { created, failed };
  }

  async updateEstimatedHours(projectId: string, taskId: string, estimatedHours: number) {
    const hours = Number(estimatedHours);
    if (!Number.isInteger(hours) || hours <= 0) throw new Error('Estimated hours must be a positive whole number');

    const task = await this.withDatabase((db) => db.collection('ai_project_task').findOne({
      _id: new ObjectId(taskId),
      project_id: this.toObjectId(projectId),
    })) as any;
    if (!task) throw new Error('AI task not found');
    if (task.ai_status !== 'PENDING') throw new Error('Only pending AI tasks can be edited');

    const departmentName = (task.department as any[])?.[0]?.name;
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { project_hours: true },
    });
    if (!project) throw new Error('Project not found');

    const departments = await this.prisma.department.findMany({
      where: { name: departmentName },
    });
    const department = departments[0];
    const budgetByName = await this.buildDepartmentBudgets(project.project_hours, departments);
    const committedTasks = await this.withDatabase((db) => db.collection('ai_project_task')
      .find({ project_id: this.toObjectId(projectId), ai_status: { $in: ['CREATED', 'APPROVED'] } })
      .toArray()) as any[];
    const committedHours = committedTasks
      .filter((item) => (item.department as any[])?.[0]?.name === departmentName)
      .reduce((sum, item) => sum + item.estimated_hours, 0);

    if (!department || committedHours + hours > (budgetByName[departmentName] || 0)) {
      throw new Error(`Estimated hours exceed the ${departmentName} project budget`);
    }

    await this.withDatabase((db) => db.collection('ai_project_task').updateOne(
      { _id: new ObjectId(taskId) },
      { $set: { estimated_hours: hours, updated_at: new Date() } },
    ))
    return { ...task, estimated_hours: hours };
  }

  async rejectTask(projectId: string, taskId: string) {
    return this.setTaskStatus(projectId, taskId, 'REJECTED');
  }

  // All task_permission writes use native MongoDB — Prisma write ops require a replica set.
  async ensureSuperAdminTaskPermissions(): Promise<{ created: number }> {
    const superAdmins = await this.prisma.user.findMany({
      where: { super: true },
      select: { id: true },
    });

    let created = 0;
    await this.withDatabase(async (db) => {
      const col = db.collection('task_permission');
      for (const admin of superAdmins) {
        const uid = new ObjectId(admin.id);
        const existing = await col.findOne({ user_id: uid, super: true });
        if (!existing) {
          await col.insertOne({
            _id: new ObjectId(),
            user_id: uid,
            super: true,
            status: true,
            created_at: new Date(),
            updated_at: new Date(),
          });
          created++;
        }
      }
    });
    return { created };
  }

  async backfillPermissions(projectId: string, userId: string): Promise<{ backfilled: number }> {
    const createdAiTasks = await this.withDatabase((db) =>
      db.collection('ai_project_task').find({
        project_id: this.toObjectId(projectId),
        ai_status: 'CREATED',
        existing_task_id: { $exists: true, $ne: null },
      }).toArray(),
    ) as any[];

    if (!createdAiTasks.length) {
      await this.ensureSuperAdminTaskPermissions();
      return { backfilled: 0 };
    }

    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) return { backfilled: 0 };

    const pmDetails = Array.isArray(project.project_manager_details)
      ? (project.project_manager_details as any[])
      : [];
    const baseUserIds = [
      ...pmDetails.filter((pm) => pm?.id).map((pm) => pm.id as string),
      ...(userId ? [userId] : []),
    ];
    const uniqueUserIds = [...new Set(baseUserIds)];

    let backfilled = 0;
    await this.withDatabase(async (db) => {
      const col = db.collection('task_permission');
      for (const aiTask of createdAiTasks) {
        const taskObjId: ObjectId = aiTask.existing_task_id instanceof ObjectId
          ? aiTask.existing_task_id
          : new ObjectId(String(aiTask.existing_task_id));

        for (const uid of uniqueUserIds) {
          const exists = await col.findOne({ task_id: taskObjId, user_id: new ObjectId(uid) });
          if (!exists) {
            await col.insertOne({
              _id: new ObjectId(),
              super: false,
              task_id: taskObjId,
              user_id: new ObjectId(uid),
              status: true,
              created_at: new Date(),
              updated_at: new Date(),
            });
            backfilled++;
          }
        }
      }
    });

    // Ensure all super admins have their global task permission row.
    await this.ensureSuperAdminTaskPermissions();

    return { backfilled };
  }
}
