import { Injectable } from '@nestjs/common';
import { type Card, type CardProvider, MissingRefError } from '@tunako/nest';

/**
 * Home's only URN type is `request` (a privacy request). It is never shown as a card, so every describe
 * answers 404 `{ urn, missing: true }`; the endpoint exists only so the card contract is uniform.
 */
@Injectable()
export class HomeCards implements CardProvider {
  async describe(): Promise<Card> {
    throw new MissingRefError();
  }
}
