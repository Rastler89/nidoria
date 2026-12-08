import { BadRequestException } from '@nestjs/common';
import { costToResources, spendResources } from './spend-resources';

function makeTx(counts: number[], rawResult = 1) {
  return {
    resourceAnthill: { updateMany: jest.fn().mockImplementation(() => Promise.resolve({ count: counts.shift() ?? 1 })) },
    $executeRaw: jest.fn().mockResolvedValue(rawResult),
  } as any;
}

describe('spendResources', () => {
  it('descuenta cada recurso con la condición stock >= coste', async () => {
    const tx = makeTx([1, 1]);
    await spendResources(tx, 7, [{ resourceId: 1, amount: 10 }, { resourceId: 2, amount: 5 }], 3);
    expect(tx.resourceAnthill.updateMany).toHaveBeenCalledWith({
      where: { anthillId: 7, resourceId: 1, stock: { gte: 10 } },
      data: { stock: { decrement: 10 } },
    });
    expect(tx.resourceAnthill.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('falla si otra petición ya gastó el stock (count 0)', async () => {
    const tx = makeTx([1, 0]);
    await expect(
      spendResources(tx, 7, [{ resourceId: 1, amount: 10 }, { resourceId: 2, amount: 5 }]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('falla si no quedan hormigas libres', async () => {
    const tx = makeTx([], 0);
    await expect(spendResources(tx, 7, [], 4)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('ignora costes a cero y no toca hormigas si no se piden', async () => {
    const tx = makeTx([]);
    await spendResources(tx, 7, [{ resourceId: 1, amount: 0 }], 0);
    expect(tx.resourceAnthill.updateMany).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});

describe('costToResources', () => {
  const anthill = {
    resources: [
      { resourceId: 1, resource: { type: 'FOOD' } },
      { resourceId: 2, resource: { type: 'WOOD' } },
    ],
  };

  it('traduce tipos a ids e ignora time, ANTS y ceros', () => {
    expect(costToResources({ FOOD: 10, WOOD: 0, ANTS: 3, time: 60 }, anthill)).toEqual([
      { resourceId: 1, amount: 10 },
    ]);
  });

  it('falla si el hormiguero no tiene un recurso con coste', () => {
    expect(() => costToResources({ LEAD: 1 }, anthill)).toThrow(BadRequestException);
  });
});
