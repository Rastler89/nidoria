import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { JwtService } from '@nestjs/jwt';
import { ColoniesService } from '../colonies/colonies.service';
import { MailerService } from '../mail/mailer.service';
import { ConfigService } from '../config.service';
import { RateLimitService } from '../common/rate-limit.service';
import * as bcrypt from 'bcryptjs';
import { BadRequestException, HttpException } from '@nestjs/common';
import { User } from '@prisma/client';

jest.mock('bcryptjs');

const mockUsersService = {
  findByUsernameOrEmail: jest.fn(),
  createUser: jest.fn(),
  setRefreshToken: jest.fn(),
  updateLastLogin: jest.fn(),
  verifyAccount: jest.fn(),
  count: jest.fn(),
  ensureTitleExists: jest.fn(),
  assignTitle: jest.fn(),
  setPasswordResetToken: jest.fn(),
  findByPasswordResetToken: jest.fn(),
  resetPassword: jest.fn(),
};

// Límite en memoria con la misma interfaz que el servicio de Redis
const counters = new Map<string, number>();
const mockRateLimit = {
  blockedFor: jest.fn(async (key: string, limit: number) => ((counters.get(key) ?? 0) >= limit ? 600 : 0)),
  hit: jest.fn(async (key: string) => {
    counters.set(key, (counters.get(key) ?? 0) + 1);
    return counters.get(key);
  }),
  reset: jest.fn(async (key: string) => {
    counters.delete(key);
  }),
};

const mockJwtService = {
  sign: jest.fn(),
};

const mockColoniesService = {
  createColonyForUser: jest.fn(),
  initQueen: jest.fn(),
};

const mockMailerService = {
  validationMail: jest.fn(),
  passwordResetMail: jest.fn(),
};

