import type {NextFunction, Request, Response} from 'express';
import {StatusCodes} from 'http-status-codes';
import type {UserDocument} from '../../../../modules/user/user.model.js';
import type {AuthService} from '../../auth/auth.service.js';
import {HttpError} from '../exception-filter.js';
import type {Middleware} from './middleware.interface.js';

export type AuthLocals = {user?: UserDocument};

export function getAuthenticatedUser(response: Response<unknown, AuthLocals>): UserDocument {
  const {user} = response.locals;
  if (!user) {
    throw new HttpError(StatusCodes.UNAUTHORIZED, 'Authentication required');
  }
  return user;
}

export class AuthenticateMiddleware implements Middleware {
  constructor(private readonly auth: AuthService, private readonly required = true) {}

  public async execute(request: Request, response: Response<unknown, AuthLocals>, next: NextFunction): Promise<void> {
    const header = request.get('Authorization');
    if (header === undefined && !this.required) {
      next();
      return;
    }

    const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) {
      throw new HttpError(StatusCodes.UNAUTHORIZED, 'Authentication required');
    }

    response.locals.user = await this.auth.verifyToken(token);
    next();
  }
}
