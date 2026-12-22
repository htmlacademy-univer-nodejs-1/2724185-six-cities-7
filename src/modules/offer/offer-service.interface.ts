import type {DocumentFinder} from '../../shared/libs/rest/document-finder.interface.js';
import type {Types} from 'mongoose';
import type {CityName} from '../../types/index.js';
import type {UserDocument} from '../user/user.model.js';
import type {CreateOfferDto} from './dto/create-offer.dto.js';
import type {UpdateOfferDto} from './dto/update-offer.dto.js';
import type {OfferDocument} from './offer.model.js';

export interface OfferService extends DocumentFinder<OfferDocument> {
  find(limit?: number): Promise<OfferDocument[]>;
  findByIdForDeletion(id: string): Promise<OfferDocument | null>;
  findPremiumByCity(city: CityName): Promise<OfferDocument[]>;
  findFavorites(offerIds: Types.ObjectId[]): Promise<OfferDocument[]>;
  create(data: CreateOfferDto, rating?: number): Promise<OfferDocument>;
  updateById(id: string, data: UpdateOfferDto): Promise<OfferDocument | null>;
  deleteById(id: string): Promise<OfferDocument | null>;
  addToFavorites(userId: string, offerId: Types.ObjectId): Promise<UserDocument | null>;
  removeFromFavorites(userId: string, offerId: Types.ObjectId): Promise<UserDocument | null>;
  recalculateRatingAndCommentCount(offerId: Types.ObjectId): Promise<boolean>;
}
