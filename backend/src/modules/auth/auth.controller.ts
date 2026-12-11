import { Body, Controller, Headers, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsArray, IsEmail, IsObject, IsOptional, IsString, Length } from 'class-validator';
import { ClientIp, CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { AuthService, DeviceInfo } from './auth.service';

class OtpRequestDto {
  @IsEmail() email: string;
  @IsOptional() @IsString() deviceId?: string;
}
class OtpVerifyDto {
  @IsEmail() email: string;
  @IsString() @Length(6, 6) code: string;
  /** Коды согласий: terms, privacy (обязательные), marketing, analytics, cross_border_push */
  @IsOptional() @IsArray() consents?: string[];
  @IsOptional() @IsObject() device?: DeviceInfo;
}
class RefreshDto {
  @IsString() refreshToken: string;
}
class RecoveryDto {
  @IsEmail() email: string;
  @IsString() code: string;
  @IsOptional() @IsObject() device?: DeviceInfo;
}

/** Публичные эндпоинты входа. Rate limit дополнительно к лимитам в сервисе (ТЗ §2.1.2: ≤20/час на IP). */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Throttle({ default: { limit: 20, ttl: 3600_000 } })
  @Post('otp/request')
  request(@Body() dto: OtpRequestDto, @ClientIp() ip: string) {
    return this.auth.requestOtp(dto.email, ip, dto.deviceId);
  }

  @Throttle({ default: { limit: 30, ttl: 3600_000 } })
  @Post('otp/verify')
  verify(@Body() dto: OtpVerifyDto, @ClientIp() ip: string, @Headers('user-agent') ua: string) {
    return this.auth.verifyOtp(dto.email, dto.code, dto.consents, dto.device ?? {}, ip, ua);
  }

  @Post('refresh')
  refresh(@Body() dto: RefreshDto, @ClientIp() ip: string, @Headers('user-agent') ua: string) {
    return this.auth.refresh(dto.refreshToken, ip, ua);
  }

  @Post('logout')
  logout(@Body() dto: RefreshDto) {
    return this.auth.logout(dto.refreshToken);
  }

  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  @Post('recovery/login')
  recovery(@Body() dto: RecoveryDto, @ClientIp() ip: string, @Headers('user-agent') ua: string) {
    return this.auth.loginWithRecovery(dto.email, dto.code, dto.device ?? {}, ip, ua);
  }

  /** Перевыпуск recovery-кодов (инвалидирует предыдущий набор) */
  @UseGuards(UserAuthGuard)
  @Post('recovery/regenerate')
  async regenerate(@CurrentUser() u: UserPrincipal) {
    return { codes: await this.auth.generateRecoveryCodes(u.sub) };
  }
}
