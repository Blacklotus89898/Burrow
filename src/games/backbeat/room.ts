import type { Room, Send } from '../../shared/room.ts';
import { apply, newStage, type Stage } from './stage.ts';

/** Server to page: the whole stage, after joining and after every accepted change. */
export type BackbeatMsg = { t: 'stage'; stage: Stage };

/** For now every player jams alone: one private stage each. */
export class BackbeatRoom implements Room {
  private stages = new Map<string, Stage>();
  private sends = new Map<string, Send>();

  join(name: string, send: Send): void {
    if (!this.stages.has(name)) this.stages.set(name, newStage());
    this.sends.set(name, send);
    this.tell(name);
  }

  leave(name: string, lost: boolean): void {
    this.sends.delete(name);
    if (!lost) this.stages.delete(name); // a lost connection may come back to its stage
  }

  input(name: string, m: unknown): boolean {
    const stage = this.stages.get(name);
    if (!stage || !this.sends.has(name) || !apply(stage, m)) return false;
    this.tell(name);
    return true;
  }

  step(): void {}

  private tell(name: string): void {
    const msg: BackbeatMsg = { t: 'stage', stage: this.stages.get(name)! };
    this.sends.get(name)?.(msg);
  }
}
