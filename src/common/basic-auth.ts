import { timingSafeEqual } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/**
 * Middleware de Express que exige Basic Auth con las credenciales dadas.
 * Se usa para proteger paneles internos como Bull Board (`/queues`).
 */
export function basicAuth(user: string, password: string, realm = 'Nidoria') {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? '';
    const [scheme, encoded] = header.split(' ');
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf-8');
      const separator = decoded.indexOf(':');
      if (separator >= 0) {
        const givenUser = decoded.slice(0, separator);
        const givenPass = decoded.slice(separator + 1);
        // Se comparan ambos siempre para no filtrar cuál de los dos falló.
        const userOk = safeEqual(givenUser, user);
        const passOk = safeEqual(givenPass, password);
        if (userOk && passOk) {
          return next();
        }
      }
    }
    res.setHeader('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`);
    res.status(401).send('Autenticación requerida');
  };
}
