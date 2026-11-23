import { registerAs } from '@nestjs/config';

export default registerAs('ai', () => ({
  bookGenerationUrl: process.env.AI_BOOK_GENERATION_URL, // AI team's POST endpoint
  imageRegenerateUrl:
    process.env.AI_IMAGE_REGENERATE_URL ||
    'https://ai.boekerello.com/ai/regenerate-image',
  apiKey: process.env.AI_API_KEY, // if they require auth — confirm with them
}));
