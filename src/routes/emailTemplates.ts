import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole, requirePermission } from '../middleware/auth';

export const emailTemplatesRouter = Router();

// ─── GET /api/v1/email-templates/ ────────────────────────────
emailTemplatesRouter.get('/', authenticate, requirePermission('email_templates:manage'), async (req: Request, res: Response) => {
  const templates = await (prisma as any).email_templates.findMany({ orderBy: { name: 'asc' } });
  return res.json(templates);
});

// ─── GET /api/v1/email-templates/:id ─────────────────────────
emailTemplatesRouter.get('/:id', authenticate, requirePermission('email_templates:manage'), async (req: Request, res: Response) => {
  const t = await (prisma as any).email_templates.findUnique({ where: { id: Number(req.params.id) } });
  if (!t) return res.status(404).json({ detail: 'Plantilla no encontrada' });
  return res.json(t);
});

// ─── PUT /api/v1/email-templates/:id ─────────────────────────
emailTemplatesRouter.put('/:id', authenticate, requirePermission('email_templates:manage'), async (req: Request, res: Response) => {
  const { subject, body_html, is_active } = req.body;
  const t = await (prisma as any).email_templates.update({
    where: { id: Number(req.params.id) },
    data: { subject, body_html, is_active },
  });
  return res.json(t);
});
