/** Block numbers are stored in saved worlds: only add at the end, never reorder. */
export enum B {
  Air,
  Grass,
  Dirt,
  Stone,
  Sand,
  Wood,
  Leaves,
  Plank,
  Torch,
  Coal,
  Iron,
  Gold,
  Bedrock,
}

export interface BlockDef {
  name: string;
  solid: boolean;
  /** Steps (1/20 s) of holding the mouse button; Infinity = cannot be dug. */
  digTicks: number;
  drop: B;
  /** 0 to 15 */
  light: number;
}

const def = (name: string, drop: B, digTicks: number, solid = true, light = 0): BlockDef => ({
  name,
  solid,
  digTicks,
  drop,
  light,
});

/** To add a block: one number above, one line here, one picture in client/art.ts. */
export const BLOCKS: BlockDef[] = [
  def('Air', B.Air, Infinity, false),
  def('Grass', B.Dirt, 8),
  def('Dirt', B.Dirt, 8),
  def('Stone', B.Stone, 18),
  def('Sand', B.Sand, 8),
  def('Wood', B.Wood, 14, false),
  def('Leaves', B.Leaves, 4, false),
  def('Plank', B.Plank, 14),
  def('Torch', B.Torch, 1, false, 14),
  def('Coal', B.Coal, 22),
  def('Iron', B.Iron, 28),
  def('Gold', B.Gold, 34),
  def('Bedrock', B.Bedrock, Infinity),
];
