import {inject, injectable} from 'inversify';
import {jwtVerify, SignJWT} from 'jose';
import {StatusCodes} from 'http-status-codes';
import type {Config} from '../config/config.interface.js';
import {HttpError} from '../rest/exception-filter.js';
import {Component} from '../../types/component.js';
import type {UserService} from '../../../modules/user/user-service.interface.js';
import type {UserDocument} from '../../../modules/user/user.model.js';

@injectable()
export class AuthService {
  private readonly signingKey: Uint8Array;

  constructor(
    @inject(Component.Config) config: Config,
    @inject(Component.UserService) private readonly users: UserService,
  ) {
    this.signingKey = new TextEncoder().encode(config.get('jwtSecret'));
  }

  public createToken(userId: string): Promise<string> {
    return new SignJWT({})
      .setProtectedHeader({alg: 'HS256'})
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime('1d')
      .sign(this.signingKey);
  }

  public async verifyToken(token: string): Promise<UserDocument> {
    let userId: string;
    try {
      const {payload} = await jwtVerify(token, this.signingKey, {algorithms: ['HS256'], requiredClaims: ['sub', 'exp']});
      if (typeof payload.sub !== 'string' || !/^[a-f\d]{24}$/i.test(payload.sub)) {
        throw new Error('Invalid token');
      }
      userId = payload.sub;
    } catch {
      throw new HttpError(StatusCodes.UNAUTHORIZED, 'Invalid token');
    }
    const user = await this.users.findById(userId);
    if (!user) {
      throw new HttpError(StatusCodes.UNAUTHORIZED, 'Invalid token');
    }
    return user;
  }
}
