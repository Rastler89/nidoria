import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Descuenta recursos y hormigas de un hormiguero de forma atómica.
 *
 * Cada descuento solo se aplica si queda stock suficiente en el momento de
 * escribir (condición en el propio UPDATE). Así, dos peticiones simultáneas
 * no pueden gastar el mismo stock: la segunda no encuentra fila que cumpla la
 * condición, se lanza una excepción y la transacción entera se deshace.
 *
 * Debe llamarse dentro de `prisma.$transaction(async (tx) => ...)`.
 */
export async function spendResources(
  tx: Prisma.TransactionClient,
  anthillId: number,
  resources: { resourceId: number; amount: number }[],
  ants = 0,
): Promise<void> {
  for (const { resourceId, amount } of resources) {
    if (!(amount > 0)) continue;
    const { count } = await tx.resourceAnthill.updateMany({
      where: { anthillId, resourceId, stock: { gte: amount } },
      data: { stock: { decrement: amount } },
    });
    if (count !== 1) {
      throw new BadRequestException('Recursos insuficientes');
    }
  }

  if (ants > 0) {
    // Las hormigas disponibles son `ants - antsBusy`; Prisma no permite
    // comparar contra una expresión de columnas, así que va en SQL.
    const updated = await tx.$executeRaw`
      UPDATE "Anthill"
      SET "ants" = "ants" - ${ants}
      WHERE "id" = ${anthillId} AND "ants" - "ants_busy" >= ${ants}`;
    if (updated !== 1) {
      throw new BadRequestException('No hay suficientes hormigas disponibles');
    }
  }
}

/** Lanza si una actualización condicional no encontró la fila esperada. */
export function assertUpdated(count: number, message: string): void {
  if (count !== 1) {
    throw new ConflictException(message);
  }
}

/**
 * Convierte un coste `{ FOOD: 10, WOOD: 5, ANTS: 2, time: 60 }` en la lista de
 * `{ resourceId, amount }` del hormiguero. Un recurso con coste que el
 * hormiguero no tiene cuenta como insuficiente.
 */
export function costToResources(
  cost: Record<string, number>,
  anthill: { resources: { resourceId: number; resource: { type: string } }[] },
): { resourceId: number; amount: number }[] {
  const result: { resourceId: number; amount: number }[] = [];
  for (const [type, amount] of Object.entries(cost)) {
    if (type === 'time' || type === 'ANTS' || !(amount > 0)) continue;
    const owned = anthill.resources.find((r) => r.resource?.type === type);
    if (!owned) {
      throw new BadRequestException('Recursos insuficientes');
    }
    result.push({ resourceId: owned.resourceId, amount });
  }
  return result;
}
