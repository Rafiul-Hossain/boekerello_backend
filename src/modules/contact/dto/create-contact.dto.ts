import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateContactDto {
  @ApiPropertyOptional({
    description: 'Sender full name',
    example: 'John Doe',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  fullName?: string;

  @ApiPropertyOptional({
    description: 'Sender name',
    example: 'John Doe',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @ApiProperty({
    description: 'Sender email address',
    example: 'john@example.com',
  })
  @IsNotEmpty({ message: 'Email is required' })
  @IsEmail({}, { message: 'Please provide a valid email address' })
  email: string;

  @ApiProperty({
    description: 'Message content',
    example: 'I have a question regarding book delivery.',
  })
  @IsNotEmpty({ message: 'Message is required' })
  @IsString()
  @MinLength(3, { message: 'Message must be at least 3 characters long' })
  @MaxLength(3000, { message: 'Message cannot exceed 3000 characters' })
  message: string;

  @ApiPropertyOptional({
    description: 'UI language of the sender (en, nl, fr) used for the acknowledgement email',
    example: 'nl',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  language?: string;
}
