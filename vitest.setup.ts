// Test-only defaults so unit tests never depend on a developer's shell or a live database.
// Real deployments validate the same variables in server/config/env.ts and exit on failure.
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/midas';
process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-cron-secret';
