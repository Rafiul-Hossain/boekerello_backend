/**
 * All enums below hold DUMMY / PRESET values as instructed by Rik.
 * Client will supply the final list later — these are placeholders
 * that already match the values shown in the provided wizard screenshots.
 */

export enum AgeCategory {
  AGE_0_2 = '0-2',
  AGE_3_5 = '3-5',
  AGE_3_9 = '3-9',
  AGE_10_PLUS = '10+',
}

export enum CharacterType {
  PERSON = 'PERSON',
  ANIMAL = 'ANIMAL',
  OBJECT = 'OBJECT',
}

export enum Gender {
  BOY = 'BOY',
  GIRL = 'GIRL',
  OTHER = 'OTHER',
}

/** Preset themes — 10 dummy values (8 from screenshots + 2 placeholders) */
export enum ThemeType {
  MAGICAL_BALLET = 'MAGICAL_BALLET',
  ADVENTURE = 'ADVENTURE',
  BARBIE = 'BARBIE',
  SUPERHERO = 'SUPERHERO',
  WATER_MERMAID = 'WATER_MERMAID',
  DINOSAUR_WORLD = 'DINOSAUR_WORLD',
  SPACE_EXPLORER = 'SPACE_EXPLORER',
  FAIRY_TALE_FOREST = 'FAIRY_TALE_FOREST',
  PIRATE_ADVENTURE = 'PIRATE_ADVENTURE',
  JUNGLE_SAFARI = 'JUNGLE_SAFARI',
}

/** Preset subjects — dummy list */
export enum SubjectType {
  OUTDOOR_PLAY = 'OUTDOOR_PLAY',
  AIRPLANE = 'AIRPLANE',
  DANCING = 'DANCING',
  DRESSING = 'DRESSING',
  WATER_PARK = 'WATER_PARK',
  BOAT_RIDE = 'BOAT_RIDE',
  FISHING = 'FISHING',
  SWIMMING = 'SWIMMING',
  CAMPING = 'CAMPING',
  BIKE_RIDE = 'BIKE_RIDE',
}

/** Preset special messages / morals */
export enum SpecialMessageType {
  FRIENDSHIP = 'FRIENDSHIP',
  COURAGE = 'COURAGE',
  CARING_FOR_NATURE = 'CARING_FOR_NATURE',
  LOVE = 'LOVE',
  PERSEVERANCE = 'PERSEVERANCE',
  SHARING = 'SHARING',
  HONESTY = 'HONESTY',
  RESPECT = 'RESPECT',
  KINDNESS = 'KINDNESS',
  GRATITUDE = 'GRATITUDE',
}

/** Preset illustration styles */
export enum IllustrationStyleType {
  ANIMATION_3D = 'ANIMATION_3D',
  WATER_COLOUR = 'WATER_COLOUR',
  GEOMETRIC = 'GEOMETRIC',
  CLAYMATION = 'CLAYMATION',
  STICKER_ART = 'STICKER_ART',
  COMIC_BOOK = 'COMIC_BOOK',
  GOUACHE = 'GOUACHE',
  SOFT_ANIME = 'SOFT_ANIME',
}

/** Preset fonts */
export enum FontType {
  STORYBOOK_CLASSIC = 'STORYBOOK_CLASSIC',
  SMOOTH_SANDS = 'SMOOTH_SANDS',
  BUBBLY_TALES = 'BUBBLY_TALES',
  CANDY_DREAMS = 'CANDY_DREAMS',
  NEON_NEXUS = 'NEON_NEXUS',
  COSY_CURVES = 'COSY_CURVES',
  SCHOOL_SCRIPT = 'SCHOOL_SCRIPT',
  ADVENTURE_BOOK = 'ADVENTURE_BOOK',
}

/** Preset special events */
export enum SpecialEventType {
  BIRTHDAY = 'BIRTHDAY',
  NEW_BABY = 'NEW_BABY',
  VALENTINES_DAY = 'VALENTINES_DAY',
  MOTHERS_DAY = 'MOTHERS_DAY',
}

export enum BookStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  // NOTE: AI-pipeline statuses (GENERATING, COMPLETED, etc.) intentionally
  // not added yet — that module isn't built.
}

/**
 * NOTE: language is intentionally free-text (not an enum) — per Rik:
 * "it will be from the font for the Google API", i.e. driven by a
 * Google Translate/Language list on the frontend, not a fixed enum.
 */