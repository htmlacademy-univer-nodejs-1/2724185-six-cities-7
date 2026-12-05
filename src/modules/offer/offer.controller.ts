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
import {cityParamsSchema, createOfferSchema, updateOfferSchema} from '../../shared/libs/rest/validation-schemas.js';
import {Controller} from '../../shared/libs/rest/controller.js';
import {HttpError} from '../../shared/libs/rest/exception-filter.js';
import type {AuthService} from '../../shared/libs/auth/auth.service.js';
import {Component} from '../../shared/types/component.js';
import type {CityName} from '../../types/index.js';
import type {UserService} from '../user/user-service.interface.js';
import type {UserDocument} from '../user/user.model.js';
import type {CreateOfferRequestDto} from './dto/create-offer-request.dto.js';
import type {UpdateOfferDto} from './dto/update-offer.dto.js';
import type {OfferService} from './offer-service.interface.js';
import type {OfferDocument} from './offer.model.js';
import {OfferRdo} from './rdo/offer.rdo.js';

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

    this.addRoute({method: 'get', path: '/', handler: this.index, middlewares: [optionalAuth]});
    this.addRoute({method: 'post', path: '/', handler: this.create, middlewares: [requireAuth, new ValidateBodyMiddleware(createOfferSchema)]});
    this.addRoute({method: 'get', path: '/favorites', handler: this.favorites, middlewares: [requireAuth]});
    this.addRoute({method: 'get', path: '/premium/:cityName', handler: this.premium, middlewares: [optionalAuth, new ValidateParamsMiddleware(cityParamsSchema)]});
    this.addRoute({method: 'get', path: '/:offerId', handler: this.show, middlewares: [optionalAuth, validateOfferId, offerExists]});
    this.addRoute({method: 'patch', path: '/:offerId', handler: this.update, middlewares: [requireAuth, validateOfferId, new ValidateBodyMiddleware(updateOfferSchema), offerExists]});
    this.addRoute({method: 'delete', path: '/:offerId', handler: this.delete, middlewares: [requireAuth, validateOfferId, offerExists]});
    this.addRoute({method: 'post', path: '/:offerId/favorite', handler: this.addFavorite, middlewares: [requireAuth, validateOfferId, offerExists]});
    this.addRoute({method: 'delete', path: '/:offerId/favorite', handler: this.removeFavorite, middlewares: [requireAuth, validateOfferId, offerExists]});
  }

  private async serialize(offer: OfferDocument, user: UserDocument | undefined): Promise<OfferRdo> {
    const author = await this.users.findById(offer.author.toString());
    if (!author) {
      throw new Error(`Author not found for offer ${offer.id}`);
    }
    const isFavorite = user?.favoriteOffers.some((id) => id.toString() === offer.id) ?? false;
    return plainToInstance(OfferRdo, {...offer.toObject(), id: offer.id, isFavorite, author: {...author.toObject(), id: author.id}}, {excludeExtraneousValues: true});
  }

  private ensureAuthor(offer: OfferDocument, user: UserDocument): void {
    if (!offer.author.equals(user._id)) {
      throw new HttpError(StatusCodes.FORBIDDEN, 'Only the author can change this offer');
    }
  }

  private async index(_request: Request, response: Response<unknown, AuthLocals>): Promise<void> {
    const {user} = response.locals;
    this.ok(response, await Promise.all((await this.offers.find()).map((offer) => this.serialize(offer, user))));
  }

  private async premium(request: Request, response: Response<unknown, AuthLocals>): Promise<void> {
    const {user} = response.locals;
    this.ok(response, await Promise.all((await this.offers.findPremiumByCity(request.params.cityName as CityName)).map((offer) => this.serialize(offer, user))));
  }

  private async show(_request: Request, response: Response<unknown, OfferLocals>): Promise<void> {
    const {user} = response.locals;
    this.ok(response, await this.serialize(response.locals.offerId as OfferDocument, user));
  }

  private async create(request: Request<ParamsDictionary, unknown, CreateOfferRequestDto>, response: Response<unknown, AuthLocals>): Promise<void> {
    const user = getAuthenticatedUser(response);
    const {title, description, city, previewImage, images, isPremium, housingType, roomCount, guestCount, rentPrice, amenities, location} = request.body;
    const offer = await this.offers.create({title, description, city, previewImage, images, isPremium, housingType, roomCount, guestCount, rentPrice, amenities, location, publicationDate: new Date(), author: user._id});
    this.created(response, await this.serialize(offer, user));
  }

  private async update(request: Request<ParamsDictionary, unknown, UpdateOfferDto>, response: Response<unknown, OfferLocals>): Promise<void> {
    const user = getAuthenticatedUser(response);
    const offer = response.locals.offerId as OfferDocument;
    this.ensureAuthor(offer, user);
    const {title, description, city, previewImage, images, isPremium, housingType, roomCount, guestCount, rentPrice, amenities, location} = request.body;
    const updates = Object.fromEntries(Object.entries({title, description, city, previewImage, images, isPremium, housingType, roomCount, guestCount, rentPrice, amenities, location}).filter(([, value]) => value !== undefined));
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
    this.ok(response, await Promise.all((await this.offers.findFavorites(user.favoriteOffers)).map((offer) => this.serialize(offer, user))));
  }

  private async addFavorite(_request: Request, response: Response<unknown, OfferLocals>): Promise<void> {
    const user = getAuthenticatedUser(response);
    const offer = response.locals.offerId as OfferDocument;
    const updatedUser = await this.offers.addToFavorites(user.id, offer._id);
    if (!updatedUser) {
      throw new HttpError(StatusCodes.UNAUTHORIZED, 'Invalid token');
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
