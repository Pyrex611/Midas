import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { withCronLock } from '../lib/cronLock';
import { sequenceService, SequenceServiceError } from '../services/sequence.service';

function handleError(err: any, res: Response, next: NextFunction) {
  if (err instanceof SequenceServiceError) {
    return res.status(err.status).json({ error: err.message });
  }
  return next(err);
}

export const listSequenceSteps = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await sequenceService.listSteps(req.user!.id, req.params.gongId);
    res.json({ success: true, ...result });
  } catch (err) {
    handleError(err, res, next);
  }
};

export const createSequenceStep = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const step = await sequenceService.createStep(req.user!.id, req.params.gongId, req.body || {});
    res.status(201).json({ success: true, step });
  } catch (err) {
    handleError(err, res, next);
  }
};

export const updateSequenceStep = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const step = await sequenceService.updateStep(req.user!.id, req.params.id, req.body || {});
    res.json({ success: true, step });
  } catch (err) {
    handleError(err, res, next);
  }
};

export const deleteSequenceStep = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await sequenceService.deleteStep(req.user!.id, req.params.id);
    res.json({ success: true, ...result });
  } catch (err) {
    handleError(err, res, next);
  }
};

export const reorderSequenceSteps = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await sequenceService.reorderSteps(req.user!.id, req.params.gongId, req.body?.stepIds);
    res.json({ success: true, ...result });
  } catch (err) {
    handleError(err, res, next);
  }
};

export const sendSequenceTest = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await sequenceService.sendTestStep(req.user!.id, req.user!.email, req.body || {});
    res.json(result);
  } catch (err) {
    handleError(err, res, next);
  }
};

export const triggerSequenceSweep = async (_req: AuthRequest, res: Response) => {
  try {
    const summary = await withCronLock('sequences', () => sequenceService.processDueSequences());
    res.json({ success: true, summary });
  } catch (error: any) {
    res.status(400).json({ error: error?.message || 'Sequence sweep failed' });
  }
};
