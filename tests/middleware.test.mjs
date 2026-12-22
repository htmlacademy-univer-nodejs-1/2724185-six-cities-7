import 'reflect-metadata';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import express from 'express';
import {UserController} from '../dist/modules/user/user.controller.js';
import {OfferController} from '../dist/modules/offer/offer.controller.js';
import {CommentController} from '../dist/modules/comment/comment.controller.js';
import {DocumentExistsMiddleware} from '../dist/shared/libs/rest/middleware/document-exists.middleware.js';
import {AuthService} from '../dist/shared/libs/auth/auth.service.js';
import {createExceptionFilter} from '../dist/shared/libs/rest/exception-filter.js';
import {TsvFileReader} from '../dist/shared/libs/file-reader/tsv-file-reader.js';
import {updateOfferSchema} from '../dist/shared/libs/rest/validation-schemas.js';

const jpeg = await readFile(new URL('../markup/img/avatar-max.jpg', import.meta.url));
const png = await readFile(new URL('../markup/img/no-places.png', import.meta.url));
const userId = '000000000000000000000002';
const missingId = '000000000000000000000003';
const user = {id: userId, name: 'Test', email: 'test@example.com', type: 'regular', toObject() {return {...this};}};

async function start(app) {
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  return {url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve))};
}

function form(type = 'image/jpeg', size, field = 'avatar') {
  const data = new FormData();
  const image = type === 'image/png' ? png : jpeg;
  data.set(field, new Blob([size === undefined ? image : new Uint8Array(size)], {type}), '../../original.png');
  return data;
}

const logger = {error() {}};

test('avatar upload, static download, validation, authorization and cleanup', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'six-cities-upload-'));
  const updatedIds = [];
  const otherUser = {...user, id: missingId};
  const profiles = new Map([[userId, user], [missingId, otherUser]]);
  const users = {
    async findById(id) {return profiles.get(id) ?? null;},
    async updateAvatar(id, avatarPath) {
      updatedIds.push(id);
      const profile = profiles.get(id);
      profile.avatarPath = avatarPath;
      return profile;
    },
  };
  const config = {get(key) {return key === 'uploadDirectory' ? directory : 'test-secret';}};
  const auth = new AuthService(config, users);
  const app = express();
  app.use('/api/users', new UserController(config, users, auth).router);
  app.use('/uploads', express.static(directory));
  app.use(createExceptionFilter(logger));
  const server = await start(app);
  const userToken = await auth.createToken(userId);
  const upload = (body, token = userToken) => fetch(`${server.url}/api/users/avatar`, {
    method: 'POST', body, headers: token ? {Authorization: `Bearer ${token}`} : {},
  });
  try {
    const response = await upload(form());
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.match(result.avatarPath, /^\/uploads\/[\w-]{21}\.jpg$/);
    assert.equal(result.password, undefined);
    const download = await fetch(`${server.url}${result.avatarPath}`);
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-type'), /image\/jpeg/);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), await readFile(join(directory, result.avatarPath.split('/').pop())));
    const otherResult = await upload(form('image/png'), await auth.createToken(missingId));
    assert.equal(otherResult.status, 200);
    assert.equal((await otherResult.json()).id, missingId);
    assert.equal(user.avatarPath, result.avatarPath);
    const invalidImage = new FormData();
    invalidImage.set('avatar', new Blob(['not a JPEG'], {type: 'image/jpeg'}), 'fake.jpg');
    const invalidImages = [
      [jpeg.subarray(0, 3), 'image/jpeg'],
      [jpeg.subarray(0, jpeg.length - 2), 'image/jpeg'],
      [png.subarray(0, 8), 'image/png'],
      [png.subarray(0, Math.floor(png.length / 2)), 'image/png'],
      [png, 'image/jpeg'],
    ];
    for (const [bytes, type] of invalidImages) {
      const body = new FormData();
      body.set('avatar', new Blob([bytes], {type}), 'corrupted-image');
      assert.equal((await upload(body)).status, 400);
    }
    for (const [body, status] of [
      [form('text/html'), 400],
      [invalidImage, 400],
      [form('image/jpeg', 1024 * 1024 + 1), 413],
      [form('image/jpeg', 10, 'wrong'), 400],
      [new FormData(), 400],
    ]) {
      assert.equal((await upload(body)).status, status);
    }
    assert.equal((await upload(form(), await auth.createToken('000000000000000000000004'))).status, 401);
    assert.equal((await upload(form(), null)).status, 401);
    assert.deepEqual(updatedIds, [userId, missingId]);
    users.updateAvatar = async () => {throw new Error('Database unavailable');};
    assert.equal((await upload(form())).status, 500);
    // finish listeners remove uploads rejected after multipart processing.
    for (let attempt = 0; attempt < 20 && (await readdir(directory)).length > 2; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal((await readdir(directory)).length, 2);
  } finally {
    await server.close();
    await rm(directory, {recursive: true, force: true});
  }
});

