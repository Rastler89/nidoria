import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthService } from './auth/auth.service';
import { ResourcesService } from './resources/resources.service';
import { ColoniesService } from './colonies/colonies.service';
import { ExpeditionService } from './expedition/expedition.services';
import { ConstructionService } from './construction/construction.service';
import { InvestigationService } from './investigation/investigation.service';
import { ArmyService } from './army/army.service';
import { UsersService } from './users/users.service';
import { LocalAuthGuard } from './guards/local-auth.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CanActivate } from '@nestjs/common';

// Try to import HelpService if it exists
let HelpService: any;
// eslint-disable-next-line @typescript-eslint/no-require-imports
try { HelpService = require('./help/help.service').HelpService; } catch { HelpService = class {}; }

describe('AppController', () => {
  let appController: AppController;

  const mockAppService = { getHello: jest.fn() };
  const mockAuthService = { login: jest.fn(), register: jest.fn(), refreshAccessToken: jest.fn(), verifyAccount: jest.fn() };
  const mockResourcesService = { getAllResources: jest.fn() };
  const mockColoniesService = { getColonyResources: jest.fn() };
  const mockExpeditionService = { addExpedition: jest.fn() };
  const mockConstructionService = { getUserConstructions: jest.fn(), getAvailableConstructions: jest.fn(), startConstruction: jest.fn() };
  const mockInvestigationService = { getUserInvestigations: jest.fn(), getAvailableInvestigations: jest.fn(), startInvestigation: jest.fn() };
  const mockArmyService = { getArmyStatus: jest.fn(), recruit: jest.fn() };
  const mockHelpService = { getHelp: jest.fn() };
  const mockUsersService = { setOnboardingDone: jest.fn() };
  const mockAuthGuard: CanActivate = { canActivate: jest.fn(() => true) };

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        { provide: AppService, useValue: mockAppService },
        { provide: AuthService, useValue: mockAuthService },
        { provide: ResourcesService, useValue: mockResourcesService },
        { provide: ColoniesService, useValue: mockColoniesService },
        { provide: ExpeditionService, useValue: mockExpeditionService },
        { provide: ConstructionService, useValue: mockConstructionService },
        { provide: InvestigationService, useValue: mockInvestigationService },
        { provide: ArmyService, useValue: mockArmyService },
        { provide: HelpService, useValue: mockHelpService },
        { provide: UsersService, useValue: mockUsersService },
      ],
    })
    .overrideGuard(LocalAuthGuard).useValue(mockAuthGuard)
    .overrideGuard(JwtAuthGuard).useValue(mockAuthGuard)
    .compile();

    appController = app.get<AppController>(AppController);
  });

  afterEach(() => jest.clearAllMocks());

  describe('login', () => {
    it('should return a token', async () => {
      const req = { user: { username: 'test' } };
      const result = { access_token: 'token' };
      mockAuthService.login.mockResolvedValue(result);
      expect(await appController.login(req)).toBe(result);
    });
  });

  describe('register', () => {
    it('should register a user', async () => {
      const req = { body: { username: 'test' } };
      const result = { id: 1, username: 'test' };
      mockAuthService.register.mockResolvedValue(result);
      expect(await appController.register(req)).toBe(result);
    });

    it('reenvía el origen del frontend para el enlace de verificación', async () => {
      const req = {
        body: { username: 'test' },
        headers: {
          'x-app-origin': 'https://nidoria.org',
          host: 'api:4000',
        },
      };
      mockAuthService.register.mockResolvedValue({ id: 1 });

      await appController.register(req);

      expect(mockAuthService.register).toHaveBeenCalledWith(
        req.body,
        expect.objectContaining({
          appOrigin: 'https://nidoria.org',
          host: 'api:4000',
        }),
      );
    });
  });

  describe('refresh', () => {
    it('should return a new token', async () => {
      const req = { body: { refresh_token: 'token' } };
      const result = { access_token: 'new_token' };
      mockAuthService.refreshAccessToken.mockResolvedValue(result);
      expect(await appController.refresh(req)).toBe(result);
    });
  });

  describe('verifyAccount', () => {
    it('should verify an account', async () => {
      const result = 'ok';
      mockAuthService.verifyAccount.mockResolvedValue(result);
      expect(await appController.verifyAccount('1', 'token')).toBe(result);
    });
  });

  describe('getProfile', () => {
    it('should return user profile', () => {
      const req = { user: { username: 'test' } };
      expect(appController.getProfile(req)).toBe(req.user);
    });
  });

  describe('getResources', () => {
    it('should return user resources', async () => {
      const req = { user: { userId: 1 } };
      const result = [{ resource: 'food', amount: 100 }];
      mockColoniesService.getColonyResources.mockResolvedValue(result);
      expect(await appController.getResources(req)).toBe(result);
    });
  });

  describe('logout', () => {
    it('should call request.logout', async () => {
      const req = { logout: jest.fn() };
      await appController.logout(req);
      expect(req.logout).toHaveBeenCalled();
    });
  });

  describe('updateMission', () => {
    it('should call expeditionService.addExpedition', async () => {
      const req = { user: { userId: 1 }, body: { resource: 'FOOD', amount: 10 } };
      const result = { id: 1 };
      mockExpeditionService.addExpedition.mockResolvedValue(result);
      expect(await appController.updateMission(req)).toBe(result);
      expect(mockExpeditionService.addExpedition).toHaveBeenCalledWith(1, 'FOOD', 10);
    });
  });
});
