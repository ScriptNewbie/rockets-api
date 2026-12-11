import {
  type INestApplication,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { attributionMiddleware } from './common/attribution.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { getAppConfig } from './config/app.config.js';

/**
 * Applies Express trust-proxy settings, global attribution middleware, validation pipes,
 * exception filters, CORS, and OpenAPI docs to a Nest application.
 * Shared between production bootstrap and E2E test suites.
 */
export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService);
  const { enableDocs, trustProxy } = getAppConfig(configService);

  const httpAdapter = app.getHttpAdapter();
  const instance = httpAdapter.getInstance?.() as
    | { set?: (setting: string, val: unknown) => void }
    | undefined;
  if (typeof instance?.set === 'function') {
    instance.set('trust proxy', trustProxy);
  }

  app.use(attributionMiddleware);
  app.enableCors();
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.useGlobalFilters(new HttpExceptionFilter());

  if (enableDocs) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Rockets API')
      .setDescription(
        'Clean REST & GraphQL abstraction layer over RocketLaunch.Live with passthrough API key authentication, normalized payloads, and lightweight identifier indexing. Data by RocketLaunch.Live.',
      )
      .setVersion('1.0.0')
      .addBearerAuth({
        type: 'http',
        scheme: 'bearer',
        description: 'RocketLaunch.Live API key passed as Bearer token',
      })
      .addApiKey(
        {
          type: 'apiKey',
          name: 'X-API-Key',
          in: 'header',
          description: 'Alternative header for passing your RocketLaunch.Live API key',
        },
        'api-key',
      )
      .build();

    const documentFactory = () =>
      SwaggerModule.createDocument(app, swaggerConfig, {
        operationIdFactory: (_controllerKey: string, methodKey: string) =>
          methodKey,
      });

    SwaggerModule.setup('docs', app, documentFactory, {
      jsonDocumentUrl: 'docs-json',
    });
  }
}
