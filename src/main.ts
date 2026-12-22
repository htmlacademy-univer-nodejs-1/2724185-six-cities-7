import 'reflect-metadata';
import {createContainer} from './container.js';
import {Application} from './application/application.js';
import {Component} from './shared/types/component.js';

try {
  const application = createContainer().get<Application>(Component.Application);
  await application.init();
} catch (error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('Не удалось запустить приложение.', message);
  process.exitCode = 1;
}
