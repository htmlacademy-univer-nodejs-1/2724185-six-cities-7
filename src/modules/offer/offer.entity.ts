import type {CreateOfferDto} from './dto/create-offer.dto.js';

export interface OfferEntity extends CreateOfferDto {
  commentCount: number;
  isFavorite: boolean;
  rating: number;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}
