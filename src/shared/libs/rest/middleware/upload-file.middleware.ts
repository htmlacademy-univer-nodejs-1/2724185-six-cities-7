import {unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import type {NextFunction, Request, RequestHandler, Response} from 'express';
import multer from 'multer';
import {extension} from 'mime-types';
import {nanoid} from 'nanoid';
import sharp from 'sharp';
import {StatusCodes} from 'http-status-codes';
import {HttpError} from '../exception-filter.js';
import type {Middleware} from './middleware.interface.js';

export class UploadFileMiddleware implements Middleware {
  private readonly upload: RequestHandler;

  constructor(directory: string, field: string, allowedMimeTypes: string[], maxSize: number) {
    this.upload = multer({
      storage: multer.diskStorage({
        destination: resolve(directory),
        filename: (_request, file, callback) => {
          const suffix = extension(file.mimetype);
          callback(suffix ? null : new HttpError(StatusCodes.BAD_REQUEST, 'Unknown file type'), `${nanoid()}.${suffix}`);
        },
      }),
      limits: {fileSize: maxSize, files: 1, fields: 0},
      fileFilter: (_request, file, callback) => {
        if (!allowedMimeTypes.includes(file.mimetype)) {
          callback(new HttpError(StatusCodes.BAD_REQUEST, 'Unsupported file type'));
          return;
        }
        callback(null, true);
      },
    }).single(field);
  }

  private async validateImage(file: Express.Multer.File): Promise<void> {
    try {
      const image = sharp(file.path, {failOn: 'warning', limitInputPixels: 16_777_216});
      const {format} = await image.metadata();
      if (`image/${format}` !== file.mimetype) {
        throw new HttpError(StatusCodes.BAD_REQUEST, 'Invalid image content');
      }
      // Reading metadata alone does not detect truncated or corrupted image data.
      await image.stats();
    } catch {
      throw new HttpError(StatusCodes.BAD_REQUEST, 'Invalid image content');
    }
  }

  public execute(request: Request, response: Response, next: NextFunction): void {
    this.upload(request, response, (error: unknown) => {
      if (error) {
        next(error);
        return;
      }
      if (!request.file) {
        next(new HttpError(StatusCodes.BAD_REQUEST, 'File is required'));
        return;
      }
      const filePath = request.file.path;
      // Не сохраняем файлы запросов, отклонённых следующими middleware или обработчиком.
      const cleanup = (): void => {
        void unlink(filePath).catch(() => undefined);
      };
      response.once('finish', () => {
        if (response.statusCode >= 400) {
          cleanup();
        }
      });
      response.once('close', () => {
        if (!response.writableFinished) {
          cleanup();
        }
      });
      void this.validateImage(request.file).then(() => next(), next);
    });
  }
}
