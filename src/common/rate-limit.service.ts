import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { ConfigService } from '../config.service';

/**
 * Contadores con ventana de tiempo en Redis, compartidos entre la API y el
 * worker (y entre varias instancias de la API si las hubiera).
 */
@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly logger = new Logger(RateLimitService.name);
  private client?: Redis;

  constructor(private readonly config: ConfigService) {}

  private redis(): Redis {
    if (!this.client) {
      this.client = new Redis({
        host: this.config.redisHost,
        port: Number(this.config.redisPort),
        username: this.config.redisUser || undefined,
        password: this.config.redisPassword || undefined,
        maxRetriesPerRequest: 2,
      });
      this.client.on('error', (err) => this.logger.warn(`Redis: ${err.message}`));
    }
    return this.client;
  }

  /** Segundos que faltan para desbloquear la clave, o 0 si no está bloqueada. */
  async blockedFor(key: string, limit: number): Promise<number> {
    try {
      const redis = this.redis();
      const count = Number(await redis.get(key)) || 0;
      if (count < limit) return 0;
      const ttl = await redis.ttl(key);
      return ttl > 0 ? ttl : 1;
    } catch (err) {
      // Si Redis falla no se bloquea el acceso: se avisa en el log.
      this.logger.warn(`No se pudo leer el límite ${key}: ${err.message}`);
      return 0;
    }
  }

  /** Suma un intento. La ventana empieza con el primer intento. */
  async hit(key: string, windowSeconds: number): Promise<number> {
    try {
      const redis = this.redis();
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, windowSeconds);
      }
      return count;
    } catch (err) {
      this.logger.warn(`No se pudo registrar el intento ${key}: ${err.message}`);
      return 0;
    }
  }

  async reset(key: string): Promise<void> {
    try {
      await this.redis().del(key);
    } catch (err) {
      this.logger.warn(`No se pudo reiniciar ${key}: ${err.message}`);
    }
  }

  async onModuleDestroy() {
    await this.client?.quit().catch(() => undefined);
  }
}
