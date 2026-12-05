import type {OfferDocument} from '../offer/offer.model.js';
import {DocumentExistsMiddleware} from '../../shared/libs/rest/middleware/document-exists.middleware.js';
import {inject, injectable} from 'inversify';
import type {Request, Response} from 'express';
import {plainToInstance} from 'class-transformer';
import {Component} from '../../shared/types/component.js';
import {Controller} from '../../shared/libs/rest/controller.js';
import {AuthenticateMiddleware, getAuthenticatedUser, type AuthLocals} from '../../shared/libs/rest/middleware/authenticate.middleware.js';
import {ValidateObjectIdMiddleware} from '../../shared/libs/rest/middleware/validate-object-id.middleware.js';
import {ValidateBodyMiddleware} from '../../shared/libs/rest/middleware/validate-body.middleware.js';
import {createCommentSchema} from '../../shared/libs/rest/validation-schemas.js';
import type {AuthService} from '../../shared/libs/auth/auth.service.js';
import type {OfferService} from '../offer/offer-service.interface.js';
import type {UserService} from '../user/user-service.interface.js';
import {UserRdo} from '../user/rdo/user.rdo.js';
import type {CommentService} from './comment-service.interface.js';
import type {CommentDocument} from './comment.model.js';

@injectable()
export class CommentController extends Controller {
  constructor(
    @inject(Component.CommentService) private readonly comments: CommentService,
    @inject(Component.OfferService) private readonly offers: OfferService,
    @inject(Component.UserService) private readonly users: UserService,
    @inject(Component.AuthService) auth: AuthService,
  ) {
    super();
    const validateOfferId = new ValidateObjectIdMiddleware('offerId');
    const offerExists = new DocumentExistsMiddleware(this.offers, 'offerId', 'Offer');
    this.addRoute({method: 'get', path: '/:offerId/comments', handler: this.index, middlewares: [validateOfferId, offerExists]});
    this.addRoute({method: 'post', path: '/:offerId/comments', handler: this.create, middlewares: [new AuthenticateMiddleware(auth), validateOfferId, new ValidateBodyMiddleware(createCommentSchema), offerExists]});
  }

  private async serialize(comment: CommentDocument): Promise<object> {
    const author = await this.users.findById(comment.author.toString());
    if (!author) {
      throw new Error(`Author not found for comment ${comment.id}`);
    }
    return {id: comment.id, text: comment.text, publicationDate: comment.publicationDate, rating: comment.rating,
      author: plainToInstance(UserRdo, {...author.toObject(), id: author.id}, {excludeExtraneousValues: true})};
  }

  private async index(request: Request, response: Response): Promise<void> {
    this.ok(response, await Promise.all((await this.comments.findByOfferId(request.params.offerId)).map((comment) => this.serialize(comment))));
  }

  private async create(request: Request, response: Response<unknown, AuthLocals & {offerId?: OfferDocument}>): Promise<void> {
    const offer = response.locals.offerId as OfferDocument;
    const user = getAuthenticatedUser(response);
    const comment = await this.comments.create({text: request.body.text, rating: request.body.rating, author: user._id, offer: offer._id});
    this.created(response, await this.serialize(comment));
  }
}
