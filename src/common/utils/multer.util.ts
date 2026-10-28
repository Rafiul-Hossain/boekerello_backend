import { diskStorage } from 'multer';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';

export const createDiskStorage = (subfolder: 'images' | 'files' | 'audio') =>
  diskStorage({
    destination: (_req, _file, cb) => {
      // These files are staging files for Cloudinary/Whisper. Application
      // directories are often read-only in production, so always stage them
      // in the operating system's writable temporary directory instead.
      const folder = path.join(os.tmpdir(), 'boekerello', 'uploads', subfolder);

      try {
        fs.mkdirSync(folder, { recursive: true });
        cb(null, folder);
      } catch (error) {
        cb(error as Error, folder);
      }
    },
    filename: (_req, file, cb) => {
      const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`;
      cb(null, unique);
    },
  });

// file size limits per type
export const FILE_SIZE_LIMITS = {
  audio: 200 * 1024 * 1024, // 200MB per audio file
  image: 10 * 1024 * 1024, // 10MB per image
};
