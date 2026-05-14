import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import sharp from 'sharp';
import { authenticate, requirePermission } from '../middleware/auth';

export const uploadsRouter = Router();

// Directorio temporal para subidas antes de ser procesadas
const tempDir = path.join(__dirname, '..', '..', 'content', 'temp');
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

// Usamos almacenamiento en disco para evitar saturar la RAM con archivos grandes
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, tempDir);
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, unique + path.extname(file.originalname).toLowerCase());
  }
});

const upload = multer({ 
  storage, 
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
  fileFilter: (req, file, cb) => {
    const allowedMime = [
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'video/mp4', 'video/webm', 'video/quicktime'
    ];
    const allowedExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.webm', '.mov'];
    const ext = path.extname(file.originalname).toLowerCase();

    if (allowedMime.includes(file.mimetype) && allowedExt.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Tipo de archivo no permitido`));
    }
  }
});

// ─── POST /api/v1/uploads/ ───────────────────────────────────
uploadsRouter.post('/', authenticate, requirePermission('media:manage'), upload.single('file'), async (req: Request, res: Response) => {
  const tempPath = req.file?.path;
  
  try {
    if (!req.file || !tempPath) {
      return res.status(400).json({ detail: 'No se subió ningún archivo' });
    }

    const rawCategory = req.body.category || 'misc';
    const category = rawCategory.replace(/[^a-zA-Z0-9_-]/g, '').substring(0, 50);
    const dir = path.join(__dirname, '..', '..', 'content', category);
    
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const unique = path.basename(tempPath, path.extname(tempPath));
    const ext = path.extname(req.file.originalname).toLowerCase();
    
    const isVideo = req.file.mimetype.startsWith('video/') || 
                   ['.mp4', '.webm', '.mov'].includes(ext);
                   
    let filename = `${unique}${ext}`;
    const targetPath = path.join(dir, filename);

    if (!isVideo && req.file.mimetype.startsWith('image/') && req.file.mimetype !== 'image/gif') {
      // Es una imagen, la procesamos con Sharp directamente desde el disco
      filename = `${unique}.webp`;
      const webpPath = path.join(dir, filename);
      
      await sharp(tempPath)
        .resize({ width: 1200, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(webpPath);
      
      // Borramos el temporal original
      fs.unlinkSync(tempPath);
    } else {
      // Es un video o gif, movemos el archivo del temporal a su destino final
      fs.renameSync(tempPath, targetPath);
    }

    const url = `/content/${category}/${filename}`;
    
    return res.json({
      url,
      filename,
      media_type: isVideo ? 'video' : 'image',
      mimetype: isVideo ? req.file.mimetype : 'image/webp'
    });
  } catch (err: any) {
    console.error('Upload error:', err);
    // Intentar limpiar el temporal si algo falló
    if (tempPath && fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath); } catch (e) {}
    }
    return res.status(500).json({ detail: 'Error interno al procesar la subida' });
  }
});
