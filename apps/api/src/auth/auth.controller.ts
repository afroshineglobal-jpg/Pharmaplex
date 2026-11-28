import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { loginRequestSchema, type LoginRequest } from '@pharmaplex/contracts';
import { ZodPipe } from '../common/zod.pipe';
import { AuthService } from './auth.service';
import type { AuthContext } from './auth.types';
import { Auth, Public } from './decorators';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body(new ZodPipe(loginRequestSchema)) body: LoginRequest) {
    return this.auth.login(body);
  }

  @Get('me')
  me(@Auth() auth: AuthContext) {
    return this.auth.me(auth);
  }
}
