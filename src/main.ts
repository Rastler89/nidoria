import { NestFactory } from '@nestjs/core';
import { createBullBoard } from '@bull-board/api';
import { BullAdapter } from '@bull-board/api/bullAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { getQueueToken } from '@nestjs/bull';
import { AppModule } from './app.module';
import { RedisIoAdapter } from './gateway/redis-io.adapter';
import { LoggingInterceptor } from './common/logging.interceptor';
import { basicAuth } from './common/basic-auth';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalInterceptors(new LoggingInterceptor());

  // Bull Board permite ver, reintentar y borrar trabajos de todas las colas,
  // así que solo se monta protegido con Basic Auth (BULL_BOARD_USER y
  // BULL_BOARD_PASSWORD). Sin esas variables el panel no se publica.
  const bullBoardUser = process.env.BULL_BOARD_USER;
  const bullBoardPassword = process.env.BULL_BOARD_PASSWORD;
  if (bullBoardUser && bullBoardPassword) {
    const bullBoardAdapter = new ExpressAdapter();
    bullBoardAdapter.setBasePath('/queues');
    createBullBoard({
      queues: ['cria', 'construccion', 'investigation', 'ataques', 'exploraciones', 'consumo', 'reclutamiento']
        .map((name) => new BullAdapter(app.get(getQueueToken(name)))),
      serverAdapter: bullBoardAdapter,
    });
    app.use('/queues', basicAuth(bullBoardUser, bullBoardPassword, 'Nidoria Bull Board'), bullBoardAdapter.getRouter());
  } else {
    console.warn('[Bull Board] BULL_BOARD_USER/BULL_BOARD_PASSWORD no definidas: /queues no se publica.');
  }

  // --- CONFIGURACIÓN DE REDIS PARA WEBSOCKETS ---
  const redisIoAdapter = new RedisIoAdapter(app);
  await redisIoAdapter.connectToRedis();
  app.useWebSocketAdapter(redisIoAdapter);
  // ----------------------------------------------

  // Orígenes permitidos además de localhost. En producción se define
  // CORS_ORIGIN con el dominio del web (admite varios separados por comas):
  // CORS_ORIGIN=https://nidoria.org,https://www.nidoria.org
  const extraOrigins = (process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map((value) => value.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const isAllowedOrigin = (origin: string) => {
    const normalized = origin.replace(/\/+$/, '');
    return (
      normalized.includes('localhost') ||
      normalized.includes('127.0.0.1') ||
      extraOrigins.includes(normalized)
    );
  };

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || origin === 'null' || isAllowedOrigin(origin)) {
        return callback(null, true);
      }

      // Un origen no permitido no es un error del servidor: se responde sin
      // cabeceras CORS y el navegador bloquea la respuesta. El aviso queda en
      // el log para poder ver qué origen llegó y cuáles están permitidos.
      console.warn(
        `[CORS] Origen bloqueado: ${origin}. Permitidos: localhost, 127.0.0.1${
          extraOrigins.length ? `, ${extraOrigins.join(', ')}` : ''
        }`,
      );
      callback(null, false);
    },
    methods: 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS',
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  });

  await app.listen(process.env.PORT ?? 4000);
  console.log('🚀 API de Nidoria escuchando en puerto 4000 con soporte Redis WS');
}
bootstrap();
