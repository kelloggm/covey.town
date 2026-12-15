// AI-assistance disclaimer: Developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import Interactable, { KnownInteractableTypes } from '../Interactable';

/** Map trigger and prompt. The React board uses the same interaction lifecycle. */
export default class BulletinBoard extends Interactable {
  private _prompt?: Phaser.GameObjects.Text;

  private _interacting = false;

  /** Draws the board and registers prompt updates for the lifetime of the scene. */
  addedToScene(): void {
    super.addedToScene();
    this.setVisible(false);
    const width = this.displayWidth;
    const height = this.displayHeight;
    this.scene.add.rectangle(this.x, this.y, width, height, 0x533823).setDepth(5);
    this.scene.add.rectangle(this.x, this.y, width - 8, height - 8, 0xab7849).setDepth(5);
    for (const offset of [-width / 4, 0, width / 4]) {
      this.scene.add.rectangle(this.x + offset, this.y + 5, 18, 20, 0xfff5d9).setDepth(6);
      this.scene.add.rectangle(this.x + offset, this.y - 3, 3, 3, 0x9e352b).setDepth(7);
      this.scene.add.rectangle(this.x + offset, this.y + 4, 10, 2, 0xb58a51).setDepth(7);
      this.scene.add.rectangle(this.x + offset, this.y + 9, 10, 2, 0xb58a51).setDepth(7);
    }
    // Each mapped board shows its own name so players can tell several boards apart
    this.scene.add
      .text(this.x, this.y - this.displayHeight / 2, this.name || 'Bulletin board', {
        color: '#ffffff',
        backgroundColor: '#59391e',
        fontSize: '12px',
      })
      .setOrigin(0.5, 0)
      .setDepth(6);
    this._prompt = this.scene.add
      .text(this.x, this.y - this.displayHeight / 2 - 10, 'Press Space to open board', {
        color: '#ffffff',
        backgroundColor: '#000000',
      })
      .setOrigin(0.5, 1)
      .setVisible(false)
      .setDepth(30);
    const onEnd = (interactable: Interactable) => {
      if (interactable === this) {
        this._interacting = false;
        this._prompt?.setVisible(this.isOverlapping);
      }
    };
    this.townController.interactableEmitter.on('endInteraction', onEnd);
    this.scene.events.once('shutdown', () => {
      this.townController.interactableEmitter.off('endInteraction', onEnd);
    });
  }

  /** Shows the interaction prompt when the player enters the board area. */
  overlap(): void {
    this._prompt?.setVisible(true);
  }

  /** Hides the prompt and closes any active board interaction. */
  overlapExit(): void {
    this._prompt?.setVisible(false);
    if (this._interacting) {
      this.townController.interactEnd(this);
      this._interacting = false;
    }
  }

  /** Marks the interaction active and hides the prompt while the board is open. */
  interact(): void {
    this._prompt?.setVisible(false);
    this._interacting = true;
  }

  /** Returns the interactable type used to select the bulletin-board UI. */
  getType(): KnownInteractableTypes {
    return 'bulletinBoard';
  }
}
