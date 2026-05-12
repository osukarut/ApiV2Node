import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { authenticate, requirePermission } from '../middleware/auth';

export const uploadsRouter = Router();

// Configurar almacenamiento dinámico según la categoría
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    // Sanitizar la categoría para prevenir Path Traversal
    const rawCategory = req.body.category || 'misc';
    const category = rawCategory.replace(/[^a-zA-Z0-9_-]/g, '').substring(0, 50);
    
    const dir = path.join(__dirname, '..', '..', 'content', category);
    
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${path.extname(file.originalname)}`);
  },
});

const upload = multer({ 
  storage, 
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB para videos
  fileFilter: (req, file, cb) => {
    const allowedMime = [
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'video/mp4', 'video/webm', 'video/quicktime'
    ];
    const allowedExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.webm', '.mov'];
    const ext = path.extname(file.originalname).toLowerCase();

    // Endurecimiento: Validamos tanto MIME como extensión
    const isValidMime = allowedMime.includes(file.mimetype);
    const isValidExt = allowedExt.includes(ext);

    if (isValidMime && isValidExt) {
      cb(null, true);
    } else {
      cb(new Error(`Tipo de archivo no permitido o extensión inválida`));
    }
  }
});

// ─── POST /api/v1/uploads/ ───────────────────────────────────
uploadsRouter.post('/', authenticate, requirePermission('media:manage'), upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ detail: 'No se subió ningún archivo' });
    }

    const category = req.body.category || 'misc';
    const filename = req.file.filename;
    const url = `/content/${category}/${filename}`;
    
    // Detectar si es video por MIME o Extensión
    const ext = path.extname(req.file.originalname).toLowerCase();
    const isVideo = req.file.mimetype.startsWith('video/') || 
                   ['.mp4', '.webm', '.mov'].includes(ext);
    
    return res.json({
      url,
      filename,
      media_type: isVideo ? 'video' : 'image',
      mimetype: req.file.mimetype
    });
  } catch (err: any) {
    console.error('Upload error:', err);
    return res.status(500).json({ detail: 'Error interno al procesar la subida' });
  }
});
