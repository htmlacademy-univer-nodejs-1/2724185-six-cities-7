import 'reflect-metadata';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import express from 'express';
import {UserController} from '../dist/modules/user/user.controller.js';
import {OfferController} from '../dist/modules/offer/offer.controller.js';
import {CommentController} from '../dist/modules/comment/comment.controller.js';
import {DocumentExistsMiddleware} from '../dist/shared/libs/rest/middleware/document-exists.middleware.js';
import {AuthService} from '../dist/shared/libs/auth/auth.service.js';
import {createExceptionFilter} from '../dist/shared/libs/rest/exception-filter.js';

const jpeg = await readFile(new URL('../markup/img/avatar-max.jpg', import.meta.url));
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
  data.set(field, new Blob([size === undefined ? jpeg : new Uint8Array(size)], {type}), '../../original.png');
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
    for (const [body, status] of [
      [form('text/html'), 400],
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
  const offers = {async findById() {reads++; return null;}};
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
    for (const [id, body] of [['invalid', {title: 'Updated offer title'}], [missingId, {rentPrice: -1}]]) {
      assert.equal((await fetch(`${server.url}/api/offers/${id}`, {
        method: 'PATCH', headers, body: JSON.stringify(body),
      })).status, 400);
    }
    assert.equal(reads, 7);
  } finally {
    await server.close();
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
