import {Expose, Type} from 'class-transformer';
import {UserRdo} from '../../user/rdo/user.rdo.js';
import {OfferListItemRdo} from './offer-list-item.rdo.js';

export class OfferRdo extends OfferListItemRdo {
  @Expose() public description!: string;
  @Expose() public images!: string[];
  @Expose() public roomCount!: number;
  @Expose() public guestCount!: number;
  @Expose() public amenities!: string[];
  @Expose() @Type(() => UserRdo) public author!: UserRdo;
  @Expose() public location!: unknown;
}
