import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
  ValidateNested,
  ArrayMinSize,
  IsEmail,
  MinLength,
} from 'class-validator';
import {
  AgeCategory,
  CharacterType,
  Gender,
  ThemeType,
  SubjectType,
  SpecialMessageType,
  IllustrationStyleType,
  FontType,
  SpecialEventType,
} from '../../../common/enums/book.enum';

export class CreateCharacterDto {
  @IsEnum(CharacterType)
  type: CharacterType;

  // ---- PERSON ----
  @ValidateIf((o) => o.type === CharacterType.PERSON)
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ValidateIf((o) => o.type === CharacterType.PERSON)
  @IsEnum(Gender)
  gender?: Gender;

  @ValidateIf((o) => o.type === CharacterType.PERSON)
  @IsInt()
  @Min(0)
  @Type(() => Number)
  age?: number;

  @IsOptional()
  @IsString()
  hobbies?: string;

  @IsOptional()
  @IsString()
  favoriteFood?: string;

  // ---- ANIMAL ----
  @ValidateIf((o) => o.type === CharacterType.ANIMAL)
  @IsString()
  @IsNotEmpty()
  animalName?: string;

  @ValidateIf((o) => o.type === CharacterType.ANIMAL)
  @IsString()
  @IsNotEmpty()
  animalSpecies?: string;

  // ---- OBJECT ---- (⚠️ placeholder fields, pending confirmation)
  @ValidateIf((o) => o.type === CharacterType.OBJECT)
  @IsString()
  @IsNotEmpty()
  objectName?: string;
}

// NEW — last wizard step: registration/login fields
export class BookUserDetailsDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  country: string;

  @IsEmail()
  email: string;

  @IsEmail()
  confirmEmail: string;

  @IsString()
  @MinLength(8)
  password: string;
}

export class CreateBookDto {
  @IsEnum(AgeCategory)
  ageCategory: AgeCategory;

  @IsEnum(ThemeType)
  theme: ThemeType;

  @IsEnum(SubjectType)
  subject: SubjectType;

  @IsEnum(SpecialMessageType)
  specialMessage: SpecialMessageType;

  @IsEnum(IllustrationStyleType)
  illustrationStyle: IllustrationStyleType;

  @IsEnum(FontType)
  font: FontType;

  @IsString()
  @IsNotEmpty()
  language: string;

  @IsOptional()
  @IsString()
  regionalVariant?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateCharacterDto)
  characters: CreateCharacterDto[];

  @IsOptional()
  @IsEnum(SpecialEventType)
  specialEvent?: SpecialEventType;

  @IsString()
  @IsNotEmpty()
  creatorName: string;

  @IsOptional()
  @IsString()
  foreword?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => BookUserDetailsDto)
  user?: BookUserDetailsDto;
}
