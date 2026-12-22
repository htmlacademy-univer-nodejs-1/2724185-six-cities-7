import {inject, injectable} from 'inversify';
import type {Request, Response} from 'express';
import type {ParamsDictionary} from 'express-serve-static-core';
import {plainToInstance} from 'class-transformer';
import {StatusCodes} from 'http-status-codes';
import {AuthenticateMiddleware, getAuthenticatedUser, type AuthLocals} from '../../shared/libs/rest/middleware/authenticate.middleware.js';
import {DocumentExistsMiddleware} from '../../shared/libs/rest/middleware/document-exists.middleware.js';
import {ValidateParamsMiddleware} from '../../shared/libs/rest/middleware/validate-params.middleware.js';
import {ValidateBodyMiddleware} from '../../shared/libs/rest/middleware/validate-body.middleware.js';
import {ValidateObjectIdMiddleware} from '../../shared/libs/rest/middleware/validate-object-id.middleware.js';
import {cityParamsSchema, createOfferSchema, offerLimitSchema, updateOfferSchema} from '../../shared/libs/rest/validation-schemas.js';
import {Controller} from '../../shared/libs/rest/controller.js';
import {HttpError} from '../../shared/libs/rest/exception-filter.js';
import {CITY_LOCATIONS} from '../../shared/constants/cities.js';
import type {AuthService} from '../../shared/libs/auth/auth.service.js';
import {Component} from '../../shared/types/component.js';
import type {CityName} from '../../types/index.js';
import type {UserService} from '../user/user-service.interface.js';
import type {UserDocument} from '../user/user.model.js';
import type {CreateOfferRequestDto} from './dto/create-offer-request.dto.js';
import type {OfferService} from './offer-service.interface.js';
import type {OfferDocument} from './offer.model.js';
import {OfferRdo} from './rdo/offer.rdo.js';
import {OfferListItemRdo} from './rdo/offer-list-item.rdo.js';

type OfferLocals = AuthLocals & {offerId?: OfferDocument};

@injectable()
export class OfferController extends Controller {
  constructor(
    @inject(Component.OfferService) private readonly offers: OfferService,
    @inject(Component.UserService) private readonly users: UserService,
    @inject(Component.AuthService) auth: AuthService,
  ) {
    super();
    const requireAuth = new AuthenticateMiddleware(auth);
    const optionalAuth = new AuthenticateMiddleware(auth, false);
    const validateOfferId = new ValidateObjectIdMiddleware('offerId');
    const offerExists = new DocumentExistsMiddleware(this.offers, 'offerId', 'Offer');
    const offerToDeleteExists = new DocumentExistsMiddleware(
      {findById: (id) => this.offers.findByIdForDeletion(id)}, 'offerId', 'Offer',
    );

    this.addRoute({method: 'get', path: '/', handler: this.index, middlewares: [optionalAuth]});
    this.addRoute({method: 'post', path: '/', handler: this.create, middlewares: [requireAuth, new ValidateBodyMiddleware(createOfferSchema)]});
    this.addRoute({method: 'get', path: '/favorites', handler: this.favorites, middlewares: [requireAuth]});
    this.addRoute({method: 'get', path: '/premium/:cityName', handler: this.premium, middlewares: [optionalAuth, new ValidateParamsMiddleware(cityParamsSchema)]});
    this.addRoute({method: 'get', path: '/:offerId', handler: this.show, middlewares: [optionalAuth, validateOfferId, offerExists]});
    this.addRoute({method: 'patch', path: '/:offerId', handler: this.update, middlewares: [requireAuth, validateOfferId, new ValidateBodyMiddleware(updateOfferSchema), offerExists]});
    this.addRoute({method: 'delete', path: '/:offerId', handler: this.delete, middlewares: [requireAuth, validateOfferId, offerToDeleteExists]});
    this.addRoute({method: 'post', path: '/:offerId/favorite', handler: this.addFavorite, middlewares: [requireAuth, validateOfferId, offerExists]});
    this.addRoute({method: 'delete', path: '/:offerId/favorite', handler: this.removeFavorite, middlewares: [requireAuth, validateOfferId, offerExists]});
  }

  private serializeList(offers: OfferDocument[], user: UserDocument | undefined): OfferListItemRdo[] {
    const favorites = new Set(user?.favoriteOffers.map((id) => id.toString()));
    return offers.map((offer) => plainToInstance(OfferListItemRdo, this.responseData(offer, favorites.has(offer.id)), {excludeExtraneousValues: true}));
  }

  private responseData(offer: OfferDocument, isFavorite: boolean) {
    const city = {name: offer.city.name, location: CITY_LOCATIONS[offer.city.name]};
    const rating = Math.max(1, Math.min(5, Math.round(offer.rating * 10) / 10));
    return {...offer.toObject(), id: offer.id, city, rating, isFavorite};
  }

