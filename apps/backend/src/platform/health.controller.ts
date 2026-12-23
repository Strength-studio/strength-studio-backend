import { EXPECTED_MIGRATION } from './schema-version';
import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import { Database } from './database';
import { failure, Public } from './http';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: Database) {}

  @Get() @Public() @SkipThrottle()
  liveness() {
    return { status: 'ok' };
  }

  @Get('ready') @Public() @SkipThrottle()
  async readiness() {
    try {
      const [row] = await this.db.command(tx => tx.$queryRaw<{ schema: { expectedMigration:string; expectedApplied: boolean; requiredTablesPresent: boolean; unfinishedMigrations: string } }[]>`SELECT studio_schema_readiness() AS schema`);
      if (row.schema.expectedMigration!==EXPECTED_MIGRATION || !row.schema.expectedApplied || !row.schema.requiredTablesPresent || row.schema.unfinishedMigrations !== '0')
        throw new Error('Schema is not ready');
      return { status: 'ready' };
    } catch {
      throw failure(503, 'DATABASE_UNAVAILABLE');
    }
  }
}
