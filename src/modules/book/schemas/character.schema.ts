import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { CharacterType, Gender } from '../../../common/enums/book.enum';

/**
 * Embedded (not a separate collection) — characters only ever exist
 * inside one Book, matching the "Add Character" repeatable-block UI.
 */
@Schema({ _id: true, timestamps: false })
export class Character {
  @Prop({ type: String, enum: CharacterType, required: true })
  type: CharacterType;

  // ---- PERSON fields ----
  @Prop({ trim: true }) name?: string;
  @Prop({ type: String, enum: Gender }) gender?: Gender;
  @Prop() age?: number;
  @Prop({ trim: true }) hobbies?: string; // optional
  @Prop({ trim: true }) favoriteFood?: string; // optional

  // ---- ANIMAL fields ----
  @Prop({ trim: true }) animalName?: string;
  @Prop({ trim: true }) animalSpecies?: string;

  // ---- OBJECT fields ----
  // ⚠️ ASSUMPTION — screenshots did not include Object-specific fields.
  // Using a minimal placeholder (name only) until Rik confirms the real fields.
  @Prop({ trim: true }) objectName?: string;

  // ---- shared ----
  @Prop() photoUrl?: string; // Cloudinary secure_url
  @Prop() photoPublicId?: string; // Cloudinary public_id (for deletion)
}

export const CharacterSchema = SchemaFactory.createForClass(Character);