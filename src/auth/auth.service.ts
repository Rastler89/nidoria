import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import * as bcrypt from 'bcryptjs';
import { ColoniesService } from '../colonies/colonies.service';
import { MailerService } from '../mail/mailer.service';
import * as crypto from 'crypto';

import { ConfigService } from '../config.service';
import { AppUrlHints, resolvePublicAppUrl } from '../config/public-url';
import { RateLimitService } from '../common/rate-limit.service';

/** Intentos fallidos de login por cuenta antes de bloquearla temporalmente. */
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_SECONDS = 15 * 60;
/** Correos de recuperación por dirección y hora. */
export const RESET_MAX_REQUESTS = 3;
export const RESET_WINDOW_SECONDS = 60 * 60;
export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 6;

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
const loginKey = (identifier: string) => `ratelimit:login:${identifier.trim().toLowerCase()}`;
const resetKey = (email: string) => `ratelimit:reset:${email.trim().toLowerCase()}`;

function tooManyRequests(message: string, retryAfterSeconds: number) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    return new HttpException(
        { statusCode: HttpStatus.TOO_MANY_REQUESTS, message: `${message} Inténtalo de nuevo en ${minutes} min.`, retryAfter: retryAfterSeconds },
        HttpStatus.TOO_MANY_REQUESTS,
    );
}

@Injectable()
export class AuthService {
    constructor(
        private readonly usersService: UsersService,
        private readonly jwtService: JwtService,
        private readonly coloniesService: ColoniesService,
        private readonly mailerService: MailerService,
        private readonly configService: ConfigService,
        private readonly rateLimit: RateLimitService,
    ) { }

    private readonly logger = new Logger(AuthService.name);

    async validateUser(username: string, password: string): Promise<any> {
        const identifier = typeof username === 'string' ? username : '';
        const key = loginKey(identifier);

        // Límite por cuenta: tras LOGIN_MAX_FAILURES fallos seguidos se
        // bloquea el login de esa cuenta hasta que acaba la ventana.
        const blockedFor = await this.rateLimit.blockedFor(key, LOGIN_MAX_FAILURES);
        if (blockedFor > 0) {
            throw tooManyRequests('Demasiados intentos fallidos.', blockedFor);
        }

        const user = await this.usersService.findByUsernameOrEmail(identifier);
        // Un usuario inexistente cuenta igual que una contraseña incorrecta,
        // para no revelar qué cuentas existen.
        const match = user ? await bcrypt.compare(password ?? '', user.password) : false;
        if (!user || !match) {
            await this.rateLimit.hit(key, LOGIN_WINDOW_SECONDS);
            return null;
        }

        await this.rateLimit.reset(key);

        if (!user.verified) {
            return null;
        }

        // `isActive` se comprueba después de validar la contraseña para no
        // revelar el estado de una cuenta a quien no la conoce. Sin esto el
        // login funciona pero cualquier endpoint protegido devuelve 401
        // (ver JwtStrategy), y el usuario acaba expulsado sin explicación.
        if (!user.isActive) {
            throw new UnauthorizedException('Tu cuenta está deshabilitada. Contacta con un administrador.');
        }

        return user;
    }

    /**
     * Envía un enlace para restablecer la contraseña. Responde siempre igual,
     * exista o no la cuenta, para no revelar qué correos están registrados.
     */
    async requestPasswordReset(email: unknown, urlHints: AppUrlHints = {}) {
        const address = typeof email === 'string' ? email.trim() : '';
        const genericResponse = {
            message: 'Si el correo corresponde a una cuenta, te hemos enviado un enlace para restablecer la contraseña.',
        };
        if (!address) {
            throw new BadRequestException('Indica tu correo electrónico.');
        }

        const key = resetKey(address);
        const blockedFor = await this.rateLimit.blockedFor(key, RESET_MAX_REQUESTS);
        if (blockedFor > 0) {
            throw tooManyRequests('Ya has pedido varios enlaces.', blockedFor);
        }
        await this.rateLimit.hit(key, RESET_WINDOW_SECONDS);

        const user = await this.usersService.findByUsernameOrEmail(address);
        if (!user || user.email.toLowerCase() !== address.toLowerCase() || !user.isActive) {
            return genericResponse;
        }

        const token = crypto.randomBytes(32).toString('hex');
        await this.usersService.setPasswordResetToken(user.id, hashToken(token), new Date(Date.now() + RESET_TOKEN_TTL_MS));

        const appUrl = resolvePublicAppUrl(this.configService.appUrl, urlHints);
        const url = `${appUrl}/reset-password/${token}`;

        if (process.env.NODE_ENV === 'development') {
            console.log(`[Recuperación] Enlace para ${user.email}: ${url}`);
        } else {
            try {
                await this.mailerService.passwordResetMail(user.email, url);
            } catch (err) {
                this.logger.error(`No se pudo enviar el correo de recuperación a userId=${user.id}: ${err.message}`);
            }
        }

        return genericResponse;
    }

