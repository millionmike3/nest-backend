import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from './prisma/prisma.module';
import { AlertsModule } from './fraud/alerts.module';
import { AuthMiddleware } from './middleware';

const EXPECTED_ISSUER = 'genxbaby-auth';
const EXPECTED_AUDIENCE = 'genxbaby-frontend';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    PrismaModule,
    AlertsModule,
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        const issuer = process.env.JWT_ISSUER;
        const audience = process.env.JWT_AUDIENCE;

        if (!secret || secret.length < 32) {
          throw new Error(
            'JWT_SECRET must be configured and contain at least 32 characters',
          );
        }

        if (
          issuer !== EXPECTED_ISSUER ||
          audience !== EXPECTED_AUDIENCE
        ) {
          throw new Error(
            'JWT issuer or audience does not match central authentication',
          );
        }

        return {
          secret,
          verifyOptions: {
            issuer: EXPECTED_ISSUER,
            audience: EXPECTED_AUDIENCE,
            algorithms: ['HS256'],
          },
        };
      },
    }),
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthMiddleware).forRoutes('*');
  }
}
