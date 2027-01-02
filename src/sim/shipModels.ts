/** Which vehicle models are ships and planes. On its own, so that every module can ask. */
import type { ModelId, PlaneId, ShipId } from './types.ts';

export const SHIP_IDS: readonly ShipId[] = ['ferry', 'gannet', 'freighter', 'albatross', 'tanker', 'puffin'];
export const isShipModel = (model: ModelId): model is ShipId => (SHIP_IDS as readonly ModelId[]).includes(model);
export const isShip = (v: { model: ModelId }): boolean => isShipModel(v.model);
export const PLANE_IDS: readonly PlaneId[] = ['lapwing', 'cormorant', 'kittiwake'];
export const isPlaneModel = (model: ModelId): model is PlaneId => (PLANE_IDS as readonly ModelId[]).includes(model);
export const isPlane = (v: { model: ModelId }): boolean => isPlaneModel(v.model);
/** Buses, vans and trucks. */
export const isRoadVehicle = (v: { model: ModelId }): boolean => v.model !== 'train' && !isShipModel(v.model) && !isPlaneModel(v.model);
