import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { USER_SELECT_FIELDS } from '../../core/constants';
import { UserStatus } from '../enums/user-status.enum';
import { User, UserDocument } from '../../modules/auth/schemas/user.schema';

// if route is public -> Extract & Verify JWT token -> find user -> attach user to request -> return true/false

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly reflector: Reflector,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest();
    const token = this.extractToken(request);

    if (isPublic) {
      if (token) {
        try {
          const decoded = this.jwtService.verify(token, {
            secret: this.configService.get<string>('auth.accessTokenSecret'),
          });

          const user = await this.userModel
            .findById(decoded._id)
            .select(USER_SELECT_FIELDS);
          if (user && user.status !== UserStatus.SUSPENDED) {
            request.user = user;
          }
        } catch {
          // Public route: ignore invalid/expired token and proceed as guest
        }
      }
      return true;
    }
    if (!token) throw new UnauthorizedException('No token provided');

    try {
      const decoded = this.jwtService.verify(token, {
        secret: this.configService.get<string>('auth.accessTokenSecret'),
      });

      const user = await this.userModel
        .findById(decoded._id)
        .select(USER_SELECT_FIELDS);
      if (!user) throw new UnauthorizedException('User not found');
      if (user.status === UserStatus.SUSPENDED) {
        throw new ForbiddenException(
          'Your account has been suspended. Please contact support.',
        );
      }

      request.user = user;
      return true;
    } catch (err) {
      if (
        err instanceof UnauthorizedException ||
        err instanceof ForbiddenException
      )
        throw err;
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  private extractToken(request: any): string | null {
    const auth = request.headers?.authorization;
    if (!auth) return null;
    const [type, token] = auth.split(' ');
    return type === 'Bearer' ? (token ?? null) : null;
  }
}
