import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AcostadoCargosService, MAX_ACOSTADO_CARGOS } from '../src/infrastructure/services/acostado-cargos.service';
import { AcostadoCargosController } from '../src/presentation/controllers/acostado-cargos.controller';

class Harness extends AcostadoCargosService {
  constructor(conn: DataSource) { super(); this.conn = conn; }
}
function fixture(rows: Record<string, unknown>[] = []) {
  const calls: { sql: string; args: unknown[] }[] = [];
  const service = new Harness({ query: async (sql: string, args: unknown[]) => {
    calls.push({ sql, args }); return rows;
  } } as unknown as DataSource);
  return { service, calls, controller: new AcostadoCargosController(service) };
}
const code = (value: string) => (error: unknown) => error instanceof HttpException &&
  (error.getResponse() as { code: string }).code === value;

test('uses arbitrary ranges, contract parameters, full final day and historical stays', async () => {
  const f = fixture();
  for (const [inicio, final] of [['2024-02-29', '2024-02-29'], ['2026-12-20', '2027-01-05'], ['9999-12-31', '9999-12-31']]) {
    const result = await f.controller.consultar(inicio, final, '99', '760');
    assert.deepEqual(f.calls.at(-1)?.args, [inicio, final, 760]);
    assert.equal(result.inicio, inicio);
    assert.equal(result.final, final);
    assert.equal(result.version, 'acostado-cargos-v1');
  }
  const sql = f.calls[0].sql;
  assert.match(sql, /o\.SOSFECORD >= CONVERT\(datetime, @0, 23\)/);
  assert.match(sql, /CAST\(o\.SOSFECORD AS date\) <= CONVERT\(date, @1, 23\)/);
  assert.match(sql, /e\.HESFECING <= o\.SOSFECORD/);
  assert.match(sql, /e\.HESFECSAL IS NULL OR e\.HESFECSAL > o\.SOSFECORD/);
  assert.match(sql, /EXISTS/);
  assert.match(sql, /o\.SOSESTADO <> 2/);
  assert.match(sql, /decimal\(18,4\)\) \* CAST\(s\.SERVALPRO AS decimal\(19,4\)\)/);
  assert.doesNotMatch(sql, /AINESTADO|HCAESTADO|GENPACIEN|GETDATE|2026-10/);
});

test('rejects invalid filters before SQL', async () => {
  const f = fixture();
  for (const args of [
    ['2026-02-30', '2026-03-01', '99', '760'], ['2026-03-02', '2026-03-01', '99', '760'],
    ['2026-01-01', '2026-02-01', '1', '760'], ['2026-01-01', '2026-02-01', '99', '760 OR 1=1'],
    ['2026-01-01', '2026-02-01', '99', '2147483648'], ['0001-01-01', '2026-02-01', '99', '760'],
  ]) await assert.rejects(f.controller.consultar(args[0], args[1], args[2], args[3]), code('INVALID_ACOSTADO_RANGE'));
  assert.equal(f.calls.length, 0);
});

test('returns exact decimal strings and fails on missing amounts or truncation', async () => {
  const row = { fechaOrden: '2027-01-01T23:59:59.997', cantidad: '2.0000', valorUnitario: '0.1234', valorTotal: '0.24680000' };
  assert.deepEqual((await fixture([row]).service.consultar('2027-01-01', '2027-01-01', '99', '760')).cargos, [row]);
  await assert.rejects(fixture([{ ...row, valorTotal: null }]).service.consultar('2027-01-01', '2027-01-01', '99', '760'), code('ACOSTADO_INVALID_SOURCE'));
  await assert.rejects(fixture(Array(MAX_ACOSTADO_CARGOS + 1).fill(row)).service.consultar('2027-01-01', '2027-01-01', '99', '760'), code('ACOSTADO_RANGE_TOO_LARGE'));
});
