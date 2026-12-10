import Phaser from 'phaser';
import Interactable, { KnownInteractableTypes } from '../Interactable';

export default class GameArea extends Interactable {
  private _isInteracting = false;

  addedToScene() {
    super.addedToScene();
    this.setTintFill();
    this.setAlpha(0.3);
    this.setDepth(-1);
    this.scene.add.text(
      this.x - this.displayWidth / 2,
      this.y + this.displayHeight / 2,
      this.name,
      { color: '#FFFFFF', backgroundColor: '#000000' },
    );
    // Tell the controller where this area is so it can scale the music by proximity.
    // Interactables use the default 0.5 origin, so (x, y) is the center.
    const controller = this.townController.jukeboxAreas.find(area => area.id === this.name);
    if (!controller) {
      return;
    }
    controller.setBounds({
      x: this.x - this.displayWidth / 2,
      y: this.y - this.displayHeight / 2,
      width: this.displayWidth,
      height: this.displayHeight,
    });
    // Our location is only sent over the network when we start, stop or turn, so
    // follow our sprite's live position every frame to keep the volume smooth.
    const updateListener = () => {
      const sprite = this.townController.ourPlayer.gameObjects?.sprite;
      if (sprite) {
        const spriteBounds = sprite.getBounds();
        controller.updateListenerPosition(spriteBounds.centerX, spriteBounds.centerY);
      }
    };
    this.scene.events.on(Phaser.Scenes.Events.UPDATE, updateListener);
    this.once(Phaser.GameObjects.Events.DESTROY, () => {
      this.scene?.events.off(Phaser.Scenes.Events.UPDATE, updateListener);
    });
  }

  overlapExit(): void {
    if (this._isInteracting) {
      this.townController.interactableEmitter.emit('endInteraction', this);
      this._isInteracting = false;
    }
  }

  interact(): void {
    this._isInteracting = true;
  }

  getType(): KnownInteractableTypes {
    return 'jukeboxArea';
  }
}
