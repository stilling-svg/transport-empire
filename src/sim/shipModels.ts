/** Which vehicle models are ships. On its own, so that every module can ask. */
import type { ModelId, ShipId } from './types.ts';

export const SHIP_IDS: readonly ShipId[] = ['ferry', 'freighter', 'tanker'];
export const isShipModel = (model: ModelId): model is ShipId => (SHIP_IDS as readonly ModelId[]).includes(model);
export const isShip = (v: { model: ModelId }): boolean => isShipModel(v.model);
/** Buses, vans and trucks. */
export const isRoadVehicle = (v: { model: ModelId }): boolean => v.model !== 'train' && !isShipModel(v.model);
