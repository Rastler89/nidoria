import {
  Controller,
  Get,
  Request,
  Post,
  UseGuards,
  Param,
  ConflictException,
  HttpCode,
} from '@nestjs/common';
import { AppService } from './app.service';
import { LocalAuthGuard } from './guards/local-auth.guard';
import { AuthService } from './auth/auth.service';
import { ResourcesService } from './resources/resources.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { ColoniesService } from './colonies/colonies.service';
import { ExpeditionService } from './expedition/expedition.services';
import { ConstructionService } from './construction/construction.service';
import { HelpService } from './help/help.service';
import { InvestigationService } from './investigation/investigation.service';
import { ArmyService } from './army/army.service';
import { urlHintsFromRequest } from './config/public-url';
import { UsersService } from './users/users.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly authService: AuthService,
    private readonly resourcesService: ResourcesService,
    private readonly coloniesService: ColoniesService,
    private readonly expeditionService: ExpeditionService,
    private readonly constructionService: ConstructionService,
    private readonly helpService: HelpService,
    private readonly investigationService: InvestigationService,
    private readonly armyService: ArmyService,
    private readonly usersService: UsersService,
  ) { }

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  // Manejo de registro y login
  @UseGuards(LocalAuthGuard)
  @Post('auth/login')
  async login(@Request() req) {
    return this.authService.login(req.user);
  }

  @Post('pre-register')
  async preRegister(@Request() req) {
    const response = await this.authService.preRegister(req.body);
    return response;
  }

  @Post('auth/register')
  async register(@Request() req) {
    const response = await this.authService.register(
      req.body,
      urlHintsFromRequest(req),
    );
    if (response === 'exist') {
      throw new ConflictException({
        message: 'El usuario ya existe.',
        details:
          'El registro no puede completarse porque el email proporcionado ya está en uso.',
      });
    } else return response;
  }

  @Post('auth/refresh')
  async refresh(@Request() req) {
    const refreshToken = req.body.refresh_token;
    return this.authService.refreshAccessToken(refreshToken);
  }

  // Recuperación de contraseña
  @Post('auth/forgot-password')
  @HttpCode(200)
  async forgotPassword(@Request() req) {
    return this.authService.requestPasswordReset(
      req.body?.email,
      urlHintsFromRequest(req),
    );
  }

  @Post('auth/reset-password')
  @HttpCode(200)
  async resetPassword(@Request() req) {
    return this.authService.resetPassword(req.body?.token, req.body?.password);
  }

  @UseGuards(LocalAuthGuard)
  @Post('auth/logout')
  async logout(@Request() req) {
    return req.logout();
  }

  @Get('verifyAccount/:id/:token')
  async verifyAccount(@Param('id') id: string, @Param('token') token: string) {
    return this.authService.verifyAccount(parseInt(id), token);
  }

  // Perfil
  @UseGuards(JwtAuthGuard)
  @Get('profile')
  getProfile(@Request() req) {
    return req.user;
  }

  @UseGuards(JwtAuthGuard)
  @Post('users/me/onboarding-complete')
  async completeOnboarding(@Request() req) {
    await this.usersService.setOnboardingDone(req.user.userId);
    return { ok: true };
  }

  // Recursos
  @UseGuards(JwtAuthGuard)
  @Get('resources')
  getResources(@Request() req) {
    return this.coloniesService.getColonyResources(req.user.userId);
  }

  //Misiones
  @UseGuards(JwtAuthGuard)
  @Post('mission')
  updateMission(@Request() req) {
    return this.expeditionService.addExpedition(req.user.userId, req.body.resource, req.body.amount);
  }

  @UseGuards(JwtAuthGuard)
  @Post('mission/cancel')
  cancelMission(@Request() req) {
    return this.expeditionService.cancelExpedition(req.user.userId, req.body.resource);
  }
  // Construcciones
  @UseGuards(JwtAuthGuard)
  @Get('constructions')
  getConstruction(@Request() req) {
    return this.constructionService.getAvailableConstructions(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('constructions')
  createConstruction(@Request() req) {
    return this.constructionService.startConstruction(req.user.userId, req.body.constructionId, req.body.instance);
  }

  // Investigaciones
  @UseGuards(JwtAuthGuard)
  @Get('investigations')
  getInvestigation(@Request() req) {
    return this.investigationService.getAvailableInvestigations(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('investigations')
  createInvestigation(@Request() req) {
    return this.investigationService.startInvestigation(req.user.userId, req.body.investigationId, req.body.instance);
  }

  // Unidades
  @UseGuards(JwtAuthGuard)
  @Get('units')
  getUnits(@Request() req) {
    return this.armyService.getAvailableAnts(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('units')
  createUnits(@Request() req) {
    // El frontend envía `quantity`; `amount` se mantiene por compatibilidad.
    const quantity = req.body.quantity ?? req.body.amount;
    return this.armyService.startRecruitment(req.user.userId, req.body.antId, quantity);
  }

  // Ayuda
  @Get('three')
  getHelp(@Request() _req) {
    return this.helpService.getTechData();
  }

}
