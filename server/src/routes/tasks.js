import { Router } from 'express';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { requireAuth } from '../middleware/security.js';
import { HttpError, notFound } from '../lib/errors.js';
import { createTaskSchema, updateTaskSchema, taskSchema } from '../schemas.js';
import { z } from 'zod';

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

const toDto = (t) => ({
  id: t.id,
  jobId: t.jobId,
  label: t.label,
  atMins: t.atMins,
  afterMins: t.afterMins,
  repeatMins: t.repeatMins,
  enabled: t.enabled,
});
const ORDER = [{ atMins: { sort: 'asc', nulls: 'last' } }, { afterMins: 'asc' }, { createdAt: 'asc' }];

async function ownJob(userId, jobId) {
  const job = await prisma.job.findFirst({ where: { id: jobId, userId }, select: { id: true } });
  if (!job) throw new HttpError(400, 'Invalid request', [{ path: 'jobId', message: 'Pick one of your jobs' }]);
}

async function findOwn(req) {
  const t = await prisma.shiftTask.findFirst({ where: { id: req.params.id, job: { userId: req.session.userId } } });
  if (!t) throw notFound();
  return t;
}

// All tasks, or one job's: GET /api/tasks?jobId=
tasksRouter.get('/', async (req, res) => {
  const { jobId } = parse(z.object({ jobId: z.string().max(40).optional() }), req.query);
  const tasks = await prisma.shiftTask.findMany({
    where: { job: { userId: req.session.userId }, ...(jobId && { jobId }) },
    orderBy: ORDER,
  });
  res.json({ tasks: tasks.map(toDto) });
});

tasksRouter.post('/', async (req, res) => {
  const task = parse(createTaskSchema, req.body);
  await ownJob(req.session.userId, task.jobId);
  if ((await prisma.shiftTask.count({ where: { jobId: task.jobId } })) >= 50) throw new HttpError(400, 'A job can have up to 50 tasks');
  res.status(201).json({ task: toDto(await prisma.shiftTask.create({ data: task })) });
});

tasksRouter.patch('/:id', async (req, res) => {
  const t = await findOwn(req);
  const patch = parse(updateTaskSchema, req.body);
  parse(taskSchema, { ...toDto(t), ...patch }); // still exactly one of time / after start
  res.json({ task: toDto(await prisma.shiftTask.update({ where: { id: t.id }, data: patch })) });
});

tasksRouter.delete('/:id', async (req, res) => {
  const t = await findOwn(req);
  await prisma.shiftTask.delete({ where: { id: t.id } });
  res.status(204).end();
});