test('offer and comment routes check existence after input validation', async () => {
  let reads = 0;
  const findById = async () => {reads++; return null;};
  const offers = {findById, findByIdForDeletion: findById};
  const auth = new AuthService({get() {return 'test-secret';}}, {async findById() {return user;}});
  const headers = {'Content-Type': 'application/json', Authorization: `Bearer ${await auth.createToken(userId)}`};
  const app = express();
  app.use(express.json());
  app.use('/api/offers', new CommentController({}, offers, {}, auth).router);
  app.use('/api/offers', new OfferController(offers, {}, auth).router);
  app.use(createExceptionFilter(logger));
  const server = await start(app);
  try {
    for (const [method, suffix, body] of [
      ['GET', ''], ['PATCH', '', {title: 'Updated offer title'}], ['DELETE', ''],
      ['POST', '/favorite'], ['DELETE', '/favorite'], ['GET', '/comments'],
      ['POST', '/comments', {text: 'A sufficiently long comment to validate.', rating: 4}],
    ]) {
      const response = await fetch(`${server.url}/api/offers/${missingId}${suffix}`, {
        method, headers, body: body && JSON.stringify(body),
      });
      assert.equal(response.status, 404, `${method} ${suffix}: ${await response.text()}`);
    }
    assert.equal(reads, 7);
    for (const [id, body] of [
      ['invalid', {title: 'Updated offer title'}],
      [missingId, {rentPrice: -1}],
      [missingId, {publicationDate: '2025-02-31T12:00:00Z'}],
    ]) {
      assert.equal((await fetch(`${server.url}/api/offers/${id}`, {
        method: 'PATCH', headers, body: JSON.stringify(body),
      })).status, 400);
    }
    assert.equal(reads, 7);
  } finally {
    await server.close();
  }
});

test('publication date validation rejects calendar overflow in REST requests and TSV import', async () => {
  const invalidDates = [
    '2025-02-31T12:00:00Z',
    '2025-02-29T12:00:00Z',
    '2024-04-31T12:00:00+05:00',
    '2024-01-01T24:00:00Z',
  ];
  const validDates = [
    '2024-02-29T12:00:00Z',
    '2024-02-29T23:59:59.123-05:00',
    '2025-04-30T12:00:00+05:00',
  ];
  const directory = await mkdtemp(join(tmpdir(), 'six-cities-date-'));
  const filepath = join(directory, 'offer.tsv');
  const [line] = (await readFile(new URL('../mocks/mock-data.tsv', import.meta.url), 'utf8')).split('\n');
  const fields = line.split('\t');
  try {
    for (const publicationDate of invalidDates) {
      assert.ok(updateOfferSchema.validate({publicationDate}, {convert: false}).error, publicationDate);
      fields[2] = publicationDate;
      await writeFile(filepath, fields.join('\t'));
      await assert.rejects(new TsvFileReader(filepath).read());
    }
    for (const publicationDate of validDates) {
      assert.equal(updateOfferSchema.validate({publicationDate}, {convert: false}).error, undefined);
      fields[2] = publicationDate;
      await writeFile(filepath, fields.join('\t'));
      const count = await new TsvFileReader(filepath).read(async (offer) => {
        assert.equal(offer.publicationDate.toISOString(), new Date(publicationDate).toISOString());
      });
      assert.equal(count, 1);
    }
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});


test('document middleware passes the fetched document to the handler without a second lookup', async () => {
  let reads = 0;
  const middleware = new DocumentExistsMiddleware({async findById(id) {
    reads++;
    assert.equal(id, userId);
    return user;
  }}, 'userId', 'User');
  const response = {locals: {}};
  let nextCalls = 0;
  await middleware.execute({params: {userId}}, response, () => {nextCalls++;});
  assert.equal(reads, 1);
  assert.equal(nextCalls, 1);
  assert.equal(response.locals.userId, user);
});

test('offer list accepts an explicit limit and returns the fields required for a list item', async () => {
  const requestedLimits = [];
  const listing = {
    id: missingId, title: 'An apartment in Paris', city: {name: 'Paris'},
    rating: 0, description: 'Full description omitted from the list',
    toObject() {return {...this};},
  };
  const offers = {async find(limit) {requestedLimits.push(limit); return [listing];}};
  const app = express();
  app.use('/api/offers', new OfferController(offers, {}, {}).router);
  app.use(createExceptionFilter(logger));
  const server = await start(app);
  try {
    const url = `${server.url}/api/offers`;
    const explicit = await fetch(`${url}?limit=75`);
    assert.equal(explicit.status, 200);
    const [item] = await explicit.json();
    assert.equal(item.id, missingId);
    assert.equal(item.rating, 1);
    assert.equal(item.isFavorite, false);
    assert.equal(item.description, undefined);
    assert.equal((await fetch(url)).status, 200);
    assert.equal((await fetch(`${url}?limit=2&limit=3`)).status, 400);
    assert.deepEqual(requestedLimits, [75, undefined]);
  } finally {
    await server.close();
  }
});
