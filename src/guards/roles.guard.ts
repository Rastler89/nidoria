import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // `@Roles` puede ir en el handler o en la clase del controlador; el del
    // handler tiene prioridad. Antes solo se leía el del handler, así que un
    // `@Roles('admin')` puesto en la clase no restringía nada.
    const roles = this.reflector.getAllAndOverride<string[]>('roles', [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) {
      return true;
    }
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    return Boolean(user && roles.includes(user.role));
  }
}