// AuthService usa appUrl para armar el link de verificación de email
const mockConfigService: { appUrl: string | undefined } = {
  appUrl: 'http://localhost:3000',
};

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: mockUsersService },
        { provide: JwtService, useValue: mockJwtService },
        { provide: ColoniesService, useValue: mockColoniesService },
        { provide: MailerService, useValue: mockMailerService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: RateLimitService, useValue: mockRateLimit },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    counters.clear();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('register', () => {
    it('should register a new user', async () => {
      const userDto = {
        username: 'testuser',
        email: 'test@example.com',
        password: 'password123',
      };

      const hashedPassword = 'hashedPassword';
      const createdUser: User = {
        id: 1,
        username: 'testuser',
        email: 'test@example.com',
        password: hashedPassword,
        token: 'some-token',
        verified: null,
        refresh_token: null,
        createdAt: new Date(),
        lastLogin: new Date(),
        role: 'USER',
        isActive: true,
        onboardingDone: false,
        passwordResetToken: null,
        passwordResetExpires: null,
      };

      mockUsersService.findByUsernameOrEmail.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue(hashedPassword);
      mockUsersService.createUser.mockResolvedValue(createdUser);
      mockUsersService.count.mockResolvedValue(1);
      mockColoniesService.createColonyForUser.mockResolvedValue(true);
      mockMailerService.validationMail.mockResolvedValue(true);

      const result = await service.register(userDto);

      expect(result).toEqual({
        id: createdUser.id,
        username: createdUser.username,
        email: createdUser.email,
        role: createdUser.role,
        createdAt: createdUser.createdAt,
      });
      expect(result).not.toHaveProperty('password');
      expect(result).not.toHaveProperty('token');
      expect(mockUsersService.findByUsernameOrEmail).toHaveBeenCalledWith(userDto.username);
      expect(bcrypt.hash).toHaveBeenCalledWith(userDto.password, 10);
      expect(mockUsersService.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          username: userDto.username,
          email: userDto.email,
          password: hashedPassword,
        }),
      );
      expect(mockColoniesService.createColonyForUser).toHaveBeenCalledWith(1);
      expect(mockMailerService.validationMail).toHaveBeenCalled();
    });

    it('should return "exist" if user already exists', async () => {
      const userDto = {
        username: 'testuser',
        email: 'test@example.com',
        password: 'password123',
      };

      const existingUser: User = {
        id: 1,
        username: 'testuser',
        email: 'test@example.com',
        password: 'hashedPassword',
        token: 'some-token',
        verified: null,
        refresh_token: null,
        createdAt: new Date(),
        lastLogin: new Date(),
        role: 'USER',
        isActive: true,
        onboardingDone: false,
        passwordResetToken: null,
        passwordResetExpires: null,
      };

      mockUsersService.findByUsernameOrEmail.mockResolvedValue(existingUser);

      const result = await service.register(userDto);
      expect(result).toBe('exist');
    });

    it('should reject an empty payload with BadRequestException', async () => {
      await expect(service.register({})).rejects.toBeInstanceOf(BadRequestException);
      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(mockUsersService.createUser).not.toHaveBeenCalled();
    });

    it('should report which required fields are missing', async () => {
      await expect(
        service.register({ username: 'testuser', password: 'password123' }),
      ).rejects.toMatchObject({
        response: {
          message: 'Faltan campos obligatorios para el registro.',
          details: 'Campos requeridos: email.',
        },
      });
      expect(mockUsersService.findByUsernameOrEmail).not.toHaveBeenCalled();
    });

    it('should log the verification link instead of sending email in development', async () => {
      const userDto = {
        username: 'devuser',
        email: 'dev@example.com',
        password: 'password123',
      };
      const createdUser: User = {
        id: 2,
        username: 'devuser',
        email: 'dev@example.com',
        password: 'hashedPassword',
        token: 'some-token',
        verified: null,
        refresh_token: null,
        createdAt: new Date(),
        lastLogin: new Date(),
        role: 'USER',
        isActive: true,
        onboardingDone: false,
        passwordResetToken: null,
        passwordResetExpires: null,
      };

      mockUsersService.findByUsernameOrEmail.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword');
      mockUsersService.createUser.mockResolvedValue(createdUser);
      mockUsersService.count.mockResolvedValue(200); // >100: no asigna título de Fundador
      mockColoniesService.createColonyForUser.mockResolvedValue(true);

      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const previousEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';

      try {
        await service.register(userDto);

        expect(mockMailerService.validationMail).not.toHaveBeenCalled();
        expect(logSpy).toHaveBeenCalledWith(
          expect.stringContaining('http://localhost:3000/verifyAccount/2/'),
        );
      } finally {
        if (previousEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousEnv;
        logSpy.mockRestore();
      }
    });

    it('arma el enlace con el origen de la petición cuando APP_URL no está definida', async () => {
      const createdUser: User = {
        id: 5,
        username: 'nuevo',
        email: 'nuevo@example.com',
        password: 'hashedPassword',
        token: 'some-token',
        verified: null,
        refresh_token: null,
        createdAt: new Date(),
        lastLogin: new Date(),
        role: 'USER',
        isActive: true,
        onboardingDone: false,
        passwordResetToken: null,
        passwordResetExpires: null,
      };

      mockUsersService.findByUsernameOrEmail.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword');
      mockUsersService.createUser.mockResolvedValue(createdUser);
      mockUsersService.count.mockResolvedValue(200);
      mockColoniesService.createColonyForUser.mockResolvedValue(true);
      mockMailerService.validationMail.mockResolvedValue(true);

      mockConfigService.appUrl = undefined;

      try {
        await service.register(
          {
            username: 'nuevo',
            email: 'nuevo@example.com',
            password: 'password123',
          },
          { appOrigin: 'https://nidoria.org' },
        );

        expect(mockMailerService.validationMail).toHaveBeenCalledWith(
          'nuevo@example.com',
          expect.stringContaining('https://nidoria.org/verifyAccount/5/'),
        );
        expect(mockMailerService.validationMail).not.toHaveBeenCalledWith(
          'nuevo@example.com',
          expect.stringContaining('localhost'),
        );
      } finally {
        mockConfigService.appUrl = 'http://localhost:3000';
      }
    });
  });

  describe('validateUser', () => {
    it('should return user if validation is successful', async () => {
      const user = { id: 1, username: 'test', password: 'hashedPassword', verified: new Date(), isActive: true };
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(user);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      const result = await service.validateUser('test', 'password');
      expect(result).toEqual(user);
    });

    it('should reject a disabled account even with the right password', async () => {
      const user = { id: 1, username: 'test', password: 'hashedPassword', verified: new Date(), isActive: false };
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(user);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(service.validateUser('test', 'password')).rejects.toThrow(
        'Tu cuenta está deshabilitada',
      );
    });

    it('should not reveal that a disabled account exists when the password is wrong', async () => {
      const user = { id: 1, username: 'test', password: 'hashedPassword', verified: new Date(), isActive: false };
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(user);
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      await expect(service.validateUser('test', 'wrongpassword')).resolves.toBeNull();
    });

    it('should return null if user is not found', async () => {
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(null);
      const result = await service.validateUser('nonexistent', 'password');
      expect(result).toBeNull();
    });

    it('should return null if validation fails', async () => {
      const user = { id: 1, username: 'test', password: 'hashedPassword', verified: new Date() };
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(user);
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      const result = await service.validateUser('test', 'wrongpassword');
      expect(result).toBeNull();
    });
  });

  describe('límite de intentos de login', () => {
    it('bloquea la cuenta tras 5 fallos y no llega a comprobar la contraseña', async () => {
      const user = { id: 1, username: 'test', email: 't@t.com', password: 'hash', verified: new Date(), isActive: true };
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(user);
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      for (let i = 0; i < 5; i++) {
        await expect(service.validateUser('Test', 'mal')).resolves.toBeNull();
      }
      (bcrypt.compare as jest.Mock).mockClear();

      const blocked = service.validateUser('test', 'buena');
      await expect(blocked).rejects.toBeInstanceOf(HttpException);
      await expect(service.validateUser('test', 'buena')).rejects.toMatchObject({ status: 429 });
      expect(bcrypt.compare).not.toHaveBeenCalled();
    });

    it('cuenta también los intentos contra cuentas que no existen', async () => {
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(null);
      await service.validateUser('nadie', 'x');
      expect(mockRateLimit.hit).toHaveBeenCalledWith('ratelimit:login:nadie', expect.any(Number));
    });

    it('reinicia el contador tras un login correcto', async () => {
      const user = { id: 1, username: 'test', password: 'hash', verified: new Date(), isActive: true };
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(user);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      await service.validateUser('test', 'buena');
      expect(mockRateLimit.reset).toHaveBeenCalledWith('ratelimit:login:test');
    });
  });

  describe('recuperación de contraseña', () => {
    const user = { id: 3, username: 'ana', email: 'ana@example.com', password: 'hash', verified: new Date(), isActive: true };

    it('envía un enlace con un token y guarda solo su hash', async () => {
      const previousEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'test';
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(user);

      const result = await service.requestPasswordReset('ana@example.com');

      expect(result.message).toContain('Si el correo corresponde');
      const [, link] = mockMailerService.passwordResetMail.mock.calls[0];
      const token = link.split('/reset-password/')[1];
      expect(token).toMatch(/^[a-f0-9]{64}$/);
      const [id, storedHash, expires] = mockUsersService.setPasswordResetToken.mock.calls[0];
      expect(id).toBe(3);
      expect(storedHash).not.toBe(token);
      expect(expires.getTime()).toBeGreaterThan(Date.now());
      process.env.NODE_ENV = previousEnv;
    });

    it('responde igual si el correo no existe y no envía nada', async () => {
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(null);
      const result = await service.requestPasswordReset('nadie@example.com');
      expect(result.message).toContain('Si el correo corresponde');
      expect(mockMailerService.passwordResetMail).not.toHaveBeenCalled();
      expect(mockUsersService.setPasswordResetToken).not.toHaveBeenCalled();
    });

    it('limita los correos de recuperación a 3 por hora', async () => {
      mockUsersService.findByUsernameOrEmail.mockResolvedValue(null);
      for (let i = 0; i < 3; i++) await service.requestPasswordReset('ana@example.com');
      await expect(service.requestPasswordReset('ANA@example.com')).rejects.toMatchObject({ status: 429 });
    });

    it('cambia la contraseña con un token válido y desbloquea el login', async () => {
      mockUsersService.findByPasswordResetToken.mockResolvedValue({ ...user, passwordResetExpires: new Date(Date.now() + 60000) });
      mockUsersService.resetPassword.mockResolvedValue(true);
      (bcrypt.hash as jest.Mock).mockResolvedValue('nuevoHash');

      const result = await service.resetPassword('a'.repeat(64), 'nuevaClave');

      expect(result.message).toContain('Contraseña actualizada');
      expect(mockUsersService.resetPassword).toHaveBeenCalledWith(3, expect.any(String), 'nuevoHash');
      expect(mockRateLimit.reset).toHaveBeenCalledWith('ratelimit:login:ana@example.com');
    });

    it('rechaza un token caducado', async () => {
      mockUsersService.findByPasswordResetToken.mockResolvedValue({ ...user, passwordResetExpires: new Date(Date.now() - 1000) });
      await expect(service.resetPassword('a'.repeat(64), 'nuevaClave')).rejects.toBeInstanceOf(BadRequestException);
      expect(mockUsersService.resetPassword).not.toHaveBeenCalled();
    });

    it('rechaza un token desconocido o ya usado', async () => {
      mockUsersService.findByPasswordResetToken.mockResolvedValue(null);
      await expect(service.resetPassword('b'.repeat(64), 'nuevaClave')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza contraseñas demasiado cortas', async () => {
      await expect(service.resetPassword('a'.repeat(64), '123')).rejects.toBeInstanceOf(BadRequestException);
      expect(mockUsersService.findByPasswordResetToken).not.toHaveBeenCalled();
    });
  });

  describe('login', () => {
    it('should return access and refresh tokens', async () => {
      const user = { id: 1, username: 'test', email: 'test@test.com' };
      const accessToken = 'access_token';
      const refreshToken = 'refresh_token';
      mockJwtService.sign.mockReturnValueOnce(accessToken).mockReturnValueOnce(refreshToken);

      const result = await service.login(user);

      expect(result).toHaveProperty('access_token', accessToken);
      expect(result).toHaveProperty('refresh_token', refreshToken);
    });

    it('actualiza lastLogin para que la colonia no cuente como inactiva', async () => {
      const user = { id: 7, username: 'test', email: 'test@test.com', role: 'USER' };
      mockJwtService.sign.mockReturnValue('token');

      await service.login(user);

      expect(mockUsersService.updateLastLogin).toHaveBeenCalledWith(7);
    });
  });

  describe('verifyAccount', () => {
    it('should verify an account', async () => {
      const id = 1;
      const token = 'token';

      mockUsersService.verifyAccount.mockResolvedValue('ok');
      mockColoniesService.initQueen.mockResolvedValue(true);

      const result = await service.verifyAccount(id, token);

      expect(result).toBe('Thanks, your email is validated');
      expect(mockUsersService.verifyAccount).toHaveBeenCalledWith(id, token);
      expect(mockColoniesService.initQueen).toHaveBeenCalledWith(id);
    });
  });
});
