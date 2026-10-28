import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import FormData from 'form-data';

@Injectable()
export class TranscribeService {
  constructor(private readonly configService: ConfigService) {}

  /**
   * Sends an audio file to OpenAI Whisper and returns the transcribed text.
   * Automatically deletes the temp file after the API call.
   */
  async transcribeAudio(filePath: string, mimeType: string): Promise<string> {
    const apiKey = this.configService.get<string>('openai.apiKey');
    if (!apiKey) {
      throw new InternalServerErrorException(
        'OPENAI_API_KEY is not set in environment variables',
      );
    }

    const form = new FormData();
    form.append('file', fs.createReadStream(filePath), {
      contentType: mimeType,
      filename: `recording${path.extname(filePath) || '.webm'}`,
    });
    form.append('model', 'whisper-1');
    form.append('response_format', 'text');

    try {
      const response = await axios.post(
        'https://api.openai.com/v1/audio/transcriptions',
        form,
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            ...form.getHeaders(),
          },
          timeout: 60_000, // Whisper can take up to ~30s for long recordings
        },
      );

      // response_format=text returns a plain string in response.data
      const transcript =
        typeof response.data === 'string'
          ? response.data.trim()
          : (response.data?.text ?? '').trim();

      return transcript;
    } catch (err: any) {
      const detail =
        err.response?.data?.error?.message ??
        err.response?.data ??
        err.message;
      throw new InternalServerErrorException(
        `Whisper API error: ${typeof detail === 'object' ? JSON.stringify(detail) : detail}`,
      );
    } finally {
      // Always clean up the temp audio file
      fs.unlink(filePath, () => {});
    }
  }
}