  private async serialize(offer: OfferDocument, user: UserDocument | undefined): Promise<OfferRdo> {
    const author = await this.users.findById(offer.author.toString());
    if (!author) {
      throw new Error(`Author not found for offer ${offer.id}`);
    }
    const isFavorite = user?.favoriteOffers.some((id) => id.toString() === offer.id) ?? false;
    return plainToInstance(OfferRdo, {...this.responseData(offer, isFavorite), author: {...author.toObject(), id: author.id}}, {excludeExtraneousValues: true});
  }

  private ensureAuthor(offer: OfferDocument, user: UserDocument): void {
    if (!offer.author.equals(user._id)) {
      throw new HttpError(StatusCodes.FORBIDDEN, 'Only the author can change this offer');
    }
  }

  private async index(request: Request, response: Response<unknown, AuthLocals>): Promise<void> {
    const {user} = response.locals;
    const {error, value: limit} = offerLimitSchema.validate(request.query.limit, {convert: false});
    if (error) {
      throw new HttpError(StatusCodes.BAD_REQUEST, 'limit must be a positive integer');
    }
    this.ok(response, this.serializeList(await this.offers.find(limit === undefined ? undefined : Number(limit)), user));
  }

  private async premium(request: Request, response: Response<unknown, AuthLocals>): Promise<void> {
    const {user} = response.locals;
    this.ok(response, this.serializeList(await this.offers.findPremiumByCity(request.params.cityName as CityName), user));
  }

  private async show(_request: Request, response: Response<unknown, OfferLocals>): Promise<void> {
    const {user} = response.locals;
    this.ok(response, await this.serialize(response.locals.offerId as OfferDocument, user));
  }

  private async create(request: Request<ParamsDictionary, unknown, CreateOfferRequestDto>, response: Response<unknown, AuthLocals>): Promise<void> {
    const user = getAuthenticatedUser(response);
    const {publicationDate, ...fields} = request.body;
    const offer = await this.offers.create({...fields, publicationDate: publicationDate ? new Date(publicationDate) : new Date(), author: user._id});
    this.created(response, await this.serialize(offer, user));
  }

  private async update(request: Request<ParamsDictionary, unknown, Partial<CreateOfferRequestDto>>, response: Response<unknown, OfferLocals>): Promise<void> {
    const user = getAuthenticatedUser(response);
    const offer = response.locals.offerId as OfferDocument;
    this.ensureAuthor(offer, user);
    const {publicationDate, ...fields} = request.body;
    const updates = publicationDate ? {...fields, publicationDate: new Date(publicationDate)} : fields;
    const updated = await this.offers.updateById(offer.id, updates);
    if (!updated) {
      throw new HttpError(StatusCodes.NOT_FOUND, 'Offer not found');
    }
    this.ok(response, await this.serialize(updated, user));
  }

  private async delete(_request: Request, response: Response<unknown, OfferLocals>): Promise<void> {
    const offer = response.locals.offerId as OfferDocument;
    this.ensureAuthor(offer, getAuthenticatedUser(response));
    if (!await this.offers.deleteById(offer.id)) {
      throw new HttpError(StatusCodes.NOT_FOUND, 'Offer not found');
    }
    response.status(StatusCodes.NO_CONTENT).send();
  }

  private async favorites(_request: Request, response: Response<unknown, AuthLocals>): Promise<void> {
    const user = getAuthenticatedUser(response);
    this.ok(response, this.serializeList(await this.offers.findFavorites(user.favoriteOffers), user));
  }

  private async addFavorite(_request: Request, response: Response<unknown, OfferLocals>): Promise<void> {
    const user = getAuthenticatedUser(response);
    const offer = response.locals.offerId as OfferDocument;
    const updatedUser = await this.offers.addToFavorites(user.id, offer._id);
    if (!updatedUser) {
      throw new HttpError(StatusCodes.UNAUTHORIZED, 'Invalid token');
    }
    if (!await this.offers.findById(offer.id)) {
      await this.offers.removeFromFavorites(user.id, offer._id);
      throw new HttpError(StatusCodes.NOT_FOUND, 'Offer not found');
    }
    this.ok(response, await this.serialize(offer, updatedUser));
  }

  private async removeFavorite(_request: Request, response: Response<unknown, OfferLocals>): Promise<void> {
    const user = getAuthenticatedUser(response);
    const offer = response.locals.offerId as OfferDocument;
    const updatedUser = await this.offers.removeFromFavorites(user.id, offer._id);
    if (!updatedUser) {
      throw new HttpError(StatusCodes.UNAUTHORIZED, 'Invalid token');
    }
    this.ok(response, await this.serialize(offer, updatedUser));
  }
}
