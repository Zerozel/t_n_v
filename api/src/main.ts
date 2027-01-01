import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { secret } from './common.ts';
import { ErrorFilter, HealthController, startJobs } from './ops.ts';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './auth.ts';
import { AccommodationController } from './accommodation.ts';
import { PaymentsController } from './payments.ts';
import { ServicesController } from './services.ts';
import { RegistryController } from './registry.ts';
import { CasesController } from './cases.ts';
import { FilesController } from './files.ts';
import { QueuesController } from './queues.ts';
import { FeesController } from './fees.ts';
import { AgentsController } from './agents.ts';
import { ResolveController } from './resolve.ts';
import { ShowcaseController } from './showcase.ts';
import { ExtrasController } from './extras.ts';
import { RewardsController, RewardsAdminController } from './rewards.ts';
import { UsersController, ControlsController } from './users.ts';
import { OnboardingController, PhotosController } from './onboarding.ts';
import { ProvidersController } from './providers.ts';
@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }])],
  controllers: [AuthController, AccommodationController, PaymentsController, ServicesController, RegistryController, CasesController, ProvidersController, FilesController, QueuesController, HealthController, FeesController, UsersController, OnboardingController, PhotosController, ControlsController, AgentsController, ResolveController, ShowcaseController, ExtrasController, RewardsController, RewardsAdminController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
class AppModule {}
// Refuse to start half-configured.
for (const name of ['DATABASE_URL', 'JWT_SECRET', 'PAYSTACK_SECRET_KEY', 'MFA_KEY', 'FILE_DIR']) secret(name);
const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
// Without this, everyone behind the web proxy shares one rate limit. Check the hop count when deploying.
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
app.useGlobalFilters(new ErrorFilter(app.getHttpAdapter()));
app.enableShutdownHooks();
startJobs();
await app.listen(3000);
