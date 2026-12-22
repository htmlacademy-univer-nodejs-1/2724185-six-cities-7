import {Expose} from 'class-transformer';
import type {Offer} from '../../../types/index.js';

export class OfferListItemRdo {
  @Expose() public id!: string;
  @Expose() public title!: string;
  @Expose() public publicationDate!: Date;
  @Expose() public city!: Offer['city'];
  @Expose() public previewImage!: string;
  @Expose() public isPremium!: boolean;
  @Expose() public isFavorite!: boolean;
  @Expose() public rating!: number;
  @Expose() public housingType!: Offer['housingType'];
  @Expose() public rentPrice!: number;
  @Expose() public commentCount!: number;
}
