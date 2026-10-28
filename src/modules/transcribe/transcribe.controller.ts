import {
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
  UnprocessableEntityException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiOperation,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import { TranscribeService } from './transcribe.service';
import { createDiskStorage, FILE_SIZE_LIMITS } from '../../common/utils/multer.util';
import { Public } from '../../common/decorators/public.decorator';

const ALLOWED_AUDIO_MIMETYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/m4a',
  'audio/x-m4a',
  'video/webm', // Chrome records as video/webm even for audio-only
];

@ApiTags('Transcribe')
@Controller('transcribe')
export class TranscribeController {
  constructor(private readonly transcribeService: TranscribeService) {}

  /**
   * POST /api/v1/transcribe
   *
   * Accepts a voice recording, sends it to OpenAI Whisper, and returns
   * the transcribed text ready to be used as `foreword` / `storyIdea`
   * in the book creation wizard.
   *
   * Auth: public (this stage of the book builder is available before sign-in)
   * Body: multipart/form-data with field "audio"
   */
  @Post()
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Convert a voice recording to text using OpenAI Whisper (used in the story wizard Voice mode)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['audio'],
      properties: {
        audio: {
          type: 'string',
          format: 'binary',
          description:
            'Audio file (webm, mp4, mp3, ogg, wav, m4a) — max 25 MB',
        },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('audio', {
      storage: createDiskStorage('audio'),
      limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB — Whisper's hard limit
      fileFilter: (_req, file, cb) => {
        if (ALLOWED_AUDIO_MIMETYPES.includes(file.mimetype)) {
          cb(null, true);
        } else {
          cb(
            new BadRequestException(
              `Unsupported audio type: ${file.mimetype}. Allowed: webm, mp4, mp3, ogg, wav, m4a`,
            ),
            false,
          );
        }
      },
    }),
  )
  async transcribe(
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<{ transcript: string }> {
    if (!file) {
      throw new BadRequestException(
        'Audio file is required. Use form field name "audio".',
      );
    }

    const transcript = await this.transcribeService.transcribeAudio(
      file.path,
      file.mimetype,
    );

    if (!transcript || transcript.trim().length === 0) {
      throw new UnprocessableEntityException(
        'Whisper returned an empty transcription. Please speak clearly and try again.',
      );
    }

    return { transcript: transcript.trim() };
  }
}

