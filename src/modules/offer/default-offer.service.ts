import {inject, injectable} from 'inversify';
import {Types} from 'mongoose';
import type {CityName} from '../../types/index.js';
import {Component} from '../../shared/types/component.js';
import type {CommentModelType} from '../comment/comment.model.js';
import type {UserService} from '../user/user-service.interface.js';
import type {UserDocument} from '../user/user.model.js';
import type {CreateOfferDto} from './dto/create-offer.dto.js';
import type {UpdateOfferDto} from './dto/update-offer.dto.js';
import type {OfferDocument, OfferModelType} from './offer.model.js';
import type {OfferService} from './offer-service.interface.js';

const LATEST_FIRST = {publicationDate: -1, _id: -1} as const;

@injectable()
export class DefaultOfferService implements OfferService {
  constructor(
    @inject(Component.OfferModel) private readonly offerModel: OfferModelType,
    @inject(Component.CommentModel) private readonly commentModel: CommentModelType,
    @inject(Component.UserService) private readonly userService: UserService,
  ) {}

  public async find(limit = 60): Promise<OfferDocument[]> {
    return this.offerModel.find({deletedAt: null}).sort(LATEST_FIRST).limit(limit).exec();
  }

  public async findById(id: string): Promise<OfferDocument | null> {
    return this.offerModel.findOne({_id: id, deletedAt: null}).exec();
  }

  public async findByIdForDeletion(id: string): Promise<OfferDocument | null> {
    return this.offerModel.findById(id).exec();
  }

  public async findPremiumByCity(city: CityName): Promise<OfferDocument[]> {
    return this.offerModel.find({'city.name': city, isPremium: true, deletedAt: null}).sort(LATEST_FIRST).limit(3).exec();
  }

  public async findFavorites(offerIds: Types.ObjectId[]): Promise<OfferDocument[]> {
    return this.offerModel.find({_id: {$in: offerIds}, deletedAt: null}).exec();
  }

  public async create(data: CreateOfferDto, rating = 1): Promise<OfferDocument> {
    return this.offerModel.create({...data, commentCount: 0, isFavorite: false, rating});
  }

  public async updateById(id: string, data: UpdateOfferDto): Promise<OfferDocument | null> {
    return this.offerModel.findOneAndUpdate({_id: id, deletedAt: null}, data, {new: true}).exec();
  }

  public async deleteById(id: string): Promise<OfferDocument | null> {
    // Hide the offer first so a retry can finish cleanup on a standalone MongoDB server.
    const offer = await this.offerModel.findByIdAndUpdate(id, {$set: {deletedAt: new Date()}}).exec();
    if (!offer) {
      return null;
    }
    await Promise.all([
      this.commentModel.deleteMany({offer: offer._id}).exec(),
      this.userService.removeOfferFromAllFavorites(offer._id),
    ]);
    return this.offerModel.findByIdAndDelete(id).exec();
  }

  public async addToFavorites(userId: string, offerId: Types.ObjectId): Promise<UserDocument | null> {
    return this.userService.addFavoriteOffer(userId, offerId);
  }

  public async removeFromFavorites(userId: string, offerId: Types.ObjectId): Promise<UserDocument | null> {
    return this.userService.removeFavoriteOffer(userId, offerId);
  }

  public async recalculateRatingAndCommentCount(offerId: Types.ObjectId): Promise<boolean> {
    const [statistics] = await this.commentModel.aggregate<{
      averageRating: number;
      commentCount: number;
    }>([
      {$match: {offer: offerId}},
      {$group: {_id: '$offer', averageRating: {$avg: '$rating'}, commentCount: {$sum: 1}}},
    ]).exec();

    const commentCount = statistics?.commentCount ?? 0;
    // A concurrent request may already have calculated the statistics for a newer set of comments.
    const updated = await this.offerModel.updateOne(
      {_id: offerId, deletedAt: null, commentCount: {$lte: commentCount}},
      {$set: {commentCount, rating: Math.round((statistics?.averageRating ?? 1) * 10) / 10}},
    ).exec();
    return updated.matchedCount > 0 || Boolean(await this.offerModel.exists({_id: offerId, deletedAt: null}));
  }
}
