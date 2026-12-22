# Как работать над проектом

## Запуск проекта

1. Установите Node.js 26 LTS, npm 11 и Docker с Docker Compose. Выполняйте команды из корня репозитория.
2. Установите зависимости и создайте локальный файл настроек.

   ```bash
   npm ci
   cp .env.example .env
   ```

3. В `.env` задайте свой `JWT_SECRET`. При изменении учётных данных MongoDB обновите их и в строках подключения.
4. Запустите MongoDB и REST API.

   ```bash
   docker compose up -d db
   npm start
   ```

5. Проверьте ответ сервера командой `curl http://localhost:4000/api/offers`. На новой базе сервер вернёт пустой список. Если вы изменили `PORT`, используйте значение из `.env`.

Для запуска с уже работающей MongoDB пропустите команду Docker Compose и укажите её адрес в `DB_URI`. При запуске сервер проверяет обязательные переменные. Файл `.env` хранится локально.

### Тестовые данные

В отдельном терминале запустите `npm run mock:server`. Сгенерируйте TSV и импортируйте его в MongoDB, указанную в `DB_URI`.

```bash
npm run cli -- --generate 10 ./data/offers.tsv http://localhost:3123/data
npm run cli -- --import ./data/offers.tsv
```

## Сценарии

| Команда | Что делает |
| --- | --- |
| `npm start` | Собирает и запускает REST API с журналом в JSON. |
| `npm run start:pretty` | Собирает и запускает REST API с форматированным журналом. |
| `npm run cli -- <команда>` | Собирает и запускает CLI. Без аргументов показывает справку. |
| `npm run build` | Удаляет `dist` и компилирует проект. |
| `npm run compile` | Компилирует TypeScript в `dist`. |
| `npm run clean` | Удаляет `dist`. |
| `npm run lint` | Проверяет исходный код ESLint. |
| `npm run ts -- <файл>` | Запускает TypeScript-файл через ESM-загрузчик `ts-node`. |
| `npm run mock:server` | Запускает JSON Server для генерации тестовых данных. |
| `npm run test:middleware` | Собирает проект и запускает HTTP-тесты middleware с подменяемыми сервисами. |

## Переменные окружения

REST API и CLI читают `.env` в корне проекта. Образец содержит значения для локального запуска.

- `PORT=4000` — порт REST API.
- `DB_URI=mongodb://admin:test@127.0.0.1:27017/six-cities?authSource=admin` — строка подключения для API и импорта TSV.
- `JWT_SECRET=replace-with-a-long-random-secret` — ключ подписи JWT.
- `UPLOAD_DIRECTORY=uploads` — каталог аватаров. Допускается абсолютный путь.

Переменные Docker Compose используются при локальном запуске MongoDB и её веб-интерфейса.

- `MONGO_INITDB_ROOT_USERNAME=admin` — имя администратора при создании базы.
- `MONGO_INITDB_ROOT_PASSWORD=test` — пароль администратора при создании базы.
- `ME_CONFIG_MONGODB_URL=mongodb://admin:test@db:27017/` — строка подключения для `db_ui`. Интерфейс запускается командой `docker compose up -d db_ui` и доступен на порту 8081.

## Структура проекта

Исходный код находится в `src`, примеры HTTP-запросов в `requests.http`. Схемы запросов и ответов описаны в [OpenAPI](specification/specification.yml).
