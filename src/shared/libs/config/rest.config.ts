import convict, {type Config as ConvictConfig, type Schema} from 'convict';
import formats from 'convict-format-with-validator';
import dotenv from 'dotenv';
import {injectable} from 'inversify';
import type {Config} from './config.interface.js';

export type RestConfigSchema = {
  uploadDirectory: string;
  port: number;
  dbUri: string;
  jwtSecret: string;
};

const schema: Schema<RestConfigSchema> = {
  uploadDirectory: {
    doc: 'Директория пользовательских файлов относительно рабочей директории или абсолютный путь',
    format: (value: string): void => {
      if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Error('UPLOAD_DIRECTORY не должен быть пустым.');
      }
    },
    env: 'UPLOAD_DIRECTORY',
    default: null,
  },
  port: {
    doc: 'Порт REST API сервера',
    format: 'port',
    env: 'PORT',
    default: null,
  },
  dbUri: {
    doc: 'URI подключения к MongoDB',
    format: (value: string): void => {
      if (typeof value !== 'string' || !/^mongodb(?:\+srv)?:\/\/\S+$/.test(value)) {
        throw new Error('DB_URI должен содержать строку подключения к MongoDB.');
      }
    },
    env: 'DB_URI',
    default: null,
    sensitive: true,
  },
  jwtSecret: {
    doc: 'Секрет подписи JWT',
    format: (value: string): void => {
      if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Error('JWT_SECRET не должен быть пустым.');
      }
    },
    env: 'JWT_SECRET',
    default: null,
    sensitive: true,
  },
};

convict.addFormats(formats);

@injectable()
export class RestConfig implements Config {
  private readonly config: ConvictConfig<RestConfigSchema>;

  constructor() {
    dotenv.config();
    this.config = convict<RestConfigSchema>(schema);
    this.config.validate({allowed: 'strict'});
  }

  public get<Key extends keyof RestConfigSchema>(key: Key): RestConfigSchema[Key] {
    return this.config.get(key) as RestConfigSchema[Key];
  }
}
