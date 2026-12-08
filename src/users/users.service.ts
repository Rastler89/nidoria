import { BadRequestException, Injectable } from '@nestjs/common';
import { User, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';


@Injectable()
export class UsersService {
    constructor(private readonly prismaService: PrismaService) { }

    async user(
        userWhereUniqueInput: Prisma.UserWhereUniqueInput,
    ): Promise<User | null> {
        return this.prismaService.user.findUnique({
            where: userWhereUniqueInput,
        });
    }

    async findByUsernameOrEmail(usernameorEmail: string): Promise<User | null> {
        return this.prismaService.user.findFirst({
            where: {
                OR: [
                    { username: usernameorEmail },
                    { email: usernameorEmail }
                ]
            }
        })
    }

    async createUser(data: Prisma.UserCreateInput): Promise<User> {
        return this.prismaService.user.create({
            data,
        });
    }

    async createPre(data: any) {
        return this.prismaService.preRegister.create({
            data,
        })
    }

    async verifyAccount(id, token) {
        const user = await this.prismaService.user.findUnique({
            where: { id },
        });

        if (!user) {
            throw new BadRequestException('El enlace de verificación no es válido o ha expirado');
        }

        if (user.token !== token) {
            throw new BadRequestException('El enlace de verificación no es válido o ha expirado');
        }

        await this.prismaService.user.update({
            where: { id },
            data: {
                verified: new Date(),
                token: 'verified'
            }
        })

        return 'ok';
    }

    async setRefreshToken(id: any, refresh_token: string) {
        await this.prismaService.user.update({
            where: { id },
            data: {
                refresh_token: refresh_token
            }
        })
    }

    async updateLastLogin(id: number) {
        return this.prismaService.user.update({
            where: { id },
            data: {
                lastLogin: new Date()
            }
        })
    }

    async setOnboardingDone(id: number) {
        return this.prismaService.user.update({
            where: { id },
            data: { onboardingDone: true },
        });
    }

    async findRefresh(refresh: string): Promise<User | null> {
        return this.prismaService.user.findFirst({
            where: { refresh_token: refresh }
        });
    }

    async count(): Promise<number> {
        return this.prismaService.user.count();
    }

    async ensureTitleExists(name: string, description?: string) {
        return this.prismaService.title.upsert({
            where: { name },
            update: {},
            create: { name, description }
        });
    }

    async assignTitle(userId: number, titleName: string) {
        const title = await this.prismaService.title.findUnique({ where: { name: titleName } });
        if (title) {
            await this.prismaService.userTitle.create({
                data: {
                    userId,
                    titleId: title.id
                }
            }).catch(() => {}); // Ignore duplicate
        }
    }

    async setPasswordResetToken(id: number, tokenHash: string, expires: Date) {
        return this.prismaService.user.update({
            where: { id },
            data: { passwordResetToken: tokenHash, passwordResetExpires: expires },
        });
    }

    async findByPasswordResetToken(tokenHash: string): Promise<User | null> {
        return this.prismaService.user.findUnique({
            where: { passwordResetToken: tokenHash },
        });
    }

    /**
     * Cambia la contraseña y consume el token. La condición sobre el token
     * hace que un mismo enlace solo pueda usarse una vez aunque llegue dos
     * veces a la vez. También invalida el refresh token: las sesiones
     * abiertas tendrán que volver a iniciar sesión.
     */
    async resetPassword(id: number, tokenHash: string, hashedPassword: string): Promise<boolean> {
        const { count } = await this.prismaService.user.updateMany({
            where: { id, passwordResetToken: tokenHash },
            data: {
                password: hashedPassword,
                passwordResetToken: null,
                passwordResetExpires: null,
                refresh_token: null,
            },
        });
        return count === 1;
    }
}
