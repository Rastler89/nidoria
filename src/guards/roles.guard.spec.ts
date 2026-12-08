import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';

@Roles('admin')
class ClassLevelController {
  handler() {}
}

class HandlerLevelController {
  @Roles('admin')
  handler() {}

  open() {}
}

function contextFor(cls: any, method: string, user?: { role: string }): ExecutionContext {
  return {
    getHandler: () => cls.prototype[method],
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('aplica @Roles puesto en la clase del controlador', () => {
    expect(guard.canActivate(contextFor(ClassLevelController, 'handler', { role: 'user' }))).toBe(false);
    expect(guard.canActivate(contextFor(ClassLevelController, 'handler', { role: 'admin' }))).toBe(true);
  });

  it('aplica @Roles puesto en el handler', () => {
    expect(guard.canActivate(contextFor(HandlerLevelController, 'handler', { role: 'user' }))).toBe(false);
    expect(guard.canActivate(contextFor(HandlerLevelController, 'handler', { role: 'admin' }))).toBe(true);
  });

  it('rechaza si no hay usuario en la petición', () => {
    expect(guard.canActivate(contextFor(ClassLevelController, 'handler'))).toBe(false);
  });

  it('deja pasar rutas sin @Roles', () => {
    expect(guard.canActivate(contextFor(HandlerLevelController, 'open', { role: 'user' }))).toBe(true);
  });
});
