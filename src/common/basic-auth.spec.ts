import { basicAuth } from './basic-auth';

function run(authorization?: string) {
  const req: any = { headers: authorization ? { authorization } : {} };
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    setHeader(name: string, value: string) { this.headers[name] = value; },
    status(code: number) { this.statusCode = code; return this; },
    send: jest.fn(),
  };
  const next = jest.fn();
  basicAuth('admin', 's3cr3t:x')(req, res, next);
  return { res, next };
}

const encode = (value: string) => `Basic ${Buffer.from(value).toString('base64')}`;

describe('basicAuth', () => {
  it('deja pasar con las credenciales correctas (la contraseña puede tener ":")', () => {
    const { next, res } = run(encode('admin:s3cr3t:x'));
    expect(next).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
  });

  it('responde 401 sin cabecera', () => {
    const { next, res } = run();
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.headers['WWW-Authenticate']).toContain('Basic');
  });

  it('responde 401 con credenciales incorrectas', () => {
    expect(run(encode('admin:otra')).res.statusCode).toBe(401);
    expect(run(encode('otro:s3cr3t:x')).res.statusCode).toBe(401);
    expect(run('Bearer token').res.statusCode).toBe(401);
  });
});
