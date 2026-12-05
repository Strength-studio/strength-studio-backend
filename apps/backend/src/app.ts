import { AccountRequests } from './account-requests/account-request.service';
import { AccountRequestController } from './account-requests/account-request.controller';
import { AdminCommissionController, CoachCommissionController } from './commissions/commission.controller';
import { Commissions } from './commissions/commission.service';
import { AttendancePolicyService } from './attendance-policy/policy.service';
import { AttendancePolicyController } from './attendance-policy/policy.controller';
import {OperationsCenter} from './operations-center/operations.service';
import {OperationsController as CenterController} from './operations-center/operations.controller';
import {ClientWorkflows} from './client-workflows/client-workflow.service';
import {ClientWorkflowController} from './client-workflows/client-workflow.controller';
import { Notifications } from './notifications/notification.service';
import { NotificationController } from './notifications/notification.controller';
import { IntegrityController } from "./finance/integrity.controller";
import { IntegrityReadService } from "./finance/integrity-read.service";
import { CreditService } from "./finance/credit.service";
import { CorrectionService } from "./finance/correction.service";
import { RefundService } from "./finance/refund.service";
import { ReceiptNamespaceService } from "./finance/receipt-namespace.service";
import { FinanceService } from "./finance/finance.service";
import { FinanceController } from "./finance/finance.controller";
import { AttendanceQueueController } from "./attendance/attendance-queue.controller";
import { EntitlementController } from "./entitlements/entitlement.controller";
import { EntitlementService } from "./entitlements/entitlement.service";
import "reflect-metadata";
import { RecoveryService } from "./accounts/recovery.service";
import { RecoveryDeliveryService } from "./accounts/recovery-delivery.service";
import { MembershipController } from "./memberships/membership.controller";
import { MembershipService } from "./memberships/membership.service";
import { OperationsController } from "./accounts/operations.controller";
import { OperationsService } from "./accounts/operations.service";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { ThrottlerModule } from "@nestjs/throttler";
import { json, raw } from "express";
import helmet from "helmet";
import { AttendanceController } from "./attendance/attendance.controller";
import { AttendanceService } from "./attendance/attendance.service";
import { BookingController } from "./bookings/booking.controller";
import { BookingService } from "./bookings/booking.service";
import { CatalogController } from "./catalog/catalog.controller";
import { CatalogService } from "./catalog/catalog.service";
import { ClientController } from "./clients/client.controller";
import { ClientService } from "./clients/client.service";
import { OnboardingController } from "./onboarding/onboarding.controller";
import { OnboardingService } from "./onboarding/onboarding.service";
import { OnboardingDeliveryService } from "./onboarding/delivery.service";
import {
  AccountsController,
  AuthController,
  DeferredController,
} from "./identity/identity.controller";
import { AccessEvents } from "./identity/access-events";
import { AccessGuard } from "./identity/access.guard";
import { Realtime } from "./identity/realtime";
import { Sessions } from "./identity/session.service";
import { PaymentController } from "./payments/payment.controller";
import { PaymentService } from "./payments/payment.service";
import { Commands } from "./platform/commands";
import {
  assertConfigSafeForRuntime,
  CONFIG,
  Config,
} from "./platform/config";
import { Database } from "./platform/database";
import { DeliveryWorkerService } from "./platform/delivery-worker.service";
import { HealthController } from "./platform/health.controller";
import { ErrorFilter, requestContext } from "./platform/http";
import { isTrustedProxyIp } from "./platform/proxy";
import { SandboxEmailTransport } from "./platform/sandbox-email";
import { SmtpEmailTransport } from "./platform/smtp-email";
import { StudioThrottlerGuard } from "./platform/studio-throttler.guard";
import { ComplimentaryController } from "./purchases/complimentary.controller";
import { MembershipActivationService } from "./purchases/membership-activation.service";
import { PositivePriceController } from "./purchases/positive-price.controller";
import { PurchaseAcceptanceService } from "./purchases/purchase-acceptance.service";
import { PurchaseFundingController } from "./purchases/purchase-funding.controller";
import { PurchaseFundingService } from "./purchases/purchase-funding.service";
import { SchedulingController } from "./scheduling/scheduling.controller";
import { SchedulingService } from "./scheduling/scheduling.service";
import { StudioController } from "./studio/studio.controller";

@Module({})
class AppModule {}

export async function createApp(config: Config) {
  assertConfigSafeForRuntime(config);
  const app = await NestFactory.create<NestExpressApplication>(
    {
      module: AppModule,
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }])],
      controllers: [AccountRequestController,AdminCommissionController,CoachCommissionController,AttendancePolicyController,CenterController,ClientWorkflowController,NotificationController,
        FinanceController,
        IntegrityController,
        AttendanceQueueController,
        EntitlementController,
        OnboardingController,
        HealthController,
        AuthController,
        AccountsController,
        StudioController,
        DeferredController,
        CatalogController,
        ClientController,
        ComplimentaryController,
        PositivePriceController,
        PaymentController,
        PurchaseFundingController,
        SchedulingController,
        BookingController,
        AttendanceController,
        OperationsController,
        MembershipController,
      ],
      providers: [AccountRequests,Commissions,AttendancePolicyService,OperationsCenter,ClientWorkflows,Notifications,
        { provide: CONFIG, useValue: config },
        SandboxEmailTransport,
        SmtpEmailTransport,
        DeliveryWorkerService,
        FinanceService,
        IntegrityReadService,
        CreditService,
        CorrectionService,
        RefundService,
        ReceiptNamespaceService,
        EntitlementService,
        Database,
        Sessions,
        AccessEvents,
        Commands,
        MembershipService,
        OperationsService,
        RecoveryService,
        RecoveryDeliveryService,
        OnboardingService,
        OnboardingDeliveryService,
        Realtime,
        CatalogService,
        ClientService,
        PurchaseAcceptanceService,
        PaymentService,
        PurchaseFundingService,
        MembershipActivationService,
        SchedulingService,
        BookingService,
        AttendanceService,
        { provide: APP_GUARD, useClass: StudioThrottlerGuard },
        { provide: APP_GUARD, useClass: AccessGuard },
      ],
    },
    { logger: false, bodyParser: false, abortOnError: false },
  );
  if (config.trustedProxies && config.trustedProxies.length > 0) {
    const trusted = config.trustedProxies;
    app.set("trust proxy", (ip: string) => isTrustedProxyIp(ip, trusted));
  } else {
    app.set("trust proxy", false);
  }
  app.setGlobalPrefix("api/v1");
  app.use(requestContext);
  app.use(
    helmet({
      frameguard: { action: "deny" },
      referrerPolicy: { policy: "no-referrer" },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      hsts:
        config.appEnv === "staging" || config.appEnv === "production"
          ? { maxAge: 31_536_000, includeSubDomains: true }
          : false,
    }),
  );
  app.use("/api/v1/attendance-policy/disputes/:id/evidence", raw({type:["image/png","image/jpeg","application/pdf"],limit:"5mb"}));
  app.use(json({ limit: "16kb" }));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ErrorFilter());
  return app;
}

export async function startApp(config: Config) {
  const app = await createApp(config);
  const server = app.getHttpServer();
  server.headersTimeout = 8000;
  server.requestTimeout = 15_000;
  app.get(Realtime).attach(server);
  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
  app.get(DeliveryWorkerService).start();
  return app;
}
