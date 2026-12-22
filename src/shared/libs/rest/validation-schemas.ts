import Joi from 'joi';
import {CITY_LOCATIONS, CITY_NAMES} from '../../constants/cities.js';
import type {CityName} from '../../../types/index.js';

const location = Joi.object({
  latitude: Joi.number().min(-90).max(90).required(),
  longitude: Joi.number().min(-180).max(180).required(),
});
const cityName = Joi.string().valid(...CITY_NAMES);
const city = Joi.object({name: cityName.required(), location: location.required()})
  .custom((value: {name: CityName; location: {latitude: number; longitude: number}}, helpers) => {
    const expected = CITY_LOCATIONS[value.name];
    if (value.location.latitude !== expected.latitude || value.location.longitude !== expected.longitude) {
      return helpers.message({custom: 'Invalid coordinates for the selected city'});
    }
    return value;
  });
const imageUrl = Joi.string().uri({scheme: ['http', 'https']});
const publicationDate = Joi.string().strict().isoDate()
  .pattern(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i)
  .custom((value: string, helpers) => {
    const calendarDate = value.slice(0, 10);
    const date = new Date(`${calendarDate}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== calendarDate) {
      return helpers.message({custom: 'Invalid publication date'});
    }
    return value;
  });
const password = Joi.string().min(6).max(12);
const offerFields = {
  title: Joi.string().min(10).max(100),
  description: Joi.string().min(20).max(1024),
  city,
  previewImage: imageUrl,
  images: Joi.array().items(imageUrl).length(6),
  isPremium: Joi.boolean(),
  housingType: Joi.string().valid('apartment', 'house', 'room', 'hotel'),
  roomCount: Joi.number().integer().min(1).max(8),
  guestCount: Joi.number().integer().min(1).max(10),
  rentPrice: Joi.number().integer().min(100).max(100000),
  amenities: Joi.array().min(1).items(Joi.string().valid('Breakfast', 'Air conditioning', 'Laptop friendly workspace', 'Baby seat', 'Washer', 'Towels', 'Fridge')),
  location,
};
export const createOfferSchema = Joi.object({...offerFields, publicationDate}).fork(Object.keys(offerFields), (schema) => schema.required()).required();
export const updateOfferSchema = Joi.object({...offerFields, publicationDate}).min(1).required();
export const createCommentSchema = Joi.object({text: Joi.string().min(5).max(1024).required(), rating: Joi.number().integer().min(1).max(5).required()}).required();
export const createUserSchema = Joi.object({name: Joi.string().min(1).max(15).required(), email: Joi.string().email().required(), password: password.required(), avatarPath: imageUrl.custom((value: string, helpers) =>
  /\.(?:jpg|jpeg|png)$/i.test(new URL(value).pathname) ? value : helpers.message({custom: 'Avatar must be a JPEG or PNG image'}),
), type: Joi.string().valid('regular', 'pro').required()}).required();
export const loginSchema = Joi.object({email: Joi.string().email().required(), password: Joi.string().required()}).required();
export const cityParamsSchema = Joi.object({cityName: cityName.required()}).required();
export const offerLimitSchema = Joi.string().pattern(/^[1-9]\d*$/).custom((value: string, helpers) =>
  Number.isSafeInteger(Number(value)) ? value : helpers.error('number.unsafe'),
);