    async resetPassword(token: unknown, password: unknown) {
        const rawToken = typeof token === 'string' ? token.trim() : '';
        const newPassword = typeof password === 'string' ? password : '';
        const invalidLink = 'El enlace no es válido o ha caducado. Pide uno nuevo.';

        if (!rawToken) {
            throw new BadRequestException(invalidLink);
        }
        if (newPassword.length < MIN_PASSWORD_LENGTH) {
            throw new BadRequestException(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`);
        }

        const tokenHash = hashToken(rawToken);
        const user = await this.usersService.findByPasswordResetToken(tokenHash);
        if (!user || !user.passwordResetExpires || user.passwordResetExpires.getTime() < Date.now()) {
            throw new BadRequestException(invalidLink);
        }

        const hashed = await bcrypt.hash(newPassword, 10);
        const changed = await this.usersService.resetPassword(user.id, tokenHash, hashed);
        if (!changed) {
            throw new BadRequestException(invalidLink);
        }

        // Quien recupera la contraseña no debe quedarse bloqueado por los
        // intentos fallidos de antes.
        await this.rateLimit.reset(loginKey(user.email));
        await this.rateLimit.reset(loginKey(user.username));

        return { message: 'Contraseña actualizada. Ya puedes iniciar sesión.' };
    }

    async login(user: any) {
        const payload = { username: user.username, sub: user.id, role: user.role };

        // La reina se pausa si el usuario lleva 7 días sin actividad: sin esto,
        // cualquier usuario nuevo cuenta como inactivo y su colonia se congela.
        await this.usersService.updateLastLogin(user.id);

        return {
            access_token: this.jwtService.sign(payload, {
                expiresIn: '1h',
            }),
            refresh_token: await this.createRefreshToken(user),
            user: { id: user.id, username: user.username, email: user.email, role: user.role },
        }
    }

    async createRefreshToken(user: any) {
        const refresh_token = this.jwtService.sign({}, {
            expiresIn: '7d'
        });

        user.refresh_token = refresh_token;
        await this.usersService.setRefreshToken(user.id, refresh_token);
        return refresh_token;
    }

    async refreshAccessToken(refreshToken: string) {
        try {
            this.jwtService.verify(refreshToken);
            const user = await this.usersService.findRefresh(refreshToken);

            if (!user) {
                throw new UnauthorizedException('Invalid refresh token');
            }

            const payload = { email: user.email, sub: user.id, role: user.role };
            return { access_token: this.jwtService.sign(payload) };
        } catch {
            throw new UnauthorizedException('Invalid or expired refresh token');
        }
    }

    async preRegister(user: any) {
        const pre = await this.usersService.createPre({
            email: user.email
        });

        return pre;
    }

    async register(user: any, urlHints: AppUrlHints = {}) {
        const username = typeof user?.username === 'string' ? user.username.trim() : '';
        const email = typeof user?.email === 'string' ? user.email.trim() : '';
        const password = typeof user?.password === 'string' ? user.password : '';

        const missingFields = [
            !username ? 'username' : null,
            !email ? 'email' : null,
            !password ? 'password' : null,
        ].filter((field): field is string => field !== null);

        if (missingFields.length > 0) {
            throw new BadRequestException({
                message: 'Faltan campos obligatorios para el registro.',
                details: `Campos requeridos: ${missingFields.join(', ')}.`,
            });
        }

        var token = crypto.randomBytes(32).toString('hex');
        const existingUser = await this.usersService.findByUsernameOrEmail(username);
        if (existingUser) {
            return 'exist';
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = await this.usersService.createUser({
            username: username,
            email: email,
            password: hashedPassword,
            token: token
        });

        const userCount = await this.usersService.count();
        if (userCount <= 100) {
            await this.usersService.ensureTitleExists('Fundador', 'Uno de los primeros 100 usuarios en registrarse.');
            await this.usersService.assignTitle(newUser.id, 'Fundador');
        }

        // El enlace debe apuntar al frontend de este entorno, no a localhost:
        // se usa APP_URL si está bien configurada y, si no, el origen real de
        // la petición (el proxy de Next reenvía x-app-origin).
        const appUrl = resolvePublicAppUrl(this.configService.appUrl, urlHints);
        const url = `${appUrl}/verifyAccount/${newUser.id}/${token}`;

        await this.coloniesService.createColonyForUser(newUser.id);

        if (process.env.NODE_ENV === 'development') {
            // En local no se envían correos reales: el enlace queda en la consola de la API.
            console.log(`[Registro] Enlace de verificación para ${email}: ${url}`);
        } else {
            await this.mailerService.validationMail(
                email,
                url
            );
        }

        // No devolver nunca el hash de la contraseña ni el token de verificación.
        return {
            id: newUser.id,
            username: newUser.username,
            email: newUser.email,
            role: newUser.role,
            createdAt: newUser.createdAt,
        };
    }

    async verifyAccount(id, token) {
        let status = await this.usersService.verifyAccount(id, token);
        if (status == 'ok') {
            await this.coloniesService.initQueen(id);
        }

        return 'Thanks, your email is validated';
    }
}
